import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closePool } from '../db.js';
import { findProblemById, loadQuizzes, loadTopics } from '../curriculum/loader.js';
import { executeQuery, splitStatements, validateMysqlStudentSQL } from '../runners/sql_runner.js';
import { createApp } from '../server.js';

async function reqJson(baseUrl, method, urlPath, body = null, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON body
  }
  return { status: res.status, json, text };
}

function testMysqlConditionalCommentBypass() {
  const vectors = [
    'SELECT /*!50000 SLEEP(5) */ 1;',
    "SELECT 1 /*!50000 INTO OUTFILE '/tmp/pwn.txt' */;",
    'SELECT /*!50000 table_name FROM information_schema.tables */;',
    'SELECT 1; /*!50000 DROP TABLE Bonus */;',
  ];

  const unblocked = [];
  for (const sql of vectors) {
    const stmts = splitStatements(sql, 'mysql');
    const viol = stmts.length > 1 ? 'Multiple statements' : validateMysqlStudentSQL(stmts[0] || sql);
    if (!viol) {
      unblocked.push(sql);
    }
  }
  assert.equal(
    unblocked.length,
    0,
    `MySQL conditional comments /*! ... */ bypassed validateMysqlStudentSQL:\n  - ${unblocked.join('\n  - ')}`
  );
  console.log('[PASS] MySQL conditional comment sandbox bypasses blocked');
}

async function testSqlInfinityNanNotNull() {
  const isPgConfigured =
    Boolean(process.env.DATABASE_URL) || process.env.DB_DIALECT === 'postgres';
  if (!isPgConfigured) {
    console.log('[SKIP] SQL Infinity/NaN-as-NULL PG probe skipped (no PG configured)');
    return;
  }

  const nulls1 = findProblemById('nulls-1');
  assert.ok(nulls1, 'nulls-1 must exist');

  const infQuery = `
    SELECT e.name,
           CASE WHEN b.bonus IS NULL THEN 'Infinity'::float8 ELSE b.bonus::float8 END AS bonus
    FROM Employee e
    LEFT JOIN Bonus b ON e.empId = b.empId
    WHERE b.bonus < 1000 OR b.bonus IS NULL;
  `;
  const nanQuery = `
    SELECT e.name,
           CASE WHEN b.bonus IS NULL THEN 'NaN'::float8 ELSE b.bonus::float8 END AS bonus
    FROM Employee e
    LEFT JOIN Bonus b ON e.empId = b.empId
    WHERE b.bonus < 1000 OR b.bonus IS NULL;
  `;

  try {
    const infRes = await executeQuery(nulls1, infQuery, true);
    assert.equal(
      infRes.status,
      'WRONG_ANSWER',
      `SQL 'Infinity'::float8 must NOT pass as NULL (got ${infRes.status})`
    );

    const nanRes = await executeQuery(nulls1, nanQuery, true);
    assert.equal(
      nanRes.status,
      'WRONG_ANSWER',
      `SQL 'NaN'::float8 must NOT pass as NULL (got ${nanRes.status})`
    );
    console.log('[PASS] SQL Infinity/NaN rejected against NULL');
  } catch (err) {
    if (err?.code === 'ECONNREFUSED' || err?.errno === -4078) {
      console.log('[SKIP] SQL Infinity/NaN PG probe skipped (DB unreachable)');
      return;
    }
    throw err;
  }
}

async function testFullQuizArenaIsolation() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'r3-quiz-isolation-'));
  const prevKey = process.env.ARENA_WRITE_KEY;
  const prevTel = process.env.UNIFIED_TELEMETRY_DIR;
  const OWNER_KEY = 'r3-challenger-owner-key';
  process.env.ARENA_WRITE_KEY = OWNER_KEY;
  process.env.UNIFIED_TELEMETRY_DIR = tmpDir;

  const app = createApp({ rateLimitMax: 500, rateLimitWindowMs: 10_000, telemetryBaseDir: tmpDir });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const ownerHeaders = { 'X-Arena-Key': OWNER_KEY };
    for (const qa of ['system-design', 'data-eng', 'gcp-de']) {
      const vQuizzes = loadQuizzes({ arena: qa, quizKind: 'video' });
      const pQuizzes = loadQuizzes({ arena: qa, quizKind: 'post_exercise' });
      for (const q of [...vQuizzes, ...pQuizzes]) {
        const res = await reqJson(
          baseUrl,
          'POST',
          '/api/quiz/submit',
          { questionId: q.id, selectedOptionIds: q.correctOptionIds },
          ownerHeaders
        );
        assert.equal(res.status, 200);
        assert.equal(res.json.persisted, true);
        assert.equal(res.json.isCorrect, true);
      }
      for (const t of loadTopics({ arena: qa })) {
        const mp = await reqJson(
          baseUrl,
          'POST',
          '/api/modules/progress',
          { arena: qa, topicId: t.id, readingCompleted: true, videoCompleted: true },
          ownerHeaders
        );
        assert.equal(mp.status, 200);
      }
    }

    const [tel, rm, tr, ps] = await Promise.all([
      reqJson(baseUrl, 'GET', '/api/telemetry'),
      reqJson(baseUrl, 'GET', '/api/roadmap'),
      reqJson(baseUrl, 'GET', '/api/tracks'),
      reqJson(baseUrl, 'GET', '/api/progress/state'),
    ]);

    const expectedTotals = { 'system-design': 40, 'data-eng': 30, 'gcp-de': 40 };
    for (const [qa, expTotal] of Object.entries(expectedTotals)) {
      assert.equal(tel.json.byArena[qa].totalQuestions, expTotal);
      assert.equal(tel.json.byArena[qa].answeredCount, 0);
      assert.equal(tel.json.byArena[qa].correctCount, 0);
      assert.equal(rm.json.phases.find((p) => p.arena === qa).completedCount, 0);
    }
    for (const trackId of ['system-design-faang', 'data-eng-modern', 'gcp-pde']) {
      assert.equal(tr.json.find((t) => t.id === trackId).solvedCount, 0);
    }
    assert.equal(ps.json.quizAttempts.length, 0);
    console.log('[PASS] Full 3-quiz-arena isolation across telemetry, roadmap, tracks, and progress/state verified');
  } finally {
    if (prevKey === undefined) delete process.env.ARENA_WRITE_KEY;
    else process.env.ARENA_WRITE_KEY = prevKey;
    if (prevTel === undefined) delete process.env.UNIFIED_TELEMETRY_DIR;
    else process.env.UNIFIED_TELEMETRY_DIR = prevTel;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runTests() {
  try {
    await testFullQuizArenaIsolation();
    testMysqlConditionalCommentBypass();
    await testSqlInfinityNanNotNull();
    console.log('\nALL R3 CHALLENGER JS REGRESSION PROBES PASSED!');
  } finally {
    await closePool().catch(() => {});
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
