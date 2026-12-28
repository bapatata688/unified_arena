import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureAppSchema, getDialect } from './db.js';
import {
  ARENA_DEFINITIONS,
  findProblemById,
  findQuizById,
  findTopicById,
  getArenasCatalog,
  getTracksCatalog,
  loadProblems,
  loadQuizzes,
  loadRoadmap,
  loadRoutine,
  loadTopics,
  reloadCurriculum,
  stripProblemSecrets,
  stripQuizSecrets,
} from './curriculum/loader.js';
import { getNotebook, listNotebooks } from './curriculum/notebooks.js';
import { executePythonSandbox } from './runners/python_execution_handler.js';
import { executeQuery } from './runners/sql_runner.js';
import { generateSocraticGuidance } from './socratic/tutor_engine.js';
import {
  buildBitacoraExport,
  fetchSolvedProblemIdsPg,
  getAllQuizAttempts,
  getDailySessions,
  getMilestoneStates,
  getModuleProgress,
  getProgressState,
  getQuizAttempts,
  recordQuizAttempt,
  saveModuleProgress,
  shouldUsePostgres,
  syncProgressState,
  upsertDailySession,
  upsertMilestoneState,
} from './telemetry/persistence.js';
import {
  httpCompressionMiddleware,
  sendWithETag,
} from './middleware/http_cache_compression.js';
import {
  getTelemetrySummary,
  logSubmission,
  readAllSubmissions,
} from './telemetry/telemetry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIST_DIR = path.resolve(__dirname, '../frontend/dist');
const FRONTEND_INDEX_HTML = path.join(FRONTEND_DIST_DIR, 'index.html');

const LOCAL_ORIGIN_PATTERNS = [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const MAX_CODE_CHARS = 10_000;
const VALID_MILESTONE_STATUSES = new Set(['pending', 'in_progress', 'completed']);

function buildCorsOriginMatchers() {
  const raw = process.env.CORS_ORIGIN || '';
  const entries = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return entries.map((entry) => {
    if (entry.includes('*')) {
      const escaped = entry
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\\\*/g, '[a-zA-Z0-9-]+(?:\\.[a-zA-Z0-9-]+)*');
      return new RegExp(`^${escaped}$`);
    }
    return entry;
  });
}

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (LOCAL_ORIGIN_PATTERNS.some((re) => re.test(origin))) return true;
  const configured = buildCorsOriginMatchers();
  return configured.some((matcher) =>
    matcher instanceof RegExp ? matcher.test(origin) : matcher === origin
  );
}

function isWriteAuthorized(req) {
  const writeKey = process.env.ARENA_WRITE_KEY;
  if (!writeKey) return true;
  return req.get('x-arena-key') === writeKey;
}

