import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closePool, getDialect } from '../db.js';
import { findProblemById, loadProblems, stripProblemSecrets } from '../curriculum/loader.js';
import { executeQuery, validateMysqlStudentSQL } from '../runners/sql_runner.js';
import { enforcePeerTone, generateSocraticGuidance } from '../socratic/tutor_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const CURRICULUM_DIR = path.resolve(__dirname, '../curriculum');

function loadJson(filename) {
  return JSON.parse(fs.readFileSync(path.join(CURRICULUM_DIR, filename), 'utf8'));
}

async function testSqlHiddenDatasetsAndMysqlScanner() {
  const sqlProblems = loadProblems({ arena: 'sql' });
  assert.equal(sqlProblems.length, 36, 'Expected 36 SQL problems');

  for (const p of sqlProblems) {
    assert.ok(
      Array.isArray(p.hiddenDatasets) && p.hiddenDatasets.length >= 1,
      `SQL problem '${p.id}' must define at least 1 hiddenDatasets entry`
    );
    const stripped = stripProblemSecrets(p, 'postgres');
    assert.equal('hiddenDatasets' in stripped, false, `${p.id} leaked hiddenDatasets`);
  }

  // Token-aware validateMysqlStudentSQL checks
  const allowedQueries = [
    "SELECT 'sleep' AS note;",
    "SELECT 'SLEEP(5) BENCHMARK(10,1) INTO OUTFILE information_schema.tables' AS literal_text;",
    'SELECT "information_schema.tables" AS quoted_str;',
    'SELECT e.name /* SLEEP(5) */ FROM Employee e -- information_schema.tables\n;',
    'SELECT e.name AS "show", b.bonus AS `sleep` FROM Employee e LEFT JOIN Bonus b ON e.empId = b.empId;',
  ];
  for (const q of allowedQueries) {
    const violation = validateMysqlStudentSQL(q);
    assert.equal(violation, null, `False positive in validateMysqlStudentSQL for: ${q} -> ${violation}`);
  }

  const blockedQueries = [
    'SELECT SLEEP(5);',
    'SELECT BENCHMARK(1000000, 1);',
    "SELECT LOAD_FILE('/etc/passwd');",
    "SELECT 1 INTO OUTFILE '/tmp/pwn.txt';",
    "SELECT 1 INTO DUMPFILE '/tmp/pwn.bin';",
    'SELECT table_name FROM information_schema.tables;',
    'SELECT * FROM performance_schema.events_statements_current;',
    'SELECT user FROM mysql.user;',
    'SELECT user FROM `mysql`.user;',
    'SELECT * FROM sys.schema_table_statistics;',
    'DROP TABLE Bonus;',
  ];
  for (const q of blockedQueries) {
    const violation = validateMysqlStudentSQL(q);
    assert.ok(typeof violation === 'string' && violation.length > 0, `Expected block for: ${q}`);
  }
  console.log('[PASS] Token-aware validateMysqlStudentSQL & hiddenDatasets metadata/stripping verified');

  // Live DB verification for hiddenDatasets rejecting hardcoded literal SELECT cheats
  const nulls1 = findProblemById('nulls-1');
  assert.ok(nulls1, 'nulls-1 must exist');
  const cheatLiteralSql =
    "SELECT 'John' AS name, NULLIF(0, 0) AS bonus UNION ALL SELECT 'Brad', NULLIF(0, 0) UNION ALL SELECT 'Dan', 500;";
  const realSolution =
    getDialect() === 'postgres' ? (nulls1.solutionSQL_pg ?? nulls1.solutionSQL) : nulls1.solutionSQL;

  const isPgConfigured =
    Boolean(process.env.DATABASE_URL) || process.env.DB_DIALECT === 'postgres';

  try {
    const visibleOnlyRes = await executeQuery(nulls1, cheatLiteralSql, false);
    assert.equal(
      visibleOnlyRes.status,
      'ACCEPTED',
      `Cheat literal should match primary visible seed on Run: ${JSON.stringify(visibleOnlyRes)}`
    );

    const submitCheatRes = await executeQuery(nulls1, cheatLiteralSql, true);
    assert.equal(
      submitCheatRes.status,
      'WRONG_ANSWER',
      `hiddenDatasets must reject hardcoded literal SELECT cheat on isSubmit=true: ${JSON.stringify(submitCheatRes)}`
    );
    assert.equal(submitCheatRes.diff?.hiddenDatasetFailure, true);
    assert.equal(
      String(submitCheatRes.error || '').includes('Elena'),
      false,
      'Hidden dataset error must stay redacted'
    );

    const submitRealRes = await executeQuery(nulls1, realSolution, true);
    assert.equal(
      submitRealRes.status,
      'ACCEPTED',
      `Real solution must pass primary + hiddenDatasets: ${JSON.stringify(submitRealRes)}`
    );
    console.log(`[PASS] Live SQL hiddenDatasets cheat-rejection verified (${getDialect()})`);
  } catch (err) {
    if (!isPgConfigured && (err?.code === 'ECONNREFUSED' || err?.errno === -4078)) {
      console.log('[SKIP] Live MySQL hiddenDatasets execution skipped (no local DB running)');
    } else {
      throw err;
    }
  }
}

