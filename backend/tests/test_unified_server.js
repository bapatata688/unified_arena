import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool, { getDialect } from '../db.js';
import { createApp } from '../server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const CURRICULUM_DIR = path.resolve(__dirname, '../curriculum');

function loadJson(filename) {
  return JSON.parse(fs.readFileSync(path.join(CURRICULUM_DIR, filename), 'utf8'));
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-e2e-'));
  const repoSqlProgressPath = path.join(REPO_ROOT, 'sql_progress.txt');
  const repoSqlProgressStatBefore = fs.existsSync(repoSqlProgressPath)
    ? fs.statSync(repoSqlProgressPath)
    : null;

  const prevWriteKey = process.env.ARENA_WRITE_KEY;
  delete process.env.ARENA_WRITE_KEY;

  const app = createApp({
    rateLimitMax: 30,
    rateLimitWindowMs: 10_000,
    telemetryBaseDir: tmpDir,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Static SPA serving from frontend/dist on single server
    const distIndexPath = path.join(REPO_ROOT, 'frontend', 'dist', 'index.html');
    assert.equal(
      fs.existsSync(distIndexPath),
      true,
      'frontend/dist/index.html must exist (run npm run build:frontend)'
    );

    const spaRes = await fetch(`${baseUrl}/`);
    assert.equal(spaRes.status, 200, 'GET / must return 200');
    assert.ok(
      (spaRes.headers.get('content-type') || '').includes('text/html'),
      'GET / must serve text/html'
    );
    const spaHtml = await spaRes.text();
    assert.ok(spaHtml.toLowerCase().includes('<html') && spaHtml.includes('root'), 'GET / must serve SPA HTML');

    const fallbackRes = await fetch(`${baseUrl}/arena/pandas`);
    assert.equal(fallbackRes.status, 200, 'SPA fallback route must return 200');
    assert.ok((fallbackRes.headers.get('content-type') || '').includes('text/html'));
    console.log('[PASS] Single-server frontend/dist SPA & fallback serving verified');

    // 2. GET /api/health (unthrottled)
    let activeDialect = getDialect();
    for (let i = 0; i < 35; i++) {
      const hRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(hRes.status, 200, `GET /api/health must never be rate limited (req ${i + 1})`);
      if (i === 0) {
        const hJson = await hRes.json();
        assert.equal(hJson.status, 'ok');
        assert.equal(hJson.service, 'unified-arena');
        assert.deepEqual(hJson.arenas, [
          'sql',
          'dsa',
          'pandas',
          'backend',
          'system-design',
          'data-eng',
          'gcp-de',
        ]);
        assert.ok(hJson.sqlDialect === 'mysql' || hJson.sqlDialect === 'postgres');
        assert.equal(typeof hJson.writeProtected, 'boolean');
        activeDialect = hJson.sqlDialect;
      }
    }
    console.log('[PASS] GET /api/health verified & unthrottled across 35 requests');

    // 3. GET /api/arenas (7 arenas: 4 coding + 3 quiz)
    const arenasRes = await fetch(`${baseUrl}/api/arenas`);
    assert.equal(arenasRes.status, 200);
    const arenas = await arenasRes.json();
    assert.equal(arenas.length, 7);
    const arenaById = Object.fromEntries(arenas.map((a) => [a.id, a]));
    assert.equal(arenaById.sql.kind, 'code');
    assert.equal(arenaById.sql.topicCount, 12);
    assert.equal(arenaById.sql.problemCount, 36);
    assert.equal(arenaById.sql.sqlDialect, activeDialect);
    assert.equal(arenaById.dsa.kind, 'code');
    assert.equal(arenaById.dsa.topicCount, 12);
    assert.equal(arenaById.dsa.problemCount, 44);
    assert.equal(arenaById.pandas.kind, 'code');
    assert.equal(arenaById.pandas.topicCount, 8);
    assert.equal(arenaById.pandas.problemCount, 24);
    assert.equal(arenaById.backend.kind, 'code');
    assert.equal(arenaById.backend.topicCount, 8);
    assert.equal(arenaById.backend.problemCount, 24);
    assert.equal(arenaById['system-design'].kind, 'quiz');
    assert.equal(arenaById['system-design'].topicCount, 8);
    assert.ok(arenaById['system-design'].quizCount >= 40, 'system-design must have >= 40 quizzes');
    assert.equal(arenaById['data-eng'].kind, 'quiz');
    assert.equal(arenaById['data-eng'].topicCount, 6);
    assert.ok(arenaById['data-eng'].quizCount >= 30, 'data-eng must have >= 30 quizzes');
    assert.equal(arenaById['gcp-de'].kind, 'quiz');
    assert.equal(arenaById['gcp-de'].topicCount, 8);
    assert.ok(arenaById['gcp-de'].quizCount >= 40, 'gcp-de must have >= 40 quizzes');
    console.log('[PASS] GET /api/arenas verified (7 arenas: 4 code + 3 quiz)');

    // 4. GET /api/tracks (8 canonical tracks)
    const expectedTracks = [
      'sql-intermediate-advanced',
      'problem-solving',
      'rest-api-intermediate',
      'python-basic',
      'swe',
      'system-design-faang',
      'data-eng-modern',
      'gcp-pde',
    ];
    const tracksRes = await fetch(`${baseUrl}/api/tracks`);
    assert.equal(tracksRes.status, 200);
    const tracks = await tracksRes.json();
    assert.equal(tracks.length, 8);
    for (const tid of expectedTracks) {
      const t = tracks.find((x) => x.id === tid);
      assert.ok(t, `Missing track ${tid}`);
      assert.ok(typeof t.name === 'string' && t.name.length > 0);
      assert.ok((t.totalCount ?? t.problemCount) > 0, `Track ${tid} must have totalCount > 0`);
      assert.equal(t.solvedCount, 0, `Fresh tmpDir should have solvedCount 0 for ${tid}`);
    }
    console.log('[PASS] GET /api/tracks verified for all 7 canonical tracks');

    // 5. GET /api/topics & GET /api/problems & GET /api/quizzes
    const allTopics = await (await fetch(`${baseUrl}/api/topics`)).json();
    const allProblems = await (await fetch(`${baseUrl}/api/problems`)).json();
    const allQuizzes = await (await fetch(`${baseUrl}/api/quizzes`)).json();
    assert.equal(allTopics.length, 62);
    assert.equal(allProblems.length, 128);
    assert.ok(allQuizzes.length >= 110);

    for (const t of allTopics) {
      assert.ok(['sql', 'dsa', 'pandas', 'backend', 'system-design', 'data-eng', 'gcp-de'].includes(t.arena));
      assert.ok(Array.isArray(t.certTracks));
      assert.ok(typeof (t.guideMarkdown || t.guide) === 'string' && (t.guideMarkdown || t.guide).length > 0);
    }

    for (const tid of expectedTracks) {
      const filteredProbs = await (await fetch(`${baseUrl}/api/problems?track=${tid}`)).json();
      const filteredQuizzes = await (await fetch(`${baseUrl}/api/quizzes?track=${tid}`)).json();
      assert.ok(
        filteredProbs.length + filteredQuizzes.length > 0,
        `Track ${tid} filter returned empty items`
      );
      for (const p of filteredProbs) {
        assert.ok(p.certTracks.includes(tid), `Problem ${p.id} missing track ${tid}`);
      }
      for (const q of filteredQuizzes) {
        assert.ok(q.certTracks.includes(tid), `Quiz ${q.id} missing track ${tid}`);
        assert.equal('correctOptionIds' in q, false, `Quiz ${q.id} leaked correctOptionIds`);
        assert.equal('explanation' in q, false, `Quiz ${q.id} leaked explanation`);
      }
    }

    const pdWinProbs = await (
      await fetch(`${baseUrl}/api/problems?arena=pandas&topicId=pandas-window-transform`)
    ).json();
    assert.equal(pdWinProbs.length, 3);
    console.log('[PASS] GET /api/topics, /api/problems, /api/quizzes filtering verified');

    // 6. GET /api/notebooks & GET /api/notebooks/:slug
    const nbListRes = await fetch(`${baseUrl}/api/notebooks`);
    assert.equal(nbListRes.status, 200);
    const notebooks = await nbListRes.json();
    assert.equal(notebooks.length, 12, 'Expected 12 Blind 75 notebooks');
    const nbDetailRes = await fetch(`${baseUrl}/api/notebooks/${notebooks[0].slug}`);
    assert.equal(nbDetailRes.status, 200);
    const nbDetail = await nbDetailRes.json();
    assert.equal(nbDetail.slug, notebooks[0].slug);
    assert.ok(Array.isArray(nbDetail.cells) && nbDetail.cells.length > 0);
    assert.ok('cellType' in nbDetail.cells[0] && 'source' in nbDetail.cells[0]);
    const nb404 = await fetch(`${baseUrl}/api/notebooks/nonexistent-notebook-slug`);
    assert.equal(nb404.status, 404);
    console.log('[PASS] GET /api/notebooks & /api/notebooks/:slug verified');

    // 7. Secret stripping across all 4 coding arenas
    const sqlProblems = loadJson('sql_problems.json');
    const dsaProblems = loadJson('dsa_problems.json');
    const pandasProblems = loadJson('pandas_problems.json');
    const backendProblems = loadJson('backend_problems.json');

    const sampleIds = [
      sqlProblems[0].id,
      dsaProblems[0].id,
      pandasProblems[0].id,
      backendProblems[0].id,
    ];
    for (const pid of sampleIds) {
      const detail = await (await fetch(`${baseUrl}/api/problems/${pid}`)).json();
      assert.equal('solutionSQL' in detail, false, `${pid} leaked solutionSQL`);
      assert.equal('solutionSQL_pg' in detail, false, `${pid} leaked solutionSQL_pg`);
      assert.equal('referenceSolution' in detail, false, `${pid} leaked referenceSolution`);
      assert.equal('hiddenTestCases' in detail, false, `${pid} leaked hiddenTestCases`);
    }
    console.log('[PASS] Secret stripping verified across all 4 coding arenas');

    // 8. POST /api/run & POST /api/submit across all 4 coding arenas + isolated telemetry
    const sqlSample = sqlProblems.find((p) => p.id === 'nulls-1') || sqlProblems[0];
    const sqlSolution =
      activeDialect === 'postgres'
        ? sqlSample.solutionSQL_pg ?? sqlSample.solutionSQL
        : sqlSample.solutionSQL;
    const dsaSample = dsaProblems.find((p) => p.id === 'two-sum') || dsaProblems[0];
    const pdSample = pandasProblems[0];
    const restSample = backendProblems.find((p) => p.executionMode === 'rest_client');
    const fastapiSample = backendProblems.find((p) => p.executionMode === 'fastapi_app');

    // 8a. SQL via `query` field
    const sqlRun = await (
      await fetch(`${baseUrl}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: sqlSample.id, query: sqlSolution }),
      })
    ).json();
    assert.equal(sqlRun.status, 'ACCEPTED', `SQL /api/run failed: ${JSON.stringify(sqlRun)}`);

    const sqlSubmit = await (
      await fetch(`${baseUrl}/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: sqlSample.id, query: sqlSolution }),
      })
    ).json();
    assert.equal(sqlSubmit.status, 'ACCEPTED');

    // 8b. DSA
    const dsaRun = await (
      await fetch(`${baseUrl}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: dsaSample.id, code: dsaSample.referenceSolution }),
      })
    ).json();
    assert.equal(dsaRun.status, 'ACCEPTED');

    const dsaSubmit = await (
      await fetch(`${baseUrl}/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: dsaSample.id, code: dsaSample.referenceSolution }),
      })
    ).json();
    assert.equal(dsaSubmit.status, 'ACCEPTED');

    // 8c. Pandas
    const pdRun = await (
      await fetch(`${baseUrl}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: pdSample.id, code: pdSample.referenceSolution }),
      })
    ).json();
    assert.equal(pdRun.status, 'ACCEPTED', `Pandas /api/run failed: ${JSON.stringify(pdRun)}`);

    const pdSubmit = await (
      await fetch(`${baseUrl}/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: pdSample.id, code: pdSample.referenceSolution }),
      })
    ).json();
    assert.equal(pdSubmit.status, 'ACCEPTED');

    // 8d. Backend (both rest_client & fastapi_app)
    const restRun = await (
      await fetch(`${baseUrl}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: restSample.id, code: restSample.referenceSolution }),
      })
    ).json();
    assert.equal(restRun.status, 'ACCEPTED', `REST /api/run failed: ${JSON.stringify(restRun)}`);

    const fastapiSubmit = await (
      await fetch(`${baseUrl}/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: fastapiSample.id, code: fastapiSample.referenceSolution }),
      })
    ).json();
    assert.equal(fastapiSubmit.status, 'ACCEPTED', `FastAPI /api/submit failed: ${JSON.stringify(fastapiSubmit)}`);

    // Verify isolated telemetry files across all 4 coding arenas
    for (const arenaName of ['sql', 'dsa', 'pandas', 'backend']) {
      assert.equal(
        fs.existsSync(path.join(tmpDir, `${arenaName}_progress.txt`)),
        true,
        `Missing ${arenaName}_progress.txt in tmpDir`
      );
      assert.equal(
        fs.existsSync(path.join(tmpDir, 'logs', `${arenaName}_submissions.jsonl`)),
        true,
        `Missing logs/${arenaName}_submissions.jsonl in tmpDir`
      );
    }

    // Verify GET /api/telemetry unified & filtered across all 6 arenas
    const telAll = await (await fetch(`${baseUrl}/api/telemetry`)).json();
    assert.equal(telAll.totalSubmissions, 4);
    assert.equal(telAll.solvedCount, 4);
    assert.ok(
      telAll.byArena &&
        telAll.byArena.sql &&
        telAll.byArena.dsa &&
        telAll.byArena.pandas &&
        telAll.byArena.backend &&
        telAll.byArena['system-design'] &&
        telAll.byArena['data-eng'] &&
        telAll.byArena['gcp-de']
    );
    assert.ok(telAll.byTrack && telAll.byTrack.swe && telAll.byTrack['gcp-pde']);
    assert.ok(Array.isArray(telAll.history) && telAll.history.length === 4);
    assert.ok(Array.isArray(telAll.recentSubmissions) && telAll.recentSubmissions.length === 4);

    const telPandas = await (await fetch(`${baseUrl}/api/telemetry?arena=pandas`)).json();
    assert.equal(telPandas.totalSubmissions, 1);
    assert.equal(telPandas.solvedCount, 1);

    // Ensure repo-root sql_progress.txt was NOT mutated
    if (repoSqlProgressStatBefore) {
      const repoSqlProgressStatAfter = fs.statSync(repoSqlProgressPath);
      assert.equal(repoSqlProgressStatAfter.size, repoSqlProgressStatBefore.size, 'Repo sql_progress.txt must not be mutated');
      assert.equal(repoSqlProgressStatAfter.mtimeMs, repoSqlProgressStatBefore.mtimeMs, 'Repo sql_progress.txt mtime must not change');
    }
    console.log('[PASS] POST /api/run & /api/submit across all 4 coding arenas + isolated telemetry verified');

    // 9. GET /api/roadmap, GET /api/routine, GET /api/export/bitacora
    const roadmapRes = await fetch(`${baseUrl}/api/roadmap`);
    assert.equal(roadmapRes.status, 200);
    const roadmapJson = await roadmapRes.json();
    assert.equal(roadmapJson.phases.length, 7);
    assert.ok(Array.isArray(roadmapJson.gapAnalysis) && roadmapJson.gapAnalysis.length >= 6);

    const routineRes = await fetch(`${baseUrl}/api/routine`);
    assert.equal(routineRes.status, 200);
    const routineJson = await routineRes.json();
    assert.equal(routineJson.version, '2027.1');
    assert.equal(Object.keys(routineJson.days || {}).length, 7);

    const bitMdRes = await fetch(`${baseUrl}/api/export/bitacora?format=md`);
    assert.equal(bitMdRes.status, 200);
    assert.ok((bitMdRes.headers.get('content-type') || '').includes('text/markdown'));
    const bitMd = await bitMdRes.text();
    assert.ok(bitMd.includes('# Bitácora Unified Arena'));

    const bitJsonRes = await fetch(`${baseUrl}/api/export/bitacora?format=json`);
    assert.equal(bitJsonRes.status, 200);
    const bitJson = await bitJsonRes.json();
    assert.equal(bitJson.summary.totalCodingSolved, 4);
    console.log('[PASS] GET /api/roadmap, /api/routine, /api/export/bitacora verified');

    // 10. POST /api/socratic across arenas
    const socHint = await (
      await fetch(`${baseUrl}/api/socratic`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: pdSample.id, message: 'Give me a hint', tier: 1 }),
      })
    ).json();
    assert.equal(socHint.mode, 'SOCRATIC_GUIDE');

    const socConfirm = await (
      await fetch(`${baseUrl}/api/socratic`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: pdSample.id, message: 'Dame la solución completa' }),
      })
    ).json();
    assert.equal(socConfirm.mode, 'FULL_SOLUTION_CONFIRMED');
    console.log('[PASS] POST /api/socratic verified');

    // 10b. Ordered Module Flow (/api/modules/:arena/:topicId/flow, /api/modules/progress 401/200)
    //      & Matplotlib Analytics Charts (/api/analytics/charts/:chartType)
    const flowRes = await fetch(`${baseUrl}/api/modules/sql/nulls/flow`);
    assert.equal(flowRes.status, 200, 'GET /api/modules/sql/nulls/flow must return 200');
    const flowJson = await flowRes.json();
    assert.equal(flowJson.arena, 'sql');
    assert.equal(flowJson.topicId, 'nulls');
    assert.equal(flowJson.readingCompleted, false);
    assert.equal(flowJson.videoCompleted, false);
    assert.ok(Array.isArray(flowJson.videoMiniQuizzes) && flowJson.videoMiniQuizzes.length >= 2);
    assert.ok(flowJson.postExerciseQuizzes && flowJson.postExerciseQuizzes['nulls-1']);
    for (const vq of flowJson.videoMiniQuizzes) {
      assert.equal('correctOptionIds' in vq, false);
      assert.equal('explanation' in vq, false);
    }

    const E2E_WRITE_KEY = 'e2e-module-progress-key';
    process.env.ARENA_WRITE_KEY = E2E_WRITE_KEY;
    try {
      const mod401 = await fetch(`${baseUrl}/api/modules/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arena: 'sql', topicId: 'nulls', readingCompleted: true }),
      });
      assert.equal(mod401.status, 401, 'POST /api/modules/progress must return 401 without X-Arena-Key');

      const mod200 = await fetch(`${baseUrl}/api/modules/progress`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Arena-Key': E2E_WRITE_KEY,
        },
        body: JSON.stringify({
          arena: 'sql',
          topicId: 'nulls',
          readingCompleted: true,
          videoCompleted: true,
        }),
      });
      assert.equal(mod200.status, 200, 'POST /api/modules/progress must return 200 with valid X-Arena-Key');
      const mod200Json = await mod200.json();
      assert.equal(mod200Json.ok, true);
      assert.equal(mod200Json.persisted, true);
      assert.equal(mod200Json.progress.readingCompleted, true);
      assert.equal(mod200Json.progress.videoCompleted, true);

      // Seed a daily session so study-hours-trend chart renders populated data too
      const sessRes = await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Arena-Key': E2E_WRITE_KEY,
        },
        body: JSON.stringify({
          sessionDate: '2027-01-05',
          studyMinutes: 95,
          exercisesCompleted: 4,
          energyRating: 4,
        }),
      });
      assert.equal(sessRes.status, 200);
    } finally {
      delete process.env.ARENA_WRITE_KEY;
    }

    const chartTrendSvg = await fetch(`${baseUrl}/api/analytics/charts/study-hours-trend?format=svg`);
    assert.equal(chartTrendSvg.status, 200, 'study-hours-trend SVG must return 200');
    assert.ok((chartTrendSvg.headers.get('content-type') || '').includes('image/svg+xml'));
    const trendSvgBody = await chartTrendSvg.text();
    assert.ok(trendSvgBody.includes('<svg') && trendSvgBody.includes('</svg>'));

    const chartArenaPng = await fetch(`${baseUrl}/api/analytics/charts/arena-progress?format=png`);
    assert.equal(chartArenaPng.status, 200, 'arena-progress PNG must return 200');
    assert.ok((chartArenaPng.headers.get('content-type') || '').includes('image/png'));
    const arenaPngBuf = Buffer.from(await chartArenaPng.arrayBuffer());
    assert.equal(arenaPngBuf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

    const chartVelSvg = await fetch(`${baseUrl}/api/analytics/charts/milestone-velocity?format=svg`);
    assert.equal(chartVelSvg.status, 200, 'milestone-velocity SVG must return 200');
    assert.ok((chartVelSvg.headers.get('content-type') || '').includes('image/svg+xml'));
    const velSvgBody = await chartVelSvg.text();
    assert.ok(velSvgBody.includes('<svg') && velSvgBody.includes('</svg>'));

    const badChartType = await fetch(`${baseUrl}/api/analytics/charts/unknown-chart?format=svg`);
    assert.equal(badChartType.status, 400, 'Invalid chartType must return 400');

    const badChartFormat = await fetch(`${baseUrl}/api/analytics/charts/study-hours-trend?format=jpg`);
    assert.equal(badChartFormat.status, 400, 'Invalid chart format must return 400');
    console.log('[PASS] Ordered module flow (401/200) & /api/analytics/charts SVG/PNG/400 verified');

    // 11. Security invariants: CORS 403, invalid JSON 400, empty 400, >10k chars 413, >64KB 413, rate limit 429
    const cors403 = await fetch(`${baseUrl}/api/arenas`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(cors403.status, 403);

    const badJson400 = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"problemId": "nulls-1", ',
    });
    assert.equal(badJson400.status, 400);

    const empty400 = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: '', code: '' }),
    });
    assert.equal(empty400.status, 400);

    const long413 = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: dsaSample.id, code: 'x'.repeat(10_001) }),
    });
    assert.equal(long413.status, 413);

    const big413 = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemId: dsaSample.id, code: 'pass', pad: 'a'.repeat(70_000) }),
    });
    assert.equal(big413.status, 413);

    let got429 = false;
    for (let i = 0; i < 35; i++) {
      const rlRes = await fetch(`${baseUrl}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: 'non-existent-rl-test', code: 'pass' }),
      });
      if (rlRes.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true, 'Expected HTTP 429 on /api/run burst');
    console.log('[PASS] Security invariants (CORS 403, JSON 400, limits 413, rate limit 429) verified');

    console.log('\nALL UNIFIED SINGLE-SERVER E2E ACCEPTANCE TESTS PASSED!');
  } finally {
    if (prevWriteKey === undefined) delete process.env.ARENA_WRITE_KEY;
    else process.env.ARENA_WRITE_KEY = prevWriteKey;
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