function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function createRateLimiter({ maxRequests = 30, windowMs = 10_000 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const now = Date.now();
    const windowStart = now - windowMs;

    if (hits.size > 500) {
      for (const [key, list] of hits.entries()) {
        const active = list.filter((ts) => ts > windowStart);
        if (active.length === 0) {
          hits.delete(key);
        } else if (active.length !== list.length) {
          hits.set(key, active);
        }
      }
    }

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
  app.set('trust proxy', 1);

  const executionRateLimiter = createRateLimiter({
    maxRequests: rateLimitMax,
    windowMs: rateLimitWindowMs,
  });

  app.use(
    cors({
      origin(origin, callback) {
        if (isOriginAllowed(origin)) {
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

  app.use(httpCompressionMiddleware());

  // Health (unthrottled)
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'unified-arena',
      arenas: ARENA_DEFINITIONS.map((a) => a.id),
      sqlDialect: getDialect(),
      writeProtected: Boolean(process.env.ARENA_WRITE_KEY),
    });
  });

  // Catalog & Tracks
  app.get('/api/arenas', (req, res) => {
    res.json(getArenasCatalog({ sqlDialect: getDialect() }));
  });

  app.get('/api/tracks', async (req, res) => {
    try {
      const catalog = loadProblems();
      const problemIndex = new Map(catalog.map((p) => [p.id, p]));
      const allQuizzes = loadQuizzes({ quizKind: 'arena' });
      const quizIndex = new Map(allQuizzes.map((q) => [q.id, q]));

      const [solvedRaw, quizAttempts] = await Promise.all([
        shouldUsePostgres(telemetryBaseDir)
          ? fetchSolvedProblemIdsPg()
          : readAllSubmissions(telemetryBaseDir),
        getQuizAttempts({ quizKind: 'arena' }, telemetryBaseDir),
      ]);

      const solvedSet =
        solvedRaw instanceof Set
          ? new Set(Array.from(solvedRaw).filter((id) => problemIndex.has(id)))
          : new Set(
              solvedRaw
                .filter((r) => r.status === 'ACCEPTED' && problemIndex.has(r.problemId))
                .map((r) => r.problemId)
            );

      const latestQuizMap = new Map();
      for (const att of quizAttempts) {
        if (quizIndex.has(att.questionId)) {
          latestQuizMap.set(att.questionId, att);
        }
      }
      const solvedQuizSet = new Set(
        Array.from(latestQuizMap.entries())
          .filter(([, att]) => att.isCorrect)
          .map(([qid]) => qid)
      );

      res.json(getTracksCatalog(solvedSet, solvedQuizSet));
    } catch (err) {
      console.error('Tracks error:', err);
      res.status(500).json({ error: err.message });
    }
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
    res.json(stripProblemSecrets(problem, getDialect()));
  });

  app.post('/api/curriculum/reload', (req, res) => {
    if (!isWriteAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized: Valid X-Arena-Key header required.' });
    }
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
      innerUnordered: Boolean(problem.innerUnordered),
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
    const authorized = isWriteAuthorized(req);

    try {
      const result = await runProblemExecution(problem, code, true);

      if (authorized) {
        if (problem.arena === 'sql') {
          await logSubmission(
            {
              arena: 'sql',
              problemId: problem.id,
              problemTitle: problem.title,
              topicId: problem.topicId,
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
          await logSubmission(
            {
              arena: problem.arena,
              problemId: problem.id,
              problemTitle: problem.title,
              topicId: problem.topicId,
              difficulty: problem.difficulty,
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
      }

      res.json({
        ...result,
        persisted: authorized,
        accessMode: authorized ? 'owner' : 'visitor',
      });
    } catch (err) {
      console.error('Submit error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/telemetry', async (req, res) => {
    try {
      const { arena, track } = req.query || {};
      const catalog = loadProblems();
      const summary = await getTelemetrySummary(catalog, telemetryBaseDir, { arena, track });
      return sendWithETag(req, res, summary, {
        cacheControl: 'private, no-cache, must-revalidate',
      });
    } catch (err) {
      console.error('Telemetry error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/socratic', executionRateLimiter, async (req, res) => {
    const { problemId, message = '', tier = 1, session = {} } = req.body || {};
    if (typeof problemId !== 'string' || !problemId.trim()) {
      return res.status(400).json({ error: 'Bad Request: problemId must be a non-empty string.' });
    }
    const problem = findProblemById(problemId);
    if (!problem) {
      return res.status(404).json({ error: `Problem '${problemId}' not found.` });
    }
    try {
      const guidance = await generateSocraticGuidance({
        problem,
        userMessage: message,
        tier,
        session,
        telemetryBaseDir,
      });
      res.json(guidance);
    } catch (err) {
      console.error('Socratic error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Quiz Endpoints (System Design, Data Eng, GCP DE + Video & Post-Exercise Mini-Quizzes)
  app.get('/api/quizzes', async (req, res) => {
    try {
      const { arena, topicId, difficulty, track, quizKind = 'arena', parentId } = req.query || {};
      const validKinds = new Set(['arena', 'video', 'post_exercise', 'all']);
      if (!validKinds.has(quizKind)) {
        return res.status(400).json({
          error: "Bad Request: quizKind must be one of 'arena', 'video', 'post_exercise', or 'all'.",
        });
      }
      const quizzes = loadQuizzes({ arena, topicId, difficulty, track, quizKind, parentId });
      const attempts = await getQuizAttempts({ arena, topicId, quizKind, parentId }, telemetryBaseDir);
      const latestByQuestion = new Map();
      for (const att of attempts) {
        latestByQuestion.set(att.questionId, att);
      }

      const enriched = quizzes.map((q) => {
        const safe = stripQuizSecrets(q);
        const att = latestByQuestion.get(q.id);
        return {
          ...safe,
          attempted: Boolean(att),
          lastCorrect: att ? Boolean(att.isCorrect) : null,
          lastSelectedOptionIds: att ? att.selectedOptionIds : [],
        };
      });

      res.json(enriched);
    } catch (err) {
      console.error('Get quizzes error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/quiz/submit', async (req, res) => {
    const body = req.body || {};
    const { questionId, selectedOptionIds, notes, quizKind: requestedQuizKind } = body;

    if (typeof questionId !== 'string' || !questionId.trim()) {
      return res.status(400).json({ error: 'Bad Request: questionId must be a non-empty string.' });
    }
    if (
      !Array.isArray(selectedOptionIds) ||
      selectedOptionIds.length === 0 ||
      selectedOptionIds.some((id) => typeof id !== 'string' || !id.trim())
    ) {
      return res.status(400).json({
        error: 'Bad Request: selectedOptionIds must be a non-empty array of option IDs.',
      });
    }

    const quiz = findQuizById(questionId.trim());
    if (!quiz) {
      return res.status(404).json({ error: `Quiz question '${questionId}' not found.` });
    }

    const resolvedKind = quiz.quizKind || 'arena';
    if (requestedQuizKind !== undefined && requestedQuizKind !== resolvedKind) {
      return res.status(400).json({
        error: `Bad Request: quizKind '${requestedQuizKind}' does not match question kind '${resolvedKind}'.`,
      });
    }
    const resolvedParentId = quiz.parentId || '';

    const normalizedSelected = Array.from(new Set(selectedOptionIds.map((id) => id.trim())));
    const correctSet = new Set((quiz.correctOptionIds || []).map(String));
    const selectedSet = new Set(normalizedSelected);
    const isCorrect =
      selectedSet.size === correctSet.size &&
      Array.from(selectedSet).every((id) => correctSet.has(id));

    const authorized = isWriteAuthorized(req);

    try {
      if (authorized) {
        await recordQuizAttempt(
          {
            questionId: quiz.id,
            arena: quiz.arena,
            topicId: quiz.topicId || '',
            quizKind: resolvedKind,
            parentId: resolvedParentId,
            selectedOptionIds: normalizedSelected,
            isCorrect,
            notes: typeof notes === 'string' ? notes : '',
          },
          telemetryBaseDir
        );
      }

      const scopeFilter =
        resolvedKind === 'video'
          ? { arena: quiz.arena, topicId: quiz.topicId, quizKind: 'video' }
          : resolvedKind === 'post_exercise'
            ? { arena: quiz.arena, parentId: resolvedParentId, quizKind: 'post_exercise' }
            : { arena: quiz.arena, quizKind: 'arena' };

      const scopedQuizzes = loadQuizzes(scopeFilter);
      const scopedQuizIds = new Set(scopedQuizzes.map((q) => q.id));
      const scopedAttempts = await getQuizAttempts(scopeFilter, telemetryBaseDir);
      const latestMap = new Map();
      for (const att of scopedAttempts) {
        if (scopedQuizIds.has(att.questionId)) {
          latestMap.set(att.questionId, att);
        }
      }
      if (!authorized) {
        latestMap.set(quiz.id, { questionId: quiz.id, isCorrect });
      }

      const total = scopedQuizzes.length;
      const answered = latestMap.size;
      const correct = Array.from(latestMap.values()).filter((a) => a.isCorrect).length;
      const accuracyPct = answered > 0 ? Number(((correct / answered) * 100).toFixed(1)) : 0;

      res.json({
        questionId: quiz.id,
        arena: quiz.arena,
        topicId: quiz.topicId || '',
        quizKind: resolvedKind,
        parentId: resolvedParentId,
        isCorrect,
        correctOptionIds: quiz.correctOptionIds,
        explanation: quiz.explanation || '',
        persisted: authorized,
        accessMode: authorized ? 'owner' : 'visitor',
        scoreSummary: {
          correct,
          total,
          answered,
          accuracyPct,
        },
      });
    } catch (err) {
      console.error('Submit quiz error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Ordered Module Flow Endpoints (Step 1 Reading -> Step 2 Video & Mini-Quiz -> Step 3 Post-Exercise)
  app.get('/api/modules/:arena/:topicId/flow', async (req, res) => {
    const { arena, topicId } = req.params;
    const topic = findTopicById(topicId, arena);
    if (!topic) {
      return res.status(404).json({ error: `Module '${arena}/${topicId}' not found.` });
    }

    try {
      const [progressMap, videoAttempts, postAttempts] = await Promise.all([
        getModuleProgress({ arena, topicId }, telemetryBaseDir),
        getQuizAttempts({ arena, topicId, quizKind: 'video' }, telemetryBaseDir),
        getQuizAttempts({ arena, topicId, quizKind: 'post_exercise' }, telemetryBaseDir),
      ]);

      const prog = progressMap[`${arena}:${topicId}`] || null;

      const latestVideo = new Map();
      for (const att of videoAttempts) {
        latestVideo.set(att.questionId, att);
      }
      const latestPost = new Map();
      for (const att of postAttempts) {
        latestPost.set(att.questionId, att);
      }

      const rawVideoQuizzes = loadQuizzes({ arena, topicId, quizKind: 'video' });
      const videoMiniQuizzes = rawVideoQuizzes.map((q) => {
        const safe = stripQuizSecrets(q);
        const att = latestVideo.get(q.id);
        return {
          ...safe,
          attempted: Boolean(att),
          lastCorrect: att ? Boolean(att.isCorrect) : null,
          lastSelectedOptionIds: att ? att.selectedOptionIds : [],
        };
      });
      const videoQuizPassedIds = rawVideoQuizzes
        .filter((q) => latestVideo.get(q.id)?.isCorrect)
        .map((q) => q.id);

      const rawPostQuizzes = loadQuizzes({ arena, topicId, quizKind: 'post_exercise' });
      const postExerciseQuizzes = {};
      const postQuizPassedIds = [];
      for (const q of rawPostQuizzes) {
        const safe = stripQuizSecrets(q);
        const att = latestPost.get(q.id);
        const key = q.parentId || q.id;
        postExerciseQuizzes[key] = {
          ...safe,
          attempted: Boolean(att),
          lastCorrect: att ? Boolean(att.isCorrect) : null,
          lastSelectedOptionIds: att ? att.selectedOptionIds : [],
        };
        if (att?.isCorrect) {
          postQuizPassedIds.push(q.id);
        }
      }

      res.json({
        arena,
        topicId,
        readingCompleted: Boolean(prog?.readingCompleted),
        readingCompletedAt: prog?.readingCompletedAt || null,
        videoCompleted: Boolean(prog?.videoCompleted),
        videoCompletedAt: prog?.videoCompletedAt || null,
        videoMiniQuizzes,
        postExerciseQuizzes,
        videoQuizPassedIds,
        postQuizPassedIds,
      });
    } catch (err) {
      console.error('Get module flow error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/modules/progress', async (req, res) => {
    if (!isWriteAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized: Valid X-Arena-Key header required.' });
    }

    const { arena, topicId, readingCompleted, videoCompleted } = req.body || {};
    if (typeof arena !== 'string' || !arena.trim() || typeof topicId !== 'string' || !topicId.trim()) {
      return res.status(400).json({
        error: 'Bad Request: arena and topicId must be non-empty strings.',
      });
    }
    const topic = findTopicById(topicId.trim(), arena.trim());
    if (!topic) {
      return res.status(404).json({ error: `Module '${arena}/${topicId}' not found.` });
    }

    if (readingCompleted !== undefined && typeof readingCompleted !== 'boolean') {
      return res.status(400).json({ error: 'Bad Request: readingCompleted must be a boolean.' });
    }
    if (videoCompleted !== undefined && typeof videoCompleted !== 'boolean') {
      return res.status(400).json({ error: 'Bad Request: videoCompleted must be a boolean.' });
    }
    if (readingCompleted === undefined && videoCompleted === undefined) {
      return res.status(400).json({
        error: 'Bad Request: Provide readingCompleted and/or videoCompleted boolean.',
      });
    }

    try {
      const progress = await saveModuleProgress(
        {
          arena: arena.trim(),
          topicId: topicId.trim(),
          readingCompleted,
          videoCompleted,
        },
        telemetryBaseDir
      );
      res.json({ ok: true, persisted: true, progress });
    } catch (err) {
      console.error('Save module progress error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Roadmap, Routine 2027, Daily Sessions, Progress Sync & Bitácora Export
  app.get('/api/roadmap', async (req, res) => {
    try {
      const roadmap = loadRoadmap();
      if (!roadmap) {
        return res.status(404).json({ error: 'Roadmap configuration not found.' });
      }
      const allProblems = loadProblems();
      const allQuizzes = loadQuizzes({ quizKind: 'arena' });
      const allVideoQuizzes = loadQuizzes({ quizKind: 'video' });
      const allPostQuizzes = loadQuizzes({ quizKind: 'post_exercise' });
      const problemMap = new Map(allProblems.map((p) => [p.id, p]));
      const quizMap = new Map(allQuizzes.map((q) => [q.id, q]));

      const milestoneStatesPromise = getMilestoneStates(telemetryBaseDir);
      const allQuizAttemptsPromise = getAllQuizAttempts(telemetryBaseDir);
      const moduleProgressPromise = getModuleProgress({}, telemetryBaseDir);
      const telemetryPromise = getTelemetrySummary(allProblems, telemetryBaseDir, {
        prefetchedQuizAttempts: allQuizAttemptsPromise,
        prefetchedModuleProgress: moduleProgressPromise,
      });

      const [milestoneStates, allQuizAttempts, moduleProgressMap, telemetry] = await Promise.all([
        milestoneStatesPromise,
        allQuizAttemptsPromise,
        moduleProgressPromise,
        telemetryPromise,
      ]);

      const quizAttempts = [];
      const videoAttempts = [];
      const postAttempts = [];
      for (const att of allQuizAttempts) {
        const kind = att.quizKind || 'arena';
        if (kind === 'video') {
          videoAttempts.push(att);
        } else if (kind === 'post_exercise') {
          postAttempts.push(att);
        } else {
          quizAttempts.push(att);
        }
      }

      const solvedProblemIds = new Set(
        (telemetry.solvedProblems || []).filter((id) => problemMap.has(id))
      );
      const latestQuizById = new Map();
      for (const att of quizAttempts) {
        if (quizMap.has(att.questionId)) {
          latestQuizById.set(att.questionId, att);
        }
      }
      const solvedQuizIds = new Set(
        Array.from(latestQuizById.entries())
          .filter(([, att]) => att.isCorrect)
          .map(([qid]) => qid)
      );

      const latestVideoByQ = new Map();
      for (const att of videoAttempts) {
        latestVideoByQ.set(att.questionId, att);
      }
      const latestPostByQ = new Map();
      for (const att of postAttempts) {
        latestPostByQ.set(att.questionId, att);
      }

      const phases = Array.isArray(roadmap.phases)
        ? roadmap.phases.map((phase) => {
            const stat = telemetry.byArena?.[phase.arena];
            const isQuizArena =
              phase.arena === 'system-design' ||
              phase.arena === 'data-eng' ||
              phase.arena === 'gcp-de';
            const completedCount = stat
              ? stat.kind === 'quiz'
                ? stat.correctCount ?? 0
                : stat.solvedCount ?? 0
              : 0;

            const milestones = Array.isArray(phase.milestones)
              ? phase.milestones.map((m) => {
                  const persisted = milestoneStates[m.id];
                  return {
                    ...m,
                    status: persisted?.status
                      ? String(persisted.status).toLowerCase()
                      : m.status || 'pending',
                    evidenceNote:
                      persisted?.evidenceNote !== undefined
                        ? persisted.evidenceNote
                        : m.evidenceNote || '',
                    completedAt: persisted?.completedAt || null,
                  };
                })
              : [];

            const modules = Array.isArray(phase.modules)
              ? phase.modules.map((mod) => {
                  const rawItems = Array.isArray(mod.items) ? mod.items : [];
                  const safeItems = rawItems.map((item) => {
                    const catalogItem =
                      item.kind === 'quiz' || isQuizArena
                        ? quizMap.get(item.id)
                        : problemMap.get(item.id);
                    const certTracks = Array.isArray(item.certTracks)
                      ? item.certTracks
                      : Array.isArray(catalogItem?.certTracks)
                        ? catalogItem.certTracks
                        : [];
                    return {
                      order: item.order,
                      id: item.id,
                      kind: item.kind || (isQuizArena ? 'quiz' : 'problem'),
                      title: item.title,
                      difficulty: item.difficulty || catalogItem?.difficulty || 'Medium',
                      summary: item.summary || '',
                      certTracks,
                    };
                  });
                  const modCompletedCount = safeItems.filter((item) =>
                    item.kind === 'quiz'
                      ? solvedQuizIds.has(item.id)
                      : solvedProblemIds.has(item.id)
                  ).length;

                  const modProg = moduleProgressMap[`${phase.arena}:${mod.topicId}`];
                  const readingCompleted = Boolean(modProg?.readingCompleted);
                  const videoCompleted = Boolean(modProg?.videoCompleted);
                  const modItemIds = new Set(safeItems.map((it) => it.id));
                  const modVideoQuizzes = allVideoQuizzes.filter(
                    (q) => (!q.arena || q.arena === phase.arena) && q.topicId === mod.topicId
                  );
                  const videoQuizTotalCount = modVideoQuizzes.length;
                  const videoQuizPassedCount = modVideoQuizzes.filter(
                    (q) => latestVideoByQ.get(q.id)?.isCorrect
                  ).length;

                  const modPostQuizzes = allPostQuizzes.filter(
                    (q) =>
                      (!q.arena || q.arena === phase.arena) &&
                      (q.topicId === mod.topicId || modItemIds.has(q.parentId))
                  );
                  const postQuizTotalCount = modPostQuizzes.length;
                  const postQuizPassedCount = modPostQuizzes.filter(
                    (q) => latestPostByQ.get(q.id)?.isCorrect
                  ).length;

                  const masteryStepsTotal =
                    2 + videoQuizTotalCount + safeItems.length + postQuizTotalCount;
                  const masteryStepsDone =
                    (readingCompleted ? 1 : 0) +
                    (videoCompleted ? 1 : 0) +
                    videoQuizPassedCount +
                    modCompletedCount +
                    postQuizPassedCount;
                  const masteryPct =
                    masteryStepsTotal > 0
                      ? Number(((masteryStepsDone / masteryStepsTotal) * 100).toFixed(1))
                      : 0;

                  return {
                    ...mod,
                    totalCount: safeItems.length,
                    completedCount: modCompletedCount,
                    readingCompleted,
                    readingCompletedAt: modProg?.readingCompletedAt || null,
                    videoCompleted,
                    videoCompletedAt: modProg?.videoCompletedAt || null,
                    videoQuizPassedCount,
                    videoQuizTotalCount,
                    postQuizPassedCount,
                    postQuizTotalCount,
                    masteryStepsDone,
                    masteryStepsTotal,
                    masteryPct,
                    items: safeItems,
                  };
                })
              : [];

            return {
              ...phase,
              completedCount,
              milestones,
              modules,
            };
          })
        : [];

      const crossArenaMilestones = Array.isArray(roadmap.crossArenaMilestones)
        ? roadmap.crossArenaMilestones.map((cm) => {
            const reqs = Array.isArray(cm.requirements)
              ? cm.requirements.map((r) => {
                  const threshold = Number(r.threshold || 0);
                  let current = 0;
                  if (Array.isArray(r.topicIds) && r.topicIds.length > 0) {
                    const topicSet = new Set(r.topicIds);
                    const matchingProblems = allProblems.filter(
                      (p) => p.arena === r.arena && topicSet.has(p.topicId)
                    );
                    const matchingQuizzes = allQuizzes.filter(
                      (q) => q.arena === r.arena && topicSet.has(q.topicId)
                    );
                    current =
                      matchingProblems.filter((p) => solvedProblemIds.has(p.id)).length +
                      matchingQuizzes.filter((q) => solvedQuizIds.has(q.id)).length;
                  } else {
                    const stat = telemetry.byArena?.[r.arena];
                    current = stat
                      ? stat.kind === 'quiz'
                        ? stat.correctCount ?? 0
                        : stat.solvedCount ?? 0
                      : 0;
                  }
                  const met = current >= threshold;
                  const progressPct =
                    threshold > 0 ? Math.min(100, Number(((current / threshold) * 100).toFixed(1))) : 100;
                  return {
                    ...r,
                    current,
                    met,
                    progressPct,
                  };
                })
              : [];

            const allMet = reqs.length > 0 && reqs.every((r) => r.met);
            const totalRequired = reqs.reduce((acc, r) => acc + Number(r.threshold || 0), 0);
            const totalCurrent = reqs.reduce(
              (acc, r) => acc + Math.min(r.current, Number(r.threshold || 0)),
              0
            );
            const overallPct =
              totalRequired > 0 ? Number(((totalCurrent / totalRequired) * 100).toFixed(1)) : 0;
            const persisted = milestoneStates[cm.id];
            const computedStatus = allMet ? 'completed' : totalCurrent > 0 ? 'in_progress' : 'pending';

            return {
              ...cm,
              requirements: reqs,
              allMet,
              overallPct,
              status: persisted?.status
                ? String(persisted.status).toLowerCase()
                : computedStatus,
              evidenceNote:
                persisted?.evidenceNote !== undefined
                  ? persisted.evidenceNote
                  : cm.evidenceNote || '',
              completedAt: persisted?.completedAt || null,
            };
          })
        : undefined;

      return sendWithETag(
        req,
        res,
        {
          ...roadmap,
          phases,
          ...(crossArenaMilestones !== undefined ? { crossArenaMilestones } : {}),
          milestonesState: milestoneStates,
        },
        {
          cacheControl: 'private, no-cache, must-revalidate',
        }
      );
    } catch (err) {
      console.error('Roadmap error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/roadmap/milestone', async (req, res) => {
    if (!isWriteAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized: Valid X-Arena-Key header required.' });
    }
    const { milestoneId, status, evidenceNote } = req.body || {};
    if (typeof milestoneId !== 'string' || !milestoneId.trim()) {
      return res.status(400).json({ error: 'Bad Request: milestoneId must be a non-empty string.' });
    }
    const normStatus = String(status || '').trim().toLowerCase();
    if (!VALID_MILESTONE_STATUSES.has(normStatus)) {
      return res.status(400).json({
        error: "Bad Request: status must be one of 'pending', 'in_progress', or 'completed'.",
      });
    }

    try {
      const record = await upsertMilestoneState(
        {
          milestoneId: milestoneId.trim(),
          status: normStatus,
          evidenceNote: typeof evidenceNote === 'string' ? evidenceNote : '',
        },
        telemetryBaseDir
      );
      res.json({
        ok: true,
        persisted: true,
        milestone: {
          ...record,
          status: String(record.status).toLowerCase(),
        },
      });
    } catch (err) {
      console.error('Milestone update error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/routine', (req, res) => {
    const routine = loadRoutine();
    if (!routine) {
      return res.status(404).json({ error: 'Routine configuration not found.' });
    }
    return sendWithETag(req, res, routine, {
      cacheControl: 'public, max-age=300, stale-while-revalidate=600',
    });
  });

  app.get('/api/sessions', async (req, res) => {
    try {
      const { from, to, limit } = req.query || {};
      const sessions = await getDailySessions({ from, to, limit }, telemetryBaseDir);
      res.json({ sessions });
    } catch (err) {
      console.error('Get sessions error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/sessions', async (req, res) => {
    if (!isWriteAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized: Valid X-Arena-Key header required.' });
    }
    const { sessionDate, completedBlocks, sessionNotes, studyMinutes, exercisesCompleted, energyRating } =
      req.body || {};
    const trimmedDate = typeof sessionDate === 'string' ? sessionDate.trim() : '';
    if (!isValidCalendarDate(trimmedDate)) {
      return res.status(400).json({
        error: 'Bad Request: sessionDate must be a valid YYYY-MM-DD calendar date.',
      });
    }

    let parsedStudyMinutes = 0;
    if (studyMinutes !== undefined && studyMinutes !== null && studyMinutes !== '') {
      if (typeof studyMinutes === 'boolean' || String(studyMinutes).trim() === '') {
        return res.status(400).json({
          error: 'Bad Request: studyMinutes must be an integer between 0 and 1440.',
        });
      }
      const sm = Number(studyMinutes);
      if (!Number.isInteger(sm) || sm < 0 || sm > 1440) {
        return res.status(400).json({
          error: 'Bad Request: studyMinutes must be an integer between 0 and 1440.',
        });
      }
      parsedStudyMinutes = sm;
    }

    let parsedEnergyRating = null;
    if (energyRating !== undefined && energyRating !== null && energyRating !== '') {
      if (typeof energyRating === 'boolean' || String(energyRating).trim() === '') {
        return res.status(400).json({
          error: 'Bad Request: energyRating must be an integer between 1 and 5.',
        });
      }
      const er = Number(energyRating);
      if (!Number.isInteger(er) || er < 1 || er > 5) {
        return res.status(400).json({
          error: 'Bad Request: energyRating must be an integer between 1 and 5.',
        });
      }
      parsedEnergyRating = er;
    }

    let parsedExercisesCompleted = 0;
    if (exercisesCompleted !== undefined && exercisesCompleted !== null && exercisesCompleted !== '') {
      if (typeof exercisesCompleted === 'boolean' || String(exercisesCompleted).trim() === '') {
        return res.status(400).json({
          error: 'Bad Request: exercisesCompleted must be an integer between 0 and 500.',
        });
      }
      const ec = Number(exercisesCompleted);
      if (!Number.isInteger(ec) || ec < 0 || ec > 500) {
        return res.status(400).json({
          error: 'Bad Request: exercisesCompleted must be an integer between 0 and 500.',
        });
      }
      parsedExercisesCompleted = ec;
    }

    try {
      const session = await upsertDailySession(
        {
          sessionDate: trimmedDate,
          completedBlocks: Array.isArray(completedBlocks) ? completedBlocks : [],
          sessionNotes: typeof sessionNotes === 'string' ? sessionNotes : '',
          studyMinutes: parsedStudyMinutes,
          exercisesCompleted: parsedExercisesCompleted,
          energyRating: parsedEnergyRating,
        },
        telemetryBaseDir
      );
      res.json({ ok: true, persisted: true, session });
    } catch (err) {
      console.error('Upsert session error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/progress/state', async (req, res) => {
    try {
      const state = await getProgressState(telemetryBaseDir);
      const normalizedMilestones = {};
      for (const [id, m] of Object.entries(state.milestones || {})) {
        normalizedMilestones[id] = {
          ...m,
          status: m?.status ? String(m.status).toLowerCase() : 'pending',
        };
      }
      res.json({
        ...state,
        milestones: normalizedMilestones,
        writeProtected: Boolean(process.env.ARENA_WRITE_KEY),
        accessMode: isWriteAuthorized(req) ? 'owner' : 'visitor',
      });
    } catch (err) {
      console.error('Get progress state error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/progress/sync', async (req, res) => {
    if (!isWriteAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized: Valid X-Arena-Key header required.' });
    }
    const body = req.body;
    const items = Array.isArray(body)
      ? body
      : Array.isArray(body?.problems)
        ? body.problems
        : typeof body?.problemId === 'string'
          ? [body]
          : null;

    if (!items || items.length === 0) {
      return res.status(400).json({
        error: 'Bad Request: Provide problemId or non-empty problems array to sync.',
      });
    }

    for (const item of items) {
      if (!item || typeof item.problemId !== 'string' || !item.problemId.trim()) {
        return res.status(400).json({
          error: 'Bad Request: Each synced problem entry must include a non-empty problemId string.',
        });
      }
      if (item.attempts !== undefined) {
        if (
          item.attempts === null ||
          typeof item.attempts === 'boolean' ||
          typeof item.attempts === 'object' ||
          String(item.attempts).trim() === ''
        ) {
          return res.status(400).json({
            error: 'Bad Request: attempts must be a non-negative integer.',
          });
        }
        const att = Number(item.attempts);
        if (!Number.isInteger(att) || att < 0) {
          return res.status(400).json({
            error: 'Bad Request: attempts must be a non-negative integer.',
          });
        }
      }
      if (item.bestTimeMs !== undefined && item.bestTimeMs !== null) {
        if (
          typeof item.bestTimeMs === 'boolean' ||
          typeof item.bestTimeMs === 'object' ||
          String(item.bestTimeMs).trim() === ''
        ) {
          return res.status(400).json({
            error: 'Bad Request: bestTimeMs must be a non-negative finite number.',
          });
        }
        const btm = Number(item.bestTimeMs);
        if (!Number.isFinite(btm) || btm < 0) {
          return res.status(400).json({
            error: 'Bad Request: bestTimeMs must be a non-negative finite number.',
          });
        }
      }
    }

    try {
      const syncRes = await syncProgressState(body, telemetryBaseDir);
      res.json({
        ok: true,
        persisted: true,
        ...syncRes,
      });
    } catch (err) {
      console.error('Sync progress error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/export/bitacora', async (req, res) => {
    try {
      const format = req.query?.format === 'json' ? 'json' : 'md';
      const out = await buildBitacoraExport({ format, baseDir: telemetryBaseDir });
      if (format === 'json') {
        return res.json(out.data);
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      return res.send(out.markdown);
    } catch (err) {
      console.error('Export bitacora error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/analytics/charts/:chartType', async (req, res) => {
    const chartType = String(req.params.chartType || '').trim();
    const rawFormat = req.query?.format ? String(req.query.format).trim().toLowerCase() : 'svg';
    if (rawFormat !== 'svg' && rawFormat !== 'png') {
      return res.status(400).json({
        error: "Bad Request: format must be 'svg' or 'png'.",
        code: 'INVALID_CHART_FORMAT',
      });
    }

    let renderProgressChart;
    try {
      ({ renderProgressChart } = await import('./analytics/chart_service.js'));
    } catch (importErr) {
      return res.status(503).json({
        error: 'matplotlib unavailable',
        code: 'CHART_SERVICE_UNAVAILABLE',
        detail: importErr.message,
      });
    }

    try {
      const allProblems = loadProblems();
      const [sessions, telemetry, milestoneStates] = await Promise.all([
        getDailySessions({ limit: 90 }, telemetryBaseDir),
        getTelemetrySummary(allProblems, telemetryBaseDir),
        getMilestoneStates(telemetryBaseDir),
      ]);

      const roadmap = loadRoadmap();
      const milestones = [];
      if (roadmap && Array.isArray(roadmap.phases)) {
        for (const phase of roadmap.phases) {
          for (const m of phase.milestones || []) {
            const persisted = milestoneStates[m.id];
            milestones.push({
              id: m.id,
              title: m.title,
              arena: m.arena || phase.arena,
              threshold: m.threshold ?? 0,
              status: persisted?.status
                ? String(persisted.status).toLowerCase()
                : m.status || 'pending',
              completedAt: persisted?.completedAt || null,
            });
          }
        }
      }
      if (roadmap && Array.isArray(roadmap.crossArenaMilestones)) {
        for (const cm of roadmap.crossArenaMilestones) {
          const persisted = milestoneStates[cm.id];
          milestones.push({
            id: cm.id,
            title: cm.title,
            arena: cm.afterPhaseId || 'cross-arena',
            threshold: Array.isArray(cm.requirements)
              ? cm.requirements.reduce((acc, r) => acc + Number(r.threshold || 0), 0)
              : 0,
            status: persisted?.status
              ? String(persisted.status).toLowerCase()
              : cm.status || 'pending',
            completedAt: persisted?.completedAt || null,
          });
        }
      }

      const rendered = await renderProgressChart({
        chartType,
        format: rawFormat,
        sessions,
        byArena: telemetry.byArena || {},
        milestones,
      });

      return sendWithETag(req, res, rendered.bodyBuffer, {
        cacheControl: 'private, no-cache, must-revalidate',
        contentType: rendered.contentType,
      });
    } catch (err) {
      const statusCode = Number(err?.status) || 500;
      if (statusCode >= 500) {
        console.error('Chart render error:', err);
      }
      return res.status(statusCode).json({
        error: err?.message || 'Chart generation failed',
        code: err?.code || 'CHART_RENDER_ERROR',
      });
    }
  });

  // Single-server static SPA serving when frontend/dist exists
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    if (fs.existsSync(FRONTEND_DIST_DIR)) {
      return express.static(FRONTEND_DIST_DIR)(req, res, next);
    }
    next();
  });

  app.get('*', (req, res) => {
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
  if (getDialect() === 'postgres') {
    await ensureAppSchema().catch((err) => {
      console.error('[Startup Schema Warning]', err.message);
    });
  }
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`[Unified Arena] Listening on http://${HOST}:${PORT}`);
  });
}

export default createApp;
