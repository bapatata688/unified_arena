import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../db.js';
import { createApp } from '../server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CURRICULUM_DIR = path.resolve(__dirname, '../curriculum');

const ARENA_SPECS = [
  {
    arena: 'sql',
    topicsFile: 'sql_topics.json',
    itemsFile: 'sql_problems.json',
    kind: 'problem',
    expectedModules: 12,
    expectedItems: 36,
  },
  {
    arena: 'pandas',
    topicsFile: 'pandas_topics.json',
    itemsFile: 'pandas_problems.json',
    kind: 'problem',
    expectedModules: 8,
    expectedItems: 24,
  },
  {
    arena: 'backend',
    topicsFile: 'backend_topics.json',
    itemsFile: 'backend_problems.json',
    kind: 'problem',
    expectedModules: 8,
    expectedItems: 24,
  },
  {
    arena: 'dsa',
    topicsFile: 'dsa_topics.json',
    itemsFile: 'dsa_problems.json',
    kind: 'problem',
    expectedModules: 12,
    expectedItems: 44,
  },
  {
    arena: 'system-design',
    topicsFile: 'sd_topics.json',
    itemsFile: 'sd_quizzes.json',
    kind: 'quiz',
    expectedModules: 8,
    expectedItems: 40,
  },
  {
    arena: 'data-eng',
    topicsFile: 'de_topics.json',
    itemsFile: 'de_quizzes.json',
    kind: 'quiz',
    expectedModules: 6,
    expectedItems: 30,
  },
  {
    arena: 'gcp-de',
    topicsFile: 'gcp_de_topics.json',
    itemsFile: 'gcp_de_quizzes.json',
    kind: 'quiz',
    expectedModules: 8,
    expectedItems: 40,
  },
];

const VALID_DIFFICULTIES = new Set(['Easy', 'Medium', 'Hard']);
const VALID_LANGS = new Set(['en', 'es']);
const SECRET_KEYS = [
  'solutionSQL',
  'solutionSQL_pg',
  'referenceSolution',
  'hiddenTestCases',
  'hiddenDatasets',
  'correctOptionIds',
  'explanation',
];
const PLACEHOLDER_UPPER_RE = /(?<![\p{L}\p{N}_])(?:TODO|TBD)(?![\p{L}\p{N}_])/u;
const PLACEHOLDER_TEXT_RE = /(?<![\p{L}\p{N}_])(?:placeholder|lorem ipsum|coming soon)(?![\p{L}\p{N}_])/iu;

function hasPlaceholder(text) {
  return PLACEHOLDER_UPPER_RE.test(text) || PLACEHOLDER_TEXT_RE.test(text);
}
const ANSWER_LEAK_RE = /\b(?:correct\s+(?:answer|option)|respuesta\s+correcta)\s*(?:is|es|:)\s*[A-D]\b/i;

