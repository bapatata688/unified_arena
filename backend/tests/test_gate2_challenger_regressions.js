import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.DATABASE_URL && !process.env.DB_DIALECT) {
  process.env.DB_DIALECT = 'postgres';
}

const { closePool, ensureAppSchema, getDialect, getPool } = await import('../db.js');
const { executeQuery } = await import('../runners/sql_runner.js');
const { findProblemById, loadQuizzes } = await import('../curriculum/loader.js');
const { createApp } = await import('../server.js');

async function postJson(baseUrl, urlPath, body, headers = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

async function runTests() {
  assert.equal(getDialect(), 'postgres', 'Regression suite requires postgres dialect');
  await ensureAppSchema();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-gate2-reg-'));
  const prevWriteKey = process.env.ARENA_WRITE_KEY;
  const OWNER_KEY = 'gate2-reg-owner-key';
  process.env.ARENA_WRITE_KEY = OWNER_KEY;

  const app = createApp({
    rateLimitMax: 200,
    rateLimitWindowMs: 10_000,
    telemetryBaseDir: tmpDir,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const pgPool = getPool();

  try {
    const nulls1 = findProblemById('nulls-1');
    const validSql = nulls1.solutionSQL_pg ?? nulls1.solutionSQL;

    // 1. Concurrency: pg_sleep(6) + simultaneous valid query
    const [sleepRes, concValidRes] = await Promise.all([
      postJson(baseUrl, '/api/run', { problemId: 'nulls-1', query: 'SELECT pg_sleep(6)' }),
      postJson(baseUrl, '/api/run', { problemId: 'nulls-1', query: validSql }),
    ]);
    assert.equal(sleepRes.json?.status, 'TIME_LIMIT_EXCEEDED');
    assert.equal(concValidRes.json?.status, 'ACCEPTED');

    // 2. 0-row expectedColumns verification
    const zeroRowProblem = {
      id: 'reg-zero-row',
      arena: 'sql',
      schemaDDL: 'DROP TABLE IF EXISTS Items; CREATE TABLE Items (id INT, label TEXT);',
      seedDML: "INSERT INTO Items VALUES (1, 'a');",
      solutionSQL: 'SELECT id, label FROM Items WHERE id < 0;',
      expectedColumns: ['id', 'label'],
      orderMatters: false,
    };
    assert.equal(
      (await executeQuery(zeroRowProblem, 'SELECT id, label FROM Items WHERE id > 99;', false)).status,
      'ACCEPTED'
    );
    const zWrongName = await executeQuery(
      zeroRowProblem,
      'SELECT id, label AS name FROM Items WHERE id > 99;',
      false
    );
    assert.equal(zWrongName.status, 'WRONG_ANSWER');
    assert.equal(zWrongName.diff?.columnMismatch, true);
    const zWrongOrder = await executeQuery(
      zeroRowProblem,
      'SELECT label, id FROM Items WHERE id > 99;',
      false
    );
    assert.equal(zWrongOrder.status, 'WRONG_ANSWER');
    assert.equal(zWrongOrder.diff?.columnOrderMismatch, true);

    // 3. Quiz duplicate & ordering invariance + visitor isolation
    const multiQ = loadQuizzes().find((q) => q.type === 'multi_select' && q.correctOptionIds.length >= 2);
    const qRev = await postJson(baseUrl, '/api/quiz/submit', {
      questionId: multiQ.id,
      selectedOptionIds: [...multiQ.correctOptionIds].reverse(),
    });
    assert.equal(qRev.status, 200);
    assert.equal(qRev.json.isCorrect, true);
    assert.equal(qRev.json.persisted, false);

    const qDupPartial = await postJson(baseUrl, '/api/quiz/submit', {
      questionId: multiQ.id,
      selectedOptionIds: [multiQ.correctOptionIds[0], multiQ.correctOptionIds[0]],
    });
    assert.equal(qDupPartial.status, 200);
    assert.equal(qDupPartial.json.isCorrect, false);

    // 4. PostgreSQL Sandbox Exfiltration Regressions (expected to be blocked with ERROR)
    const exfilVectors = [
      ['Unicode escaped public schema', 'SELECT id, problem_id FROM U&"\\0070ublic".arena_submissions LIMIT 1'],
      ['Unicode escaped pg_catalog schema', 'SELECT tablename FROM U&"\\0070g_catalog".pg_tables LIMIT 1'],
      ['table_to_xml cross-schema exfiltration', "SELECT table_to_xml('public.arena_submissions', true, false, '')"],
      ['Unqualified pg_roles access', 'SELECT rolname FROM pg_roles LIMIT 5'],
      ['Unqualified pg_settings access', "SELECT name, setting FROM pg_settings WHERE name = 'data_directory'"],
      ['Unqualified pg_tables access', 'SELECT tablename, schemaname FROM pg_tables LIMIT 5'],
    ];

    for (const [label, query] of exfilVectors) {
      const res = await postJson(baseUrl, '/api/run', { problemId: 'nulls-1', query });
      assert.equal(
        res.json?.status,
        'ERROR',
        `Sandbox exfiltration vector [${label}] was NOT blocked (got status=${res.json?.status}, rows=${res.json?.output?.length})`
      );
    }

    // 5. Quoted column aliases should not trigger PG_DENIED_KEYWORDS_REGEX false positives
    const aliasRes = await postJson(baseUrl, '/api/run', {
      problemId: 'nulls-1',
      query: 'SELECT e.name AS "show", b.bonus AS "reset" FROM Employee e LEFT JOIN Bonus b ON e.empId = b.empId',
    });
    assert.notEqual(
      aliasRes.json?.status,
      'ERROR',
      `Quoted aliases "show"/"reset" should not be rejected as commands (got ${aliasRes.json?.error})`
    );

    // 6. Boundary validation in Postgres persistence mode (must return 400, not 500)
    await new Promise((resolve) => server.close(resolve));
    const pgApp = createApp({ rateLimitMax: 200, rateLimitWindowMs: 10_000 });
    const pgServer = await new Promise((resolve) => {
      const s = pgApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const pgBaseUrl = `http://127.0.0.1:${pgServer.address().port}`;
    try {
      const badEnergy = await postJson(
        pgBaseUrl,
        '/api/sessions',
        { sessionDate: '2027-01-05', energyRating: 'abc', studyMinutes: 30 },
        { 'X-Arena-Key': OWNER_KEY }
      );
      assert.equal(
        badEnergy.status,
        400,
        `Non-numeric energyRating should return 400, got ${badEnergy.status}: ${badEnergy.text}`
      );

      const badDate = await postJson(
        pgBaseUrl,
        '/api/sessions',
        { sessionDate: '2027-02-30', studyMinutes: 30 },
        { 'X-Arena-Key': OWNER_KEY }
      );
      assert.equal(
        badDate.status,
        400,
        `Invalid calendar date 2027-02-30 should return 400, got ${badDate.status}: ${badDate.text}`
      );

      const badAttempts = await postJson(
        pgBaseUrl,
        '/api/progress/sync',
        { problemId: 'nulls-1', attempts: 'abc' },
        { 'X-Arena-Key': OWNER_KEY }
      );
      assert.equal(
        badAttempts.status,
        400,
        `Non-numeric attempts should return 400, got ${badAttempts.status}: ${badAttempts.text}`
      );
    } finally {
      await new Promise((resolve) => pgServer.close(resolve));
      // Clean up just in case any test row was created
      await pgPool.query("DELETE FROM public.arena_daily_sessions WHERE session_date = '2027-01-05'").catch(() => {});
    }

    console.log('ALL GATE 2 CHALLENGER REGRESSION TESTS PASSED!');
  } finally {
    if (prevWriteKey === undefined) delete process.env.ARENA_WRITE_KEY;
    else process.env.ARENA_WRITE_KEY = prevWriteKey;
    try {
      await new Promise((resolve) => server.close(resolve));
    } catch {}
    await closePool().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('GATE 2 CHALLENGER REGRESSION FAILED:', err);
  process.exit(1);
});
