import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { renderProgressChart } from '../analytics/chart_service.js';
import { findProblemById } from '../curriculum/loader.js';
import { closePool, ensureAppSchema, getDialect } from '../db.js';
import { executePythonSandbox } from '../runners/python_execution_handler.js';
import { executeQuery, splitStatements } from '../runners/sql_runner.js';
import { createApp } from '../server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const FRONTEND_DIST_DIR = path.join(REPO_ROOT, 'frontend', 'dist');
const CHARTS_SCRIPT = path.join(REPO_ROOT, 'backend', 'analytics', 'charts.py');

function rawHttpGet(port, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function testFrontendBundleAndUiGuardrails() {
  const indexHtmlPath = path.join(FRONTEND_DIST_DIR, 'index.html');
  assert.equal(
    fs.existsSync(indexHtmlPath),
    true,
    'frontend/dist/index.html must exist (run `npm --prefix frontend run build` first)'
  );
  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');

  // Verify index.html does NOT eagerly load/preload Monaco or heavy workers
  const headRefs = [];
  const refRegex = /<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = refRegex.exec(indexHtml)) !== null) {
    headRefs.push(match[1]);
  }

  for (const ref of headRefs) {
    assert.equal(
      /vendor-monaco|monaco-editor/i.test(ref),
      false,
      `dist/index.html must NOT eagerly load/preload Monaco asset: ${ref}`
    );
    assert.equal(
      /(?:ts|css|html|json)\.worker/i.test(ref),
      false,
      `dist/index.html must NOT reference unused language worker: ${ref}`
    );
  }

  // Sum initial JS payloads referenced by index.html (<script src> + <link rel="modulepreload">)
  const initialJsRefs = [];
  const jsRefRegex = /<(?:script\b[^>]*\bsrc|link\b[^>]*rel=["']modulepreload["'][^>]*\bhref)=["'](\/assets\/[^"']+\.js)["'][^>]*>/gi;
  while ((match = jsRefRegex.exec(indexHtml)) !== null) {
    initialJsRefs.push(match[1]);
  }
  assert.ok(initialJsRefs.length >= 1, 'dist/index.html must reference at least one initial JS entry');

  let initialJsRawBytes = 0;
  let initialJsGzipBytes = 0;
  for (const ref of initialJsRefs) {
    const absPath = path.join(FRONTEND_DIST_DIR, ref.replace(/^\//, ''));
    assert.equal(fs.existsSync(absPath), true, `Missing initial JS asset: ${absPath}`);
    const buf = fs.readFileSync(absPath);
    initialJsRawBytes += buf.length;
    initialJsGzipBytes += zlib.gzipSync(buf).length;
  }

  assert.ok(
    initialJsRawBytes < 600 * 1024,
    `Initial preloaded JS too large: ${(initialJsRawBytes / 1024).toFixed(1)} kB (expected < 600 kB vs 5,119.58 kB baseline)`
  );
  assert.ok(
    initialJsGzipBytes < 200 * 1024,
    `Initial preloaded JS gzip too large: ${(initialJsGzipBytes / 1024).toFixed(1)} kB (expected < 200 kB vs 1,328.36 kB baseline)`
  );

  // Verify dist/assets has split chunks for Monaco & RoadmapView and zero unused language workers
  const assetsDir = path.join(FRONTEND_DIST_DIR, 'assets');
  const assetFiles = fs.readdirSync(assetsDir);

  const monacoChunks = assetFiles.filter((f) => /monaco/i.test(f) && f.endsWith('.js'));
  assert.ok(monacoChunks.length >= 1, 'Expected async split Monaco JS chunk in frontend/dist/assets');

  const roadmapChunks = assetFiles.filter((f) => /RoadmapView/i.test(f) && f.endsWith('.js'));
  assert.ok(roadmapChunks.length >= 1, 'Expected async split RoadmapView JS chunk in frontend/dist/assets');

  const forbiddenWorkers = assetFiles.filter((f) => /(?:ts|css|html|json)\.worker/i.test(f));
  assert.equal(
    forbiddenWorkers.length,
    0,
    `Unused Monaco language workers must be tree-shaken: ${forbiddenWorkers.join(', ')}`
  );

  // Verify zero cramped text-[8px], text-[9px], text-[10px] in the 6 target JSX files
  const targetJsx = [
    'frontend/src/components/ProgressDashboard.jsx',
    'frontend/src/components/RoadmapView.jsx',
    'frontend/src/components/StudyGuide.jsx',
    'frontend/src/components/ModuleVideoPanel.jsx',
    'frontend/src/components/ProblemDescription.jsx',
    'frontend/src/components/QuizPanel.jsx',
  ];
  for (const relPath of targetJsx) {
    const content = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
    const tinyMatches = content.match(/\btext-\[(?:8|9|10)px\]/g) || [];
    assert.equal(
      tinyMatches.length,
      0,
      `${relPath} still contains tiny typography classes: ${tinyMatches.join(', ')}`
    );
  }

  // Verify zero pytest / surgical matplotlib policy
  const policyRes = spawnSync(
    process.env.PYTHON_BIN || 'python',
    [path.join(REPO_ROOT, 'backend', 'tests', 'test_no_pytest_matplotlib.py')],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 20_000 }
  );
  assert.equal(
    policyRes.status,
    0,
    `test_no_pytest_matplotlib.py failed:\n${policyRes.stdout}\n${policyRes.stderr}`
  );

  console.log(
    `[PASS] Frontend bundle & UI guardrails verified (initialJS=${(initialJsRawBytes / 1024).toFixed(
      1
    )} kB raw / ${(initialJsGzipBytes / 1024).toFixed(1)} kB gzip, Monaco/Roadmap split, zero tiny typography, policy clean)`
  );
}

function seedIsolatedTelemetry(tmpDir) {
  const logsDir = path.join(tmpDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const sqlRows = [
    {
      timestamp: '2026-12-20 10:15:00',
      arena: 'sql',
      problemId: 'nulls-1',
      problemTitle: '1. Bono de Empleados (Employee Bonus)',
      topicId: 'nulls',
      difficulty: 'Easy',
      status: 'ACCEPTED',
      executionTimeMs: 42,
      query: 'SELECT e.name, b.bonus FROM Employee e LEFT JOIN Bonus b ON e.empId = b.empId WHERE b.bonus < 1000 OR b.bonus IS NULL;',
      rowCount: 3,
    },
  ];
  fs.writeFileSync(
    path.join(logsDir, 'sql_submissions.jsonl'),
    sqlRows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    'utf8'
  );

  const dsaRows = [
    {
      timestamp: '2026-12-21T14:20:00.000Z',
      arena: 'dsa',
      problemId: 'two-sum',
      topicId: 'arrays-and-hashing',
      difficulty: 'Easy',
      status: 'ACCEPTED',
      executionTimeMs: 0.4,
      peakMemoryBytes: 1024,
      passedTests: 5,
      totalTests: 5,
      code: 'class Solution:\n    def twoSum(self, nums, target): pass',
    },
  ];
  fs.writeFileSync(
    path.join(logsDir, 'dsa_submissions.jsonl'),
    dsaRows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    'utf8'
  );

  const state = {
    problems: {
      'nulls-1': {
        problemId: 'nulls-1',
        arena: 'sql',
        topicId: 'nulls',
        status: 'ACCEPTED',
        attempts: 1,
        bestTimeMs: 42,
        lastCode: sqlRows[0].query,
        solvedAt: '2026-12-20 10:15:00',
        updatedAt: '2026-12-20T10:15:00.000Z',
      },
      'two-sum': {
        problemId: 'two-sum',
        arena: 'dsa',
        topicId: 'arrays-and-hashing',
        status: 'ACCEPTED',
        attempts: 1,
        bestTimeMs: 1,
        lastCode: dsaRows[0].code,
        solvedAt: '2026-12-21T14:20:00.000Z',
        updatedAt: '2026-12-21T14:20:00.000Z',
      },
    },
    quizAttempts: [
      {
        id: 1,
        questionId: 'sd-q1',
        arena: 'system-design',
        topicId: 'sd-fundamentals-scale',
        quizKind: 'arena',
        parentId: '',
        selectedOptionIds: ['a'],
        isCorrect: true,
        notes: '',
        createdAt: '2026-12-21T15:00:00.000Z',
      },
    ],
    dailySessions: {
      '2026-12-20': {
        sessionDate: '2026-12-20',
        completedBlocks: ['mon-wake', 'mon-arena'],
        sessionNotes: 'Solid SQL session',
        studyMinutes: 120,
        exercisesCompleted: 3,
        energyRating: 4,
        updatedAt: '2026-12-20T12:00:00.000Z',
      },
      '2026-12-21': {
        sessionDate: '2026-12-21',
        completedBlocks: ['tue-wake', 'tue-arena'],
        sessionNotes: 'DSA warmup',
        studyMinutes: 90,
        exercisesCompleted: 2,
        energyRating: 5,
        updatedAt: '2026-12-21T12:00:00.000Z',
      },
    },
    milestones: {
      'ms-sql-1': {
        milestoneId: 'ms-sql-1',
        status: 'COMPLETED',
        evidenceNote: 'Initial SQL pass',
        completedAt: '2026-12-20T18:30:00.000Z',
        updatedAt: '2026-12-20T18:30:00.000Z',
      },
    },
    moduleProgress: {
      'sql:nulls': {
        arena: 'sql',
        topicId: 'nulls',
        readingCompleted: true,
        readingCompletedAt: '2026-12-20T09:00:00.000Z',
        videoCompleted: true,
        videoCompletedAt: '2026-12-20T09:30:00.000Z',
        updatedAt: '2026-12-20T09:30:00.000Z',
      },
    },
  };
  fs.writeFileSync(path.join(logsDir, 'arena_state.json'), JSON.stringify(state, null, 2), 'utf8');
}

async function testBackendHttpCompressionAndCaching() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ua-perf-http-'));
  const prevTelDir = process.env.UNIFIED_TELEMETRY_DIR;
  process.env.UNIFIED_TELEMETRY_DIR = tmpDir;
  seedIsolatedTelemetry(tmpDir);

  const app = createApp({
    rateLimitMax: 500,
    rateLimitWindowMs: 10_000,
    telemetryBaseDir: tmpDir,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  try {
    const targets = [
      {
        path: '/api/routine',
        expectCacheControl: ['public', 'max-age=300', 'stale-while-revalidate=600'],
        kind: 'json',
      },
      {
        path: '/api/roadmap',
        expectCacheControl: ['private', 'no-cache', 'must-revalidate'],
        kind: 'json',
      },
      {
        path: '/api/telemetry',
        expectCacheControl: ['private', 'no-cache', 'must-revalidate'],
        kind: 'json',
      },
      {
        path: '/api/analytics/charts/study-hours-trend?format=svg',
        expectCacheControl: ['private', 'no-cache', 'must-revalidate'],
        kind: 'svg',
      },
    ];

    for (const target of targets) {
      // 1. Identity / no compression
      const rawRes = await rawHttpGet(port, target.path, {
        'Accept-Encoding': 'br;q=0, gzip;q=0',
      });
      assert.equal(rawRes.status, 200, `${target.path} must return 200`);
      assert.equal(
        rawRes.headers['content-encoding'],
        undefined,
        `${target.path} must respect q=0 and omit Content-Encoding`
      );
      assert.ok(
        String(rawRes.headers['vary'] || '').toLowerCase().includes('accept-encoding'),
        `${target.path} must include Vary: Accept-Encoding`
      );
      assert.ok(rawRes.body.length > 1024, `${target.path} payload expected > 1 KB for compression check`);

      const etag = String(rawRes.headers['etag'] || '');
      assert.ok(etag.startsWith('W/"'), `${target.path} must emit weak ETag (got '${etag}')`);

      const cc = String(rawRes.headers['cache-control'] || '').toLowerCase();
      assert.equal(cc.includes('no-store'), false, `${target.path} must not emit no-store`);
      for (const token of target.expectCacheControl) {
        assert.ok(cc.includes(token), `${target.path} Cache-Control '${cc}' missing '${token}'`);
      }

      // 2. Brotli compression
      const brRes = await rawHttpGet(port, target.path, {
        'Accept-Encoding': 'br, gzip',
      });
      assert.equal(brRes.status, 200);
      assert.equal(
        brRes.headers['content-encoding'],
        'br',
        `${target.path} must serve Content-Encoding: br when client accepts br`
      );
      assert.ok(
        brRes.body.length < rawRes.body.length,
        `${target.path} br size (${brRes.body.length}) must be smaller than raw (${rawRes.body.length})`
      );
      const brDecoded = zlib.brotliDecompressSync(brRes.body).toString('utf8');
      if (target.kind === 'json') {
        assert.doesNotThrow(() => JSON.parse(brDecoded), `${target.path} br payload must decode to valid JSON`);
      } else {
        assert.ok(brDecoded.includes('<svg'), `${target.path} br payload must decode to valid SVG`);
      }

      // 3. Gzip compression + q=0 override on br
      const gzRes = await rawHttpGet(port, target.path, {
        'Accept-Encoding': 'br;q=0, gzip;q=1',
      });
      assert.equal(gzRes.status, 200);
      assert.equal(
        gzRes.headers['content-encoding'],
        'gzip',
        `${target.path} must fall back to gzip when br;q=0`
      );
      const gzDecoded = zlib.gunzipSync(gzRes.body).toString('utf8');
      if (target.kind === 'json') {
        assert.doesNotThrow(() => JSON.parse(gzDecoded));
      } else {
        assert.ok(gzDecoded.includes('<svg'));
      }

      // 4. Conditional 304 Not Modified (must have empty body and NO Content-Encoding)
      const notModRes = await rawHttpGet(port, target.path, {
        'Accept-Encoding': 'br, gzip',
        'If-None-Match': etag,
      });
      assert.equal(notModRes.status, 304, `${target.path} with matching If-None-Match must return 304`);
      assert.equal(notModRes.body.length, 0, `${target.path} 304 response must have empty body`);
      assert.equal(
        notModRes.headers['content-encoding'],
        undefined,
        `${target.path} 304 response must NOT emit Content-Encoding`
      );
    }

    // 5. PNG chart endpoint: not re-compressed, has weak ETag, Cache-Control, and 304 support
    const pngRes = await rawHttpGet(port, '/api/analytics/charts/study-hours-trend?format=png', {
      'Accept-Encoding': 'br, gzip',
    });
    assert.equal(pngRes.status, 200);
    assert.equal(pngRes.headers['content-encoding'], undefined, 'PNG image must not be compressed');
    const pngEtag = String(pngRes.headers['etag'] || '');
    assert.ok(pngEtag.startsWith('W/"'), `PNG endpoint must emit weak ETag (got '${pngEtag}')`);
    const pngCc = String(pngRes.headers['cache-control'] || '').toLowerCase();
    assert.ok(pngCc.includes('private') && pngCc.includes('no-cache') && pngCc.includes('must-revalidate'));
    const png304 = await rawHttpGet(port, '/api/analytics/charts/study-hours-trend?format=png', {
      'If-None-Match': pngEtag,
    });
    assert.equal(png304.status, 304);
    assert.equal(png304.body.length, 0);

    // 6. Filtered telemetry (?arena= and ?track=)
    const sqlTelRes = await rawHttpGet(port, '/api/telemetry?arena=sql', {
      'Accept-Encoding': 'identity',
    });
    assert.equal(sqlTelRes.status, 200);
    const sqlTel = JSON.parse(sqlTelRes.body.toString('utf8'));
    assert.equal(sqlTel.totalSubmissions, 1, '?arena=sql must filter totalSubmissions to SQL only');
    assert.equal(sqlTel.recentSubmissions.length, 1);
    assert.equal(sqlTel.recentSubmissions[0].problemId, 'nulls-1');

    const trackTelRes = await rawHttpGet(port, '/api/telemetry?track=sql-intermediate-advanced', {
      'Accept-Encoding': 'identity',
    });
    assert.equal(trackTelRes.status, 200);
    const trackTel = JSON.parse(trackTelRes.body.toString('utf8'));
    assert.equal(
      trackTel.totalSubmissions,
      1,
      '?track=sql-intermediate-advanced must exclude DSA two-sum submissions'
    );
    assert.equal(trackTel.recentSubmissions[0].problemId, 'nulls-1');

    console.log('[PASS] Backend HTTP br/gzip compression, q=0, weak ETag, 304, Cache-Control & filtered telemetry verified');
  } finally {
    if (prevTelDir === undefined) delete process.env.UNIFIED_TELEMETRY_DIR;
    else process.env.UNIFIED_TELEMETRY_DIR = prevTelDir;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function makeSampleChartPayload(chartType, format, extraMinutes = 0) {
  return {
    chartType,
    format,
    timezone: 'America/El_Salvador',
    sessions: [
      {
        sessionDate: '2026-12-20',
        studyMinutes: 95 + extraMinutes,
        exercisesCompleted: 3,
        energyRating: 4,
      },
      {
        sessionDate: '2026-12-21',
        studyMinutes: 140 + extraMinutes,
        exercisesCompleted: 5,
        energyRating: 5,
      },
      {
        sessionDate: '2026-12-22',
        studyMinutes: 75 + extraMinutes,
        exercisesCompleted: 2,
        energyRating: 3,
      },
    ],
    byArena: {
      sql: { total: 36, completed: 11, modulesTotal: 12, readingDone: 6, videoDone: 5, quizTotal: 36, quizDone: 10 },
      pandas: { total: 24, completed: 3, modulesTotal: 8, readingDone: 2, videoDone: 2, quizTotal: 24, quizDone: 2 },
      backend: { total: 24, completed: 2, modulesTotal: 8, readingDone: 1, videoDone: 1, quizTotal: 24, quizDone: 1 },
      dsa: { total: 44, completed: 4, modulesTotal: 12, readingDone: 3, videoDone: 2, quizTotal: 44, quizDone: 3 },
      'system-design': { total: 40, completed: 5, modulesTotal: 8, readingDone: 2, videoDone: 1, quizTotal: 40, quizDone: 5 },
      'data-eng': { total: 30, completed: 0, modulesTotal: 6, readingDone: 0, videoDone: 0, quizTotal: 30, quizDone: 0 },
      'gcp-de': { total: 40, completed: 0, modulesTotal: 8, readingDone: 0, videoDone: 0, quizTotal: 40, quizDone: 0 },
    },
    milestones: [
      { id: 'ms-1', title: 'SQL Foundations', status: 'completed', completedAt: '2026-12-20T14:30:00Z' },
      { id: 'ms-2', title: 'SQL Joins', status: 'completed', completedAt: '2026-12-21T19:45:00Z' },
      { id: 'ms-3', title: 'Pandas Core', status: 'in_progress', completedAt: null },
    ],
  };
}

async function testMatplotlibQualityAndWarmWorker() {
  const pythonBin = process.env.PYTHON_BIN || 'python';
  const chartTypes = ['study-hours-trend', 'arena-progress', 'milestone-velocity'];

  for (const chartType of chartTypes) {
    const svgRun = spawnSync(pythonBin, [CHARTS_SCRIPT], {
      input: JSON.stringify(makeSampleChartPayload(chartType, 'svg')),
      encoding: 'utf8',
      timeout: 25_000,
    });
    assert.equal(svgRun.status, 0, `charts.py SVG failed for ${chartType}: ${svgRun.stderr}`);
    const svgText = svgRun.stdout;
    assert.ok(svgText.includes('<svg'), `${chartType} must emit SVG markup`);
    assert.ok(
      /\b(?:AM|PM)\b/.test(svgText),
      `${chartType} SVG must preserve plain-text 12-hour AM/PM labels (svg.fonttype: none)`
    );

    // Check sans-serif font stack and forbid bare DejaVu Sans or serif fallback without sans-serif
    const fontFamilyDecls = [
      ...(svgText.match(/font-family\s*:\s*[^;"]+/gi) || []),
      ...(svgText.match(/font-family\s*=\s*"[^"]+"/gi) || []),
    ];
    assert.ok(fontFamilyDecls.length > 0, `${chartType} SVG must include font-family declarations`);
    for (const decl of fontFamilyDecls) {
      assert.ok(
        /\bsans-serif\b/i.test(decl),
        `${chartType} SVG font-family declaration missing sans-serif fallback: ${decl}`
      );
      assert.equal(
        /(?:^|[\s,'":])serif\b/i.test(decl.replace(/sans-serif/gi, '')),
        false,
        `${chartType} SVG must not include serif fallback: ${decl}`
      );
    }

    // Check all font-size & CSS font: shorthand declarations are >= 10pt/px (allow >= 9.9 for floating formatting)
    const fontSizes = [];
    const fsRegex = /(?:font-size\s*[:=]\s*['"]?([0-9]+(?:\.[0-9]+)?)|font\s*:\s*[^;"]*?\b([0-9]+(?:\.[0-9]+)?)\s*(?:px|pt))/gi;
    let m;
    while ((m = fsRegex.exec(svgText)) !== null) {
      fontSizes.push(Number(m[1] || m[2]));
    }
    assert.ok(fontSizes.length > 0, `${chartType} SVG must contain font-size rules`);
    const minFont = Math.min(...fontSizes);
    assert.ok(
      minFont >= 9.9,
      `${chartType} SVG contains overly small font-size (${minFont}); expected >= 10`
    );

    const pngRun = spawnSync(pythonBin, [CHARTS_SCRIPT], {
      input: JSON.stringify(makeSampleChartPayload(chartType, 'png')),
      timeout: 25_000,
    });
    assert.equal(pngRun.status, 0, `charts.py PNG failed for ${chartType}`);
    assert.equal(
      pngRun.stdout.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      true,
      `${chartType} PNG must start with PNG magic bytes`
    );
  }

  // Test warm worker reuse via chart_service.js using distinct uncached payloads
  const tCold0 = performance.now();
  const r1 = await renderProgressChart(makeSampleChartPayload('study-hours-trend', 'svg', 1));
  const coldMs = performance.now() - tCold0;
  assert.ok(r1.bodyBuffer.toString('utf8').includes('<svg'));

  const tWarm1 = performance.now();
  const r2 = await renderProgressChart(makeSampleChartPayload('arena-progress', 'svg', 2));
  const warmMs1 = performance.now() - tWarm1;
  assert.ok(r2.bodyBuffer.toString('utf8').includes('<svg'));

  const tWarm2 = performance.now();
  const r3 = await renderProgressChart(makeSampleChartPayload('milestone-velocity', 'svg', 3));
  const warmMs2 = performance.now() - tWarm2;
  assert.ok(r3.bodyBuffer.toString('utf8').includes('<svg'));

  assert.ok(
    Math.min(warmMs1, warmMs2) < coldMs * 0.75 || Math.min(warmMs1, warmMs2) < 500,
    `Warm chart worker renders should beat cold spawn (cold=${coldMs.toFixed(1)}ms, warm1=${warmMs1.toFixed(
      1
    )}ms, warm2=${warmMs2.toFixed(1)}ms)`
  );

  // Verify natural Node event-loop exit after rendering a chart (no hanging worker pipes)
  const exitCheck = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { renderProgressChart } from './backend/analytics/chart_service.js';
       const r = await renderProgressChart({ chartType: 'study-hours-trend', format: 'svg', sessions: [], byArena: {}, milestones: [] });
       if (!r.bodyBuffer.length) process.exit(2);`,
    ],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 15_000 }
  );
  assert.equal(
    exitCheck.status,
    0,
    `Node process must exit cleanly after chart_service.js render without hanging (status=${exitCheck.status}, err=${exitCheck.stderr})`
  );

  console.log(
    `[PASS] Matplotlib typography/contrast & warm worker verified (cold=${coldMs.toFixed(
      1
    )}ms, warm=${warmMs1.toFixed(1)}ms / ${warmMs2.toFixed(1)}ms)`
  );
}

async function runPythonProblem(problem, overrideCode = null, extraOpts = {}) {
  const isSubmit = Boolean(extraOpts.isSubmit);
  const visible = problem.visibleTestCases || [];
  const hidden = problem.hiddenTestCases || [];
  const testCases = extraOpts.testCases ?? (isSubmit ? [...visible, ...hidden] : visible);
  const t0 = performance.now();
  const res = await executePythonSandbox({
    problemId: problem.id,
    functionName: problem.functionName || 'app',
    executionMode: problem.executionMode || 'function',
    userCode: overrideCode ?? problem.referenceSolution,
    codec: problem.codec || 'primitive',
    isInPlace: Boolean(problem.isInPlace),
    inPlaceParam: problem.inPlaceParam || 'nums',
    unordered: Boolean(problem.unordered),
    innerUnordered: Boolean(problem.innerUnordered),
    forbidLoops: problem.forbidLoops !== undefined ? Boolean(problem.forbidLoops) : true,
    orderMatters: problem.orderMatters !== undefined ? Boolean(problem.orderMatters) : true,
    checkIndex: Boolean(problem.checkIndex),
    mockApiSpec: problem.mockApiSpec || null,
    timeLimitMs: extraOpts.timeLimitMs ?? problem.timeLimitMs ?? 3000,
    memoryLimitMb: problem.memoryLimitMb || 256,
    testCases,
    isSubmit,
    hiddenTestCaseIds: isSubmit ? hidden.map((tc) => tc.id) : [],
  });
  return { res, wallMs: performance.now() - t0 };
}

async function testPythonAndSqlRunners() {
  const pd1 = findProblemById('pd-map-1');
  const fastapi1 = findProblemById('be-rt-1');
  const rest1 = findProblemById('be-rest-1');
  const dsa1 = findProblemById('two-sum');
  assert.ok(pd1 && fastapi1 && rest1 && dsa1, 'Sample curriculum problems must exist');

  // 1. Warm vs cold Python runner latency (Pandas & FastAPI)
  const pdCold = await runPythonProblem(pd1, null, { isSubmit: true });
  assert.equal(pdCold.res.status, 'ACCEPTED', `Pandas cold failed: ${pdCold.res.error}`);
  const pdWarm = await runPythonProblem(pd1, null, { isSubmit: true });
  assert.equal(pdWarm.res.status, 'ACCEPTED', `Pandas warm failed: ${pdWarm.res.error}`);
  assert.ok(
    pdWarm.wallMs < pdCold.wallMs,
    `Expected warm Pandas run (${pdWarm.wallMs.toFixed(1)}ms) faster than cold (${pdCold.wallMs.toFixed(1)}ms)`
  );

  const faCold = await runPythonProblem(fastapi1, null, { isSubmit: true });
  assert.equal(faCold.res.status, 'ACCEPTED', `FastAPI cold failed: ${faCold.res.error}`);
  const faWarm = await runPythonProblem(fastapi1, null, { isSubmit: true });
  assert.equal(faWarm.res.status, 'ACCEPTED', `FastAPI warm failed: ${faWarm.res.error}`);
  assert.ok(
    faWarm.wallMs < faCold.wallMs || faWarm.wallMs < 500,
    `Expected warm FastAPI run (${faWarm.wallMs.toFixed(1)}ms) faster than cold (${faCold.wallMs.toFixed(1)}ms)`
  );

  const restRun = await runPythonProblem(rest1, null, { isSubmit: true });
  assert.equal(restRun.res.status, 'ACCEPTED', `REST client run failed: ${restRun.res.error}`);

  const dsaRun = await runPythonProblem(dsa1, null, { isSubmit: true });
  assert.equal(dsaRun.res.status, 'ACCEPTED', `DSA run failed: ${dsaRun.res.error}`);

  // 2. Python sandbox isolation checks on warm worker
  // 2a. sys.stdout prints captured without corrupting NDJSON framing
  const printCode = `class Solution:
    def twoSum(self, nums, target):
        print("USER_STDOUT_PROBE")
        print('{"id":"fake","ok":false}')
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
        return []`;
  const printRun = await runPythonProblem(dsa1, printCode);
  assert.equal(printRun.res.status, 'ACCEPTED');
  assert.ok(
    String(printRun.res.userStdout || '').includes('USER_STDOUT_PROBE'),
    'userStdout must capture user print output'
  );

  // 2b. os.getcwd() mutation isolated across runs
  const cwdProbe = await runPythonProblem(
    dsa1,
    `import os
class Solution:
    def twoSum(self, nums, target):
        print("CWD=" + os.getcwd())
        os.chdir(os.path.dirname(os.path.abspath("/")))
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
        return []`
  );
  assert.equal(cwdProbe.res.status, 'ACCEPTED');
  const firstCwdLine = String(cwdProbe.res.userStdout || '').split(/\r?\n/).find((l) => l.startsWith('CWD='));

  const cwdAfter = await runPythonProblem(
    dsa1,
    `import os
class Solution:
    def twoSum(self, nums, target):
        print("CWD=" + os.getcwd())
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
        return []`
  );
  assert.equal(cwdAfter.res.status, 'ACCEPTED');
  const secondCwdLine = String(cwdAfter.res.userStdout || '').split(/\r?\n/).find((l) => l.startsWith('CWD='));
  assert.equal(secondCwdLine, firstCwdLine, `os.getcwd() leaked across runs: ${firstCwdLine} vs ${secondCwdLine}`);

  // 2c. sys.setrecursionlimit isolation
  const recMutate = await runPythonProblem(
    dsa1,
    `import sys
class Solution:
    def twoSum(self, nums, target):
        sys.setrecursionlimit(40)
        return [0, 1] if nums[0] + nums[1] == target else [1, 2]`,
    { testCases: [dsa1.visibleTestCases[0]] }
  );
  assert.equal(recMutate.res.status, 'ACCEPTED');

  const recVerify = await runPythonProblem(
    dsa1,
    `class Solution:
    def twoSum(self, nums, target):
        def dive(n):
            return 0 if n == 0 else dive(n - 1)
        dive(150)
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
        return []`
  );
  assert.equal(
    recVerify.res.status,
    'ACCEPTED',
    `sys.setrecursionlimit leaked into subsequent run: ${recVerify.res.error}`
  );

  // 2d. SystemExit isolation
  const sysExitRun = await runPythonProblem(
    dsa1,
    `class Solution:
    def twoSum(self, nums, target):
        raise SystemExit(1)`
  );
  assert.equal(sysExitRun.res.status, 'RUNTIME_ERROR', 'SystemExit must map to RUNTIME_ERROR');
  const postExitRun = await runPythonProblem(dsa1, null, { isSubmit: true });
  assert.equal(postExitRun.res.status, 'ACCEPTED', 'Worker must recover cleanly after SystemExit');

  // 2e. TIME_LIMIT_EXCEEDED isolation
  const tleRun = await runPythonProblem(
    dsa1,
    `class Solution:
    def twoSum(self, nums, target):
        while True:
            pass`,
    { timeLimitMs: 250, testCases: [dsa1.visibleTestCases[0]] }
  );
  assert.equal(tleRun.res.status, 'TIME_LIMIT_EXCEEDED', 'Infinite loop must trigger TIME_LIMIT_EXCEEDED');
  const postTlePandas = await runPythonProblem(pd1, null, { isSubmit: true });
  assert.equal(
    postTlePandas.res.status,
    'ACCEPTED',
    `Runner must recover cleanly after TLE (got ${postTlePandas.res.status}: ${postTlePandas.res.error})`
  );

  // 2f. Natural Node exit after executePythonSandbox
  const pyExitCheck = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { executePythonSandbox } from './backend/runners/python_execution_handler.js';
       const res = await executePythonSandbox({
         problemId: 'exit-probe',
         functionName: 'add',
         executionMode: 'function',
         userCode: 'def add(a, b): return a + b',
         testCases: [{ id: 1, input: { a: 2, b: 3 }, expected: 5 }],
       });
       if (res.status !== 'ACCEPTED') process.exit(2);`,
    ],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 15_000 }
  );
  assert.equal(
    pyExitCheck.status,
    0,
    `Node process must exit cleanly after executePythonSandbox without hanging (status=${pyExitCheck.status}, err=${pyExitCheck.stderr})`
  );

  // 3. SQL runner checks (trailing -- comment & mid-batch DDL recovery)
  const splitComment = splitStatements('SELECT 1 -- trailing comment', 'postgres');
  assert.equal(splitComment.length, 1);

  const isPg = getDialect() === 'postgres';
  if (isPg) {
    try {
      await ensureAppSchema();
      const nulls1 = findProblemById('nulls-1');
      const baseSql = (nulls1.solutionSQL_pg || nulls1.solutionSQL).trim().replace(/;+$/, '');
      const trailingCommentSql = `${baseSql} -- trailing comment must not swallow savepoint release`;
      const commentRes = await executeQuery(nulls1, trailingCommentSql, true);
      assert.equal(
        commentRes.status,
        'ACCEPTED',
        `SQL query with trailing -- comment failed: ${commentRes.error}`
      );

      // Mid-batch DDL failure must not poison pgPool for subsequent queries
      const brokenDdlProblem = {
        id: 'reg-broken-ddl',
        arena: 'sql',
        schemaDDL: 'CREATE TABLE ok_tbl (id INT); CREATE TABLE bad_tbl (;',
        seedDML: '',
        solutionSQL: 'SELECT 1 AS x;',
        expectedColumns: ['x'],
        orderMatters: false,
      };
      let ddlRejected = false;
      try {
        const ddlErrRes = await executeQuery(brokenDdlProblem, 'SELECT 1 AS x;', false);
        ddlRejected = ddlErrRes.status === 'ERROR';
      } catch {
        ddlRejected = true;
      }
      assert.equal(ddlRejected, true, 'Broken DDL must fail cleanly without succeeding');

      const postDdlRes = await executeQuery(nulls1, baseSql, true);
      assert.equal(
        postDdlRes.status,
        'ACCEPTED',
        `Subsequent SQL query after mid-batch DDL failure failed: ${postDdlRes.error}`
      );
      console.log(
        `[PASS] Python & SQL runners verified (Pandas ${pdCold.wallMs.toFixed(0)}ms->${pdWarm.wallMs.toFixed(
          0
        )}ms, FastAPI ${faCold.wallMs.toFixed(0)}ms->${faWarm.wallMs.toFixed(0)}ms, isolation + PG SQL batching clean)`
      );
    } catch (err) {
      if (err?.code === 'ECONNREFUSED' || err?.errno === -4078) {
        console.log(
          `[PASS] Python runners verified (Pandas ${pdCold.wallMs.toFixed(0)}ms->${pdWarm.wallMs.toFixed(
            0
          )}ms, FastAPI ${faCold.wallMs.toFixed(0)}ms->${faWarm.wallMs.toFixed(0)}ms); live PG SQL probe skipped (DB unreachable)`
        );
      } else {
        throw err;
      }
    }
  } else {
    console.log(
      `[PASS] Python runners verified (Pandas ${pdCold.wallMs.toFixed(0)}ms->${pdWarm.wallMs.toFixed(
        0
      )}ms, FastAPI ${faCold.wallMs.toFixed(0)}ms->${faWarm.wallMs.toFixed(0)}ms); live PG SQL probe skipped (dialect=${getDialect()})`
    );
  }
}

async function main() {
  try {
    testFrontendBundleAndUiGuardrails();
    await testBackendHttpCompressionAndCaching();
    await testMatplotlibQualityAndWarmWorker();
    await testPythonAndSqlRunners();
    console.log('\nALL PERFORMANCE, CACHING & READABILITY ACCEPTANCE TESTS PASSED!');
  } finally {
    await closePool().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