function loadJson(filename) {
  const filePath = path.join(CURRICULUM_DIR, filename);
  assert.equal(fs.existsSync(filePath), true, `Missing curriculum file: ${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractYouTubeVideoId(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

  let videoId = null;
  if (host === 'youtube.com' || host === 'm.youtube.com') {
    if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v');
    } else if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || null;
    }
  } else if (host === 'youtu.be') {
    videoId = parsed.pathname.slice(1).split('/')[0] || null;
  }

  return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
}

function assertAcyclicDag(modules, arena) {
  const byId = new Map(modules.map((m) => [m.topicId, m]));
  const state = new Map(); // 0/undefined=unvisited, 1=visiting, 2=visited

  function dfs(topicId, stack) {
    const curState = state.get(topicId) || 0;
    if (curState === 1) {
      assert.fail(`Cycle detected in ${arena} prerequisites: ${[...stack, topicId].join(' -> ')}`);
    }
    if (curState === 2) return;

    state.set(topicId, 1);
    const mod = byId.get(topicId);
    for (const prereqId of mod.prerequisites) {
      assert.notEqual(prereqId, topicId, `${arena}.${topicId} cannot list itself as a prerequisite`);
      const prereqMod = byId.get(prereqId);
      assert.ok(prereqMod, `${arena}.${topicId} references unknown prerequisite '${prereqId}'`);
      assert.ok(
        prereqMod.tier < mod.tier || prereqMod.order < mod.order,
        `${arena}.${topicId} (tier ${mod.tier}, order ${mod.order}) must follow prerequisite '${prereqId}' (tier ${prereqMod.tier}, order ${prereqMod.order})`
      );
      dfs(prereqId, [...stack, topicId]);
    }
    state.set(topicId, 2);
  }

  for (const mod of modules) {
    dfs(mod.topicId, []);
  }
}

function assertNoSecretLeaks(item, sourceItem, contextLabel) {
  for (const key of SECRET_KEYS) {
    assert.equal(key in item, false, `${contextLabel} leaked secret field '${key}'`);
  }

  const summaryNorm = normalizeText(item.summary);
  assert.equal(hasPlaceholder(item.summary), false, `${contextLabel} summary contains placeholder text`);
  assert.equal(ANSWER_LEAK_RE.test(item.summary), false, `${contextLabel} summary leaks quiz answer`);

  const secretStrings = [
    sourceItem?.solutionSQL,
    sourceItem?.solutionSQL_pg,
    sourceItem?.referenceSolution,
    sourceItem?.explanation,
  ]
    .map((s) => normalizeText(s))
    .filter((s) => s.length >= 30);

  for (const secret of secretStrings) {
    assert.equal(
      summaryNorm.includes(secret),
      false,
      `${contextLabel} summary leaked solution/explanation text`
    );
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchYouTubeOEmbed(videoUrl) {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
  const maxAttempts = 4;
  let lastErr = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(endpoint, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'unified-arena-oembed-verifier/1.0',
        },
        signal: AbortSignal.timeout(10_000),
      });

      if (res.status === 200) {
        const data = await res.json();
        return { status: 200, data };
      }

      const shouldRetry = res.status === 429 || res.status >= 500;
      if (!shouldRetry || attempt === maxAttempts) {
        const bodySnippet = (await res.text().catch(() => '')).slice(0, 200);
        throw new Error(`HTTP ${res.status} for ${videoUrl}: ${bodySnippet}`);
      }

      const retryAfterSec = Number(res.headers.get('retry-after'));
      const backoffMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000
          : 500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
      await sleep(backoffMs);
    } catch (err) {
      lastErr = err;
      if (attempt === maxAttempts) break;
      const backoffMs = 500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
      await sleep(backoffMs);
    }
  }

  throw lastErr || new Error(`Failed to fetch oEmbed for ${videoUrl}`);
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = Array.from({ length: items.length });
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

function validateCurriculumAndRoadmapStructure() {
  const roadmap = loadJson('roadmap.json');
  assert.ok(roadmap && typeof roadmap === 'object', 'roadmap.json must be an object');
  assert.ok(Array.isArray(roadmap.phases), 'roadmap.json must contain phases[]');
  assert.equal(roadmap.phases.length, 7, `Expected 7 phases, got ${roadmap.phases.length}`);

  let totalModules = 0;
  let totalItems = 0;
  const videoChecks = [];
  const sourceItemById = new Map();

  for (const spec of ARENA_SPECS) {
    const phase = roadmap.phases.find((p) => p.arena === spec.arena);
    assert.ok(phase, `roadmap.json missing phase for arena '${spec.arena}'`);
    assert.ok(Array.isArray(phase.modules), `Phase '${spec.arena}' missing modules[]`);
    assert.equal(
      phase.modules.length,
      spec.expectedModules,
      `Phase '${spec.arena}' expected ${spec.expectedModules} modules, got ${phase.modules.length}`
    );

    const topics = loadJson(spec.topicsFile);
    const sourceItems = loadJson(spec.itemsFile);
    const topicIdsInJson = new Set(topics.map((t) => t.id));
    const sourceById = new Map(sourceItems.map((it) => [it.id, it]));

    assert.equal(
      topics.length,
      spec.expectedModules,
      `${spec.topicsFile} expected ${spec.expectedModules} topics, got ${topics.length}`
    );
    assert.equal(
      sourceItems.length,
      spec.expectedItems,
      `${spec.itemsFile} expected ${spec.expectedItems} items, got ${sourceItems.length}`
    );

    const seenModuleTopics = new Set();
    const seenItemIds = new Set();

    phase.modules.forEach((mod, modIdx) => {
      const ctx = `${spec.arena}.modules[${modIdx}] (${mod.topicId || 'missing'})`;
      assert.equal(mod.order, modIdx + 1, `${ctx} order must be contiguous 1-based (expected ${modIdx + 1}, got ${mod.order})`);
      assert.ok(typeof mod.topicId === 'string' && mod.topicId.length > 0, `${ctx} missing topicId`);
      assert.ok(topicIdsInJson.has(mod.topicId), `${ctx} topicId '${mod.topicId}' not found in ${spec.topicsFile}`);
      assert.equal(seenModuleTopics.has(mod.topicId), false, `${ctx} duplicate module topicId '${mod.topicId}'`);
      seenModuleTopics.add(mod.topicId);

      assert.ok(typeof mod.title === 'string' && mod.title.trim().length > 0, `${ctx} missing title`);
      assert.ok(
        typeof mod.summary === 'string' && mod.summary.trim().length >= 20,
        `${ctx} summary must be >= 20 chars`
      );
      assert.equal(hasPlaceholder(mod.summary), false, `${ctx} summary contains placeholder text`);
      assert.ok(Array.isArray(mod.prerequisites), `${ctx} prerequisites must be an array`);
      assert.ok(Number.isInteger(mod.tier) && mod.tier >= 0, `${ctx} tier must be a non-negative integer`);

      // YouTube recommendations contract
      assert.ok(Array.isArray(mod.youtubeVideos), `${ctx} youtubeVideos must be an array`);
      assert.ok(
        mod.youtubeVideos.length >= 1 && mod.youtubeVideos.length <= 2,
        `${ctx} must have 1 to 2 youtubeVideos, got ${mod.youtubeVideos.length}`
      );

      mod.youtubeVideos.forEach((video, vIdx) => {
        const vCtx = `${ctx}.youtubeVideos[${vIdx}]`;
        assert.ok(typeof video.title === 'string' && video.title.trim().length > 0, `${vCtx} missing title`);
        assert.ok(typeof video.url === 'string' && video.url.trim().length > 0, `${vCtx} missing url`);
        assert.ok(extractYouTubeVideoId(video.url), `${vCtx} invalid YouTube URL: ${video.url}`);
        assert.ok(VALID_LANGS.has(video.lang), `${vCtx} lang must be 'en' or 'es', got '${video.lang}'`);
        assert.ok(
          typeof video.summary === 'string' && video.summary.trim().length >= 15,
          `${vCtx} title-derived summary must be >= 15 chars`
        );
        assert.equal(hasPlaceholder(video.summary), false, `${vCtx} summary contains placeholder text`);
        videoChecks.push({ ctx: vCtx, video });
      });

      // Module items contract
      assert.ok(Array.isArray(mod.items) && mod.items.length > 0, `${ctx} must have non-empty items[]`);
      mod.items.forEach((item, itemIdx) => {
        const iCtx = `${ctx}.items[${itemIdx}] (${item.id || 'missing'})`;
        assert.equal(
          item.order,
          itemIdx + 1,
          `${iCtx} order must be contiguous 1-based (expected ${itemIdx + 1}, got ${item.order})`
        );
        assert.ok(typeof item.id === 'string' && item.id.length > 0, `${iCtx} missing id`);
        assert.equal(item.kind, spec.kind, `${iCtx} kind must be '${spec.kind}', got '${item.kind}'`);
        assert.equal(seenItemIds.has(item.id), false, `${iCtx} duplicate item id '${item.id}'`);
        seenItemIds.add(item.id);

        const src = sourceById.get(item.id);
        assert.ok(src, `${iCtx} id '${item.id}' not found in ${spec.itemsFile}`);
        assert.equal(
          src.topicId,
          mod.topicId,
          `${iCtx} belongs to topic '${src.topicId}' in ${spec.itemsFile}, not '${mod.topicId}'`
        );
        sourceItemById.set(`${spec.arena}:${item.id}`, src);

        assert.ok(typeof item.title === 'string' && item.title.trim().length > 0, `${iCtx} missing title`);
        assert.ok(VALID_DIFFICULTIES.has(item.difficulty), `${iCtx} invalid difficulty '${item.difficulty}'`);
        assert.ok(
          typeof item.summary === 'string' && item.summary.trim().length >= 15,
          `${iCtx} summary must be >= 15 chars`
        );
        assertNoSecretLeaks(item, src, iCtx);
      });
    });

    assertAcyclicDag(phase.modules, spec.arena);
    assert.equal(
      seenModuleTopics.size,
      topicIdsInJson.size,
      `Phase '${spec.arena}' module count (${seenModuleTopics.size}) != ${spec.topicsFile} (${topicIdsInJson.size})`
    );
    assert.equal(
      seenItemIds.size,
      sourceItems.length,
      `Phase '${spec.arena}' item count (${seenItemIds.size}) != ${spec.itemsFile} (${sourceItems.length})`
    );

    totalModules += phase.modules.length;
    totalItems += seenItemIds.size;
  }

  assert.equal(totalModules, 62, `Expected 62 total modules across 7 arenas, got ${totalModules}`);
  assert.equal(totalItems, 238, `Expected 238 total items across 7 arenas, got ${totalItems}`);
  console.log(
    `[PASS] Curriculum & Roadmap DAG verified: ${totalModules} modules, ${totalItems} items, ${videoChecks.length} YouTube entries`
  );

  return { roadmap, videoChecks, sourceItemById };
}

async function verifyLiveYouTubeOEmbed(videoChecks) {
  const uniqueUrls = [...new Set(videoChecks.map((entry) => entry.video.url))];
  const oembedByUrl = new Map();

  await runWithConcurrency(uniqueUrls, 5, async (url) => {
    const res = await fetchYouTubeOEmbed(url);
    oembedByUrl.set(url, res);
  });

  for (const { ctx, video } of videoChecks) {
    const res = oembedByUrl.get(video.url);
    assert.ok(res && res.status === 200, `${ctx} oEmbed did not return 200 for ${video.url}`);
    const data = res.data;
    assert.ok(data && typeof data === 'object', `${ctx} oEmbed did not return valid JSON`);
    assert.ok(
      typeof data.title === 'string' && data.title.trim().length > 0,
      `${ctx} oEmbed returned empty title for ${video.url}`
    );
    assert.ok(
      typeof data.author_name === 'string' && data.author_name.trim().length > 0,
      `${ctx} oEmbed returned empty author_name for ${video.url}`
    );
    const videoId = extractYouTubeVideoId(video.url);
    assert.ok(videoId, `${ctx} missing valid YouTube videoId for ${video.url}`);
    assert.ok(
      typeof data.html === 'string' &&
        data.html.includes('<iframe') &&
        data.html.includes(`/embed/${videoId}`),
      `${ctx} oEmbed HTML missing embeddable <iframe> for youtube-nocookie.com/embed/${videoId}`
    );
    assert.equal(
      normalizeText(video.title),
      normalizeText(data.title),
      `${ctx} title mismatch:\n  roadmap: ${video.title}\n  oEmbed : ${data.title}`
    );
    if (video.channel) {
      assert.equal(
        normalizeText(video.channel),
        normalizeText(data.author_name),
        `${ctx} channel mismatch:\n  roadmap: ${video.channel}\n  oEmbed : ${data.author_name}`
      );
    }
  }

  console.log(
    `[PASS] Live YouTube oEmbed verified for all ${videoChecks.length} video recommendations (${uniqueUrls.length} unique URLs, HTTP 200)`
  );
}

async function verifyRoadmapApiEndpoint(sourceItemById) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-roadmap-oembed-'));
  const logsDir = path.join(tmpDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  // Seed 2 real SQL solves + 1 test-harness entry (which must be excluded)
  const seededSql = [
    {
      timestamp: '2026-12-26 08:00:00',
      arena: 'sql',
      problemId: 'nulls-1',
      problemTitle: '1. Bono de Empleados (Employee Bonus)',
      status: 'ACCEPTED',
      executionTimeMs: 12,
      query: 'SELECT 1;',
      rowCount: 1,
    },
    {
      timestamp: '2026-12-26 08:05:00',
      arena: 'sql',
      problemId: 'nulls-2',
      problemTitle: '2. Reconciliación de Nulos con IFNULL',
      status: 'ACCEPTED',
      executionTimeMs: 14,
      query: 'SELECT 1;',
      rowCount: 1,
    },
    {
      timestamp: '2026-12-26 08:10:00',
      arena: 'sql',
      problemId: 'test-harness',
      problemTitle: 'QA Probe',
      status: 'ACCEPTED',
      executionTimeMs: 4,
      query: 'SELECT 1;',
      rowCount: 1,
    },
  ];
  fs.writeFileSync(
    path.join(logsDir, 'sql_submissions.jsonl'),
    seededSql.map((row) => JSON.stringify(row)).join('\n') + '\n',
    'utf8'
  );

  const prevWriteKey = process.env.ARENA_WRITE_KEY;
  delete process.env.ARENA_WRITE_KEY;

  const app = createApp({
    rateLimitMax: 100,
    rateLimitWindowMs: 10_000,
    telemetryBaseDir: tmpDir,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const res = await fetch(`${baseUrl}/api/roadmap`);
    assert.equal(res.status, 200, 'GET /api/roadmap must return HTTP 200');
    const body = await res.json();
    assert.ok(Array.isArray(body.phases) && body.phases.length === 7, 'GET /api/roadmap must return 7 phases');

    let apiModuleCount = 0;
    let apiItemCount = 0;

    for (const phase of body.phases) {
      assert.ok(Array.isArray(phase.modules), `API phase '${phase.arena}' missing modules[]`);
      for (const mod of phase.modules) {
        apiModuleCount++;
        assert.ok(typeof mod.totalCount === 'number' && mod.totalCount === mod.items.length, `Module ${mod.topicId} totalCount mismatch`);
        assert.ok(typeof mod.completedCount === 'number' && mod.completedCount >= 0 && mod.completedCount <= mod.totalCount, `Module ${mod.topicId} invalid completedCount`);
        assert.ok(Array.isArray(mod.youtubeVideos) && mod.youtubeVideos.length >= 1, `Module ${mod.topicId} missing youtubeVideos`);

        for (const item of mod.items) {
          apiItemCount++;
          const src = sourceItemById.get(`${phase.arena}:${item.id}`);
          assertNoSecretLeaks(item, src, `API ${phase.arena}.${mod.topicId}.${item.id}`);
        }
      }
    }

    assert.equal(apiModuleCount, 62, `GET /api/roadmap expected 62 modules, got ${apiModuleCount}`);
    assert.equal(apiItemCount, 238, `GET /api/roadmap expected 238 items, got ${apiItemCount}`);

    const sqlPhase = body.phases.find((p) => p.arena === 'sql');
    assert.equal(sqlPhase.completedCount, 2, 'SQL phase completedCount must be 2 (test-harness excluded)');
    const nullsMod = sqlPhase.modules.find((m) => m.topicId === 'nulls');
    assert.ok(nullsMod, 'SQL phase missing nulls module');
    assert.equal(nullsMod.completedCount, 2, 'SQL nulls module completedCount must be 2');
    assert.equal(nullsMod.totalCount, 3, 'SQL nulls module totalCount must be 3');

    // Enforce secret stripping (including hiddenDatasets) on /api/problems/:id across coding arenas
    const detailChecks = [
      ['sql', 'nulls-1'],
      ['sql', 'window-1'],
      ['sql', 'dedup-1'],
      ['pandas', 'pd-map-1'],
      ['backend', 'be-rest-1'],
      ['dsa', 'two-sum'],
    ];
    for (const [arena, pid] of detailChecks) {
      const pRes = await fetch(`${baseUrl}/api/problems/${pid}`);
      assert.equal(pRes.status, 200, `GET /api/problems/${pid} must return 200`);
      const detail = await pRes.json();
      const src = sourceItemById.get(`${arena}:${pid}`);
      assertNoSecretLeaks(detail, src, `GET /api/problems/${pid}`);
      assert.equal('hiddenDatasets' in detail, false, `GET /api/problems/${pid} leaked hiddenDatasets`);
    }

    console.log(
      '[PASS] GET /api/roadmap enriched modules[], totalCount, completedCount, and /api/problems/:id secret stripping (incl. hiddenDatasets) verified'
    );
  } finally {
    if (prevWriteKey === undefined) delete process.env.ARENA_WRITE_KEY;
    else process.env.ARENA_WRITE_KEY = prevWriteKey;

    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runTests() {
  const { videoChecks, sourceItemById } = validateCurriculumAndRoadmapStructure();
  await verifyLiveYouTubeOEmbed(videoChecks);
  await verifyRoadmapApiEndpoint(sourceItemById);
  console.log('\nALL PEDAGOGICAL ROADMAP & LIVE YOUTUBE OEMBED TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