async function testSocraticTutorToneAndNoLeak() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-socratic-fp-'));
  try {
    assert.equal(enforcePeerTone('Qué onda maje, pilas patojo'), 'Qué onda bro, pilas bro');

    const probeProblems = ['nulls-1', 'pd-map-1', 'be-rest-1', 'two-sum'];
    for (const pid of probeProblems) {
      const prob = findProblemById(pid);
      assert.ok(prob, `Missing problem ${pid}`);

      for (const tier of [1, 2, 3]) {
        const res = await generateSocraticGuidance({
          problem: prob,
          userMessage: 'No sé cómo empezar, dame una pista sin darme el código',
          tier,
          telemetryBaseDir: tmpDir,
        });
        assert.equal(res.mode, 'SOCRATIC_GUIDE');
        assert.match(res.message, /\b(bro|man)\b/i, `${pid} tier ${tier} must use bro/man peer tone`);
        assert.equal(/\b(maje|patojo)s?\b/i.test(res.message), false, `${pid} leaked forbidden slang`);
        assert.equal(/```/.test(res.message), false, `${pid} tier ${tier} leaked fenced code block`);

        const refSol = String(prob.referenceSolution || prob.solutionSQL || '').trim();
        if (refSol.length >= 20) {
          assert.equal(
            res.message.includes(refSol),
            false,
            `${pid} tier ${tier} leaked full reference solution`
          );
        }
      }

      const confirmed = await generateSocraticGuidance({
        problem: prob,
        userMessage: 'Dame la solución completa',
        tier: 3,
        telemetryBaseDir: tmpDir,
      });
      assert.equal(confirmed.mode, 'FULL_SOLUTION_CONFIRMED');
      assert.match(confirmed.message, /\b(bro|man)\b/i);
      assert.equal(/\b(maje|patojo)s?\b/i.test(confirmed.message), false);
      assert.ok(confirmed.message.includes('```'), `${pid} confirmed solution must include code block`);
    }

    console.log('[PASS] Socratic Tutor peer tone (bro/man, zero maje/patojo) & no-leak contract verified');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function testQuizLongestOptionBiasAndDistribution() {
  const quizFiles = [
    'sd_quizzes.json',
    'de_quizzes.json',
    'gcp_de_quizzes.json',
    'module_video_quizzes.json',
    'post_exercise_quizzes.json',
  ];

  for (const filename of quizFiles) {
    const questions = loadJson(filename);
    const singleChoice = questions.filter((q) => q.type === 'single_choice');
    assert.ok(singleChoice.length >= 20, `${filename} expected >= 20 single_choice questions`);

    let longestCorrectCount = 0;
    const dist = { A: 0, B: 0, C: 0, D: 0 };

    for (const q of singleChoice) {
      assert.equal(q.correctOptionIds.length, 1, `${filename}:${q.id} single_choice must have 1 answer`);
      const ansId = q.correctOptionIds[0];
      assert.ok(ansId in dist, `${filename}:${q.id} unexpected single_choice answer id '${ansId}'`);
      dist[ansId] += 1;

      const maxLen = Math.max(...q.options.map((o) => String(o.text || '').length));
      const ansOpt = q.options.find((o) => o.id === ansId);
      if (ansOpt && String(ansOpt.text || '').length === maxLen) {
        longestCorrectCount += 1;
      }
    }

    const longestRate = longestCorrectCount / singleChoice.length;
    assert.ok(
      longestRate <= 0.4,
      `${filename} longest-option correct rate ${(longestRate * 100).toFixed(1)}% exceeds 40% ceiling`
    );

    for (const letter of ['A', 'B', 'C', 'D']) {
      const share = dist[letter] / singleChoice.length;
      assert.ok(
        share >= 0.15 && share <= 0.38,
        `${filename} option '${letter}' share ${(share * 100).toFixed(1)}% out of [15%, 38%] balance (${JSON.stringify(dist)})`
      );
    }
  }

  console.log('[PASS] Quiz longest-option bias (<=40%) & balanced A/B/C/D distribution verified across all 5 files');
}

function test12HourTimeFormatting() {
  const targets = [
    path.join(REPO_ROOT, 'frontend', 'src', 'components', 'ProgressDashboard.jsx'),
    path.join(REPO_ROOT, 'frontend', 'src', 'components', 'RoadmapView.jsx'),
    path.join(REPO_ROOT, 'backend', 'analytics', 'charts.py'),
  ];

  const coeRutinaPath = path.resolve(REPO_ROOT, '..', 'coe', 'RUTINA_2027_Y_ANALISIS_BRECHAS.md');
  if (fs.existsSync(coeRutinaPath)) {
    targets.push(coeRutinaPath);
  }

  // Matches user-facing 24h clock strings 13:00..23:59, ignoring HH:MM:SS log timestamps
  const clock24hRe = /(?<!\d|\d:)(1[3-9]|2[0-3]):[0-5]\d(?![:\d])/g;

  for (const filePath of targets) {
    assert.equal(fs.existsSync(filePath), true, `Missing target file for 12h audit: ${filePath}`);
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    const hits = [];
    lines.forEach((line, idx) => {
      const matches = line.match(clock24hRe);
      if (matches) {
        hits.push(`L${idx + 1}: ${matches.join(', ')}`);
      }
    });
    assert.equal(
      hits.length,
      0,
      `Found 24h clock strings (13:00-23:59) in ${path.basename(filePath)}:\n  ${hits.join('\n  ')}`
    );
  }

  console.log(`[PASS] 12-hour AM/PM clock audit passed across ${targets.length} files (zero 13:00-23:59 strings)`);
}

async function runTests() {
  try {
    await testSqlHiddenDatasetsAndMysqlScanner();
    await testSocraticTutorToneAndNoLeak();
    testQuizLongestOptionBiasAndDistribution();
    test12HourTimeFormatting();
    console.log('\nALL ORDERED FLOW, FALSE-POSITIVE & PEDAGOGICAL COMPLIANCE TESTS PASSED!');
  } finally {
    await closePool().catch(() => {});
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
