import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findProblemById,
  findTopicById,
  getArenasCatalog,
  getTracksCatalog,
  loadProblems,
  loadTopics,
  reloadCurriculum,
  stripProblemSecrets,
} from './curriculum/loader.js';
import { getNotebook, listNotebooks } from './curriculum/notebooks.js';
import { executePythonSandbox } from './runners/python_execution_handler.js';
import { executeQuery } from './runners/sql_runner.js';
import { generateSocraticGuidance } from './socratic/tutor_engine.js';
import {
  getTelemetrySummary,
  logSubmission,
  readAllSubmissions,
} from './telemetry/telemetry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIST_DIR = path.resolve(__dirname, '../frontend/dist');
const FRONTEND_INDEX_HTML = path.join(FRONTEND_DIST_DIR, 'index.html');

const ALLOWED_ORIGIN_PATTERNS = [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const MAX_CODE_CHARS = 10_000;

function createRateLimiter({ maxRequests = 30, windowMs = 10_000 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const now = Date.now();
    const windowStart = now - windowMs;
    const timestamps = (hits.get(ip) || []).filter((ts) => ts > windowStart);
    if (timestamps.length >= maxRequests) {
      return res.status(429).json({
        error: `Rate limit exceeded: max ${maxRequests} requests per ${windowMs / 1000}s.`,
      });
    }
    timestamps.push(now);
    hits.set(ip, timestamps);
    next();
  };
}

export function createApp({
  rateLimitMax = 30,
  rateLimitWindowMs = 10_000,
  telemetryBaseDir,
} = {}) {
  const app = express();
  const executionRateLimiter = createRateLimiter({
    maxRequests: rateLimitMax,
    windowMs: rateLimitWindowMs,
  });

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin))) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
    })
  );

  // Convert CORS rejection errors to HTTP 403
  app.use((err, req, res, next) => {
    if (err && err.message === 'Origin not allowed by CORS') {
      return res.status(403).json({ error: 'Forbidden: Origin not allowed by CORS' });
    }
    next(err);
  });

  app.use(express.json({ limit: '64kb' }));

  // Convert body-parser PayloadTooLargeError / invalid JSON to clean HTTP 413 / 400
  app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
      return res.status(413).json({ error: 'Payload Too Large: Request body exceeds 64KB limit.' });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON payload.' });
    }
    next(err);
  });

  // Health (unthrottled)
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'unified-arena',
      arenas: ['sql', 'dsa', 'pandas', 'backend'],
    });
  });

  // Catalog & Tracks
  app.get('/api/arenas', (req, res) => {
    res.json(getArenasCatalog());
  });

  app.get('/api/tracks', (req, res) => {
    const records = readAllSubmissions(telemetryBaseDir);
    const solvedSet = new Set(
      records.filter((r) => r.status === 'ACCEPTED').map((r) => r.problemId)
    );
    res.json(getTracksCatalog(solvedSet));
  });

  app.get('/api/topics', (req, res) => {
    const { arena, track } = req.query || {};
    res.json(loadTopics({ arena, track }));
  });

  app.get('/api/problems', (req, res) => {
    const { arena, topicId, track } = req.query || {};
    const summary = loadProblems({ arena, topicId, track }).map(
      ({ id, arena: pArena, topicId: pTopicId, title, difficulty, certTracks }) => ({
        id,
        arena: pArena,
        topicId: pTopicId,
        title,
        difficulty,
        certTracks,
      })
    );
    res.json(summary);
  });

  app.get('/api/problems/:id', (req, res) => {
    const problem = findProblemById(req.params.id);
    if (!problem) {
      return res.status(404).json({ error: 'Problem not found' });
    }
    res.json(stripProblemSecrets(problem));
  });

  app.post('/api/curriculum/reload', (req, res) => {
    const counts = reloadCurriculum();
    res.json({
      success: true,
      ...counts,
    });
  });

  // Blind 75 Notebooks
  app.get('/api/notebooks', (req, res) => {
    res.json(listNotebooks());
  });

  app.get('/api/notebooks/:slug', (req, res) => {
    const nb = getNotebook(req.params.slug);
    if (!nb) {
      return res.status(404).json({ error: 'Notebook not found' });
    }
    res.json(nb);
  });

  function validateExecutionInput(req, res) {
    const body = req.body || {};
    const { problemId } = body;
    const rawCode = typeof body.code === 'string' ? body.code : body.query;

    if (typeof problemId !== 'string' || !problemId.trim()) {
      res.status(400).json({ error: 'Bad Request: problemId must be a non-empty string.' });
      return null;
    }
    if (typeof rawCode !== 'string' || !rawCode.trim()) {
      res.status(400).json({ error: 'Bad Request: code or query must be a non-empty string.' });
      return null;
    }
    if (rawCode.length > MAX_CODE_CHARS) {
      res.status(413).json({
        error: `Code exceeds maximum allowable length of ${MAX_CODE_CHARS} characters.`,
      });
      return null;
    }

    const problem = findProblemById(problemId);
    if (!problem) {
      res.status(404).json({ error: `Problem '${problemId}' not found.` });
      return null;
    }
    return { problem, code: rawCode };
  }

  async function runProblemExecution(problem, code, isSubmit) {
    if (problem.arena === 'sql') {
      return executeQuery(problem, code, isSubmit);
    }

    const visible = problem.visibleTestCases || [];
    const hidden = problem.hiddenTestCases || [];
    const testCases = isSubmit ? [...visible, ...hidden] : visible;
    const hiddenTestCaseIds = isSubmit ? hidden.map((tc) => tc.id) : [];

    const defaultMode =
      problem.arena === 'pandas'
        ? 'pandas'
        : problem.arena === 'backend'
          ? 'rest_client'
          : 'function';

    return executePythonSandbox({
      problemId: problem.id,
      functionName: problem.functionName || 'app',
      executionMode: problem.executionMode || defaultMode,
      userCode: code,
      codec: problem.codec || 'primitive',
      isInPlace: Boolean(problem.isInPlace),
      inPlaceParam: problem.inPlaceParam || 'nums',
      unordered: Boolean(problem.unordered),
      forbidLoops: problem.forbidLoops !== undefined ? Boolean(problem.forbidLoops) : true,
      orderMatters: problem.orderMatters !== undefined ? Boolean(problem.orderMatters) : true,
      checkIndex: Boolean(problem.checkIndex),
      mockApiSpec: problem.mockApiSpec || null,
      timeLimitMs: problem.timeLimitMs || (problem.arena === 'dsa' ? 2000 : 3000),
      memoryLimitMb: problem.memoryLimitMb || (problem.arena === 'dsa' ? 128 : 256),
      testCases,
      isSubmit,
      hiddenTestCaseIds,
    });
  }

  app.post('/api/run', executionRateLimiter, async (req, res) => {
    const validated = validateExecutionInput(req, res);
    if (!validated) return;
    const { problem, code } = validated;

    try {
      const result = await runProblemExecution(problem, code, false);
      res.json(result);
    } catch (err) {
      console.error('Run error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/submit', executionRateLimiter, async (req, res) => {
    const validated = validateExecutionInput(req, res);
    if (!validated) return;
    const { problem, code } = validated;
    const topic = findTopicById(problem.topicId, problem.arena);

    try {
      const result = await runProblemExecution(problem, code, true);

      if (problem.arena === 'sql') {
        logSubmission(
          {
            arena: 'sql',
            problemId: problem.id,
            problemTitle: problem.title,
            difficulty: problem.difficulty,
            topicTitle: topic ? topic.title : '',
            status: result.status,
            executionTimeMs: result.executionTimeMs,
            query: code,
            rowCount: result.output ? result.output.length : 0,
            diff: result.diff,
            error: result.error,
          },
          telemetryBaseDir
        );
      } else {
        logSubmission(
          {
            arena: problem.arena,
            problemId: problem.id,
            topicId: problem.topicId,
            status: result.status,
            executionTimeMs: result.executionTimeMs,
            peakMemoryBytes: result.peakMemoryBytes,
            passedTests: result.passedTests,
            totalTests: result.totalTests,
            code,
            error: result.error,
          },
          telemetryBaseDir
        );
      }

      res.json(result);
    } catch (err) {
      console.error('Submit error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/telemetry', (req, res) => {
    const { arena, track } = req.query || {};
    const catalog = loadProblems();
    res.json(getTelemetrySummary(catalog, telemetryBaseDir, { arena, track }));
  });

  app.post('/api/socratic', executionRateLimiter, (req, res) => {
    const { problemId, message = '', tier = 1, session = {} } = req.body || {};
    if (typeof problemId !== 'string' || !problemId.trim()) {
      return res.status(400).json({ error: 'Bad Request: problemId must be a non-empty string.' });
    }
    const problem = findProblemById(problemId);
    if (!problem) {
      return res.status(404).json({ error: `Problem '${problemId}' not found.` });
    }
    const guidance = generateSocraticGuidance({
      problem,
      userMessage: message,
      tier,
      session,
      telemetryBaseDir,
    });
    res.json(guidance);
  });

  // Single-server static SPA serving when frontend/dist exists
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    if (fs.existsSync(FRONTEND_DIST_DIR)) {
      return express.static(FRONTEND_DIST_DIR)(req, res, next);
    }
    next();
  });

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    if (fs.existsSync(FRONTEND_INDEX_HTML)) {
      return res.sendFile(FRONTEND_INDEX_HTML);
    }
    return res
      .status(404)
      .send('Frontend build not found. Run `npm run build:frontend` to serve the SPA.');
  });

  return app;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  const PORT = Number(process.env.PORT) || 5000;
  const HOST = process.env.HOST || '127.0.0.1';
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`[Unified Arena] Listening on http://${HOST}:${PORT}`);
  });
}

export default createApp;
