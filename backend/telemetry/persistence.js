import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureAppSchema, getDialect, query } from '../db.js';
import { ARENA_DEFINITIONS, loadProblems, loadQuizzes, loadRoadmap } from '../curriculum/loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

export function resolveTelemetryBaseDir(baseDir) {
  return (
    baseDir ||
    process.env.UNIFIED_TELEMETRY_DIR ||
    process.env.SQL_TELEMETRY_DIR ||
    REPO_ROOT
  );
}

export function shouldUsePostgres(baseDir) {
  if (getDialect() !== 'postgres') return false;
  if (baseDir) return false;
  if (process.env.UNIFIED_TELEMETRY_DIR || process.env.SQL_TELEMETRY_DIR) return false;
  return true;
}

function getLocalStatePath(baseDir) {
  return path.join(resolveTelemetryBaseDir(baseDir), 'logs', 'arena_state.json');
}

function createEmptyLocalState() {
  return {
    problems: {},
    quizAttempts: [],
    dailySessions: {},
    milestones: {},
    moduleProgress: {},
  };
}

function readLocalState(baseDir) {
  const statePath = getLocalStatePath(baseDir);
  if (!fs.existsSync(statePath)) return createEmptyLocalState();
  try {
    const raw = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return {
      problems: raw?.problems && typeof raw.problems === 'object' ? raw.problems : {},
      quizAttempts: Array.isArray(raw?.quizAttempts) ? raw.quizAttempts : [],
      dailySessions:
        raw?.dailySessions && typeof raw.dailySessions === 'object' ? raw.dailySessions : {},
      milestones: raw?.milestones && typeof raw.milestones === 'object' ? raw.milestones : {},
      moduleProgress:
        raw?.moduleProgress && typeof raw.moduleProgress === 'object' ? raw.moduleProgress : {},
    };
  } catch {
    return createEmptyLocalState();
  }
}

function writeLocalState(state, baseDir) {
  const statePath = getLocalStatePath(baseDir);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

export function computeSubmissionSourceHash(entry) {
  const payload = JSON.stringify({
    timestamp: entry.timestamp || '',
    arena: entry.arena || 'sql',
    problemId: entry.problemId || '',
    status: entry.status || '',
    code: entry.query || entry.code || entry.code_or_query || '',
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function normalizePgSubmissionRow(row) {
  const created =
    typeof row.created_at === 'string'
      ? row.created_at
      : row.created_at instanceof Date
        ? row.created_at.toISOString().replace('T', ' ').slice(0, 19)
        : String(row.created_at || '');
  const base = {
    timestamp: created,
    arena: row.arena,
    problemId: row.problem_id,
    problemTitle: row.problem_title || '',
    topicId: row.topic_id || '',
    difficulty: row.difficulty || '',
    status: row.status,
    executionTimeMs: Number(row.execution_time_ms ?? 0),
    error: row.error_text || null,
  };
  if (row.arena === 'sql') {
    base.query = row.code_or_query || '';
    base.diff = row.diff_json || null;
    base.rowCount = Number(row.row_count ?? 0);
  } else {
    base.code = row.code_or_query || '';
    base.peakMemoryBytes = Number(row.peak_memory_bytes ?? 0);
    base.passedTests = Number(row.passed_tests ?? 0);
    base.totalTests = Number(row.total_tests ?? 0);
  }
  return base;
}

export async function recordSubmission(entry, baseDir) {
  const arena = entry.arena || (typeof entry.query === 'string' ? 'sql' : 'dsa');
  const codeOrQuery = String(entry.query ?? entry.code ?? '');
  const isAccepted = entry.status === 'ACCEPTED';
  const execMs = Number(entry.executionTimeMs ?? 0);
  const timestamp = entry.timestamp || new Date().toISOString().replace('T', ' ').slice(0, 19);

  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const sourceHash = entry.sourceHash || computeSubmissionSourceHash({ ...entry, arena, timestamp });

    await query(
      `INSERT INTO public.arena_submissions (
        arena, problem_id, problem_title, topic_id, difficulty,
        status, execution_time_ms, peak_memory_bytes, passed_tests, total_tests,
        code_or_query, error_text, diff_json, row_count, source_hash, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16::timestamptz)
      ON CONFLICT (source_hash) WHERE source_hash IS NOT NULL DO NOTHING`,
      [
        arena,
        entry.problemId,
        entry.problemTitle || '',
        entry.topicId || '',
        entry.difficulty || '',
        entry.status,
        execMs,
        Number(entry.peakMemoryBytes ?? 0),
        Number(entry.passedTests ?? 0),
        Number(entry.totalTests ?? 0),
        codeOrQuery,
        entry.error || null,
        entry.diff ? JSON.stringify(entry.diff) : null,
        Number(entry.rowCount ?? 0),
        sourceHash,
        timestamp,
      ]
    );

    await query(
      `INSERT INTO public.arena_problem_progress (
        problem_id, arena, topic_id, status, attempts, best_time_ms,
        last_code, solved_at, updated_at
      ) VALUES ($1,$2,$3,$4,1,$5,$6,$7::timestamptz,NOW())
      ON CONFLICT (problem_id) DO UPDATE SET
        arena = EXCLUDED.arena,
        topic_id = CASE WHEN EXCLUDED.topic_id <> '' THEN EXCLUDED.topic_id ELSE public.arena_problem_progress.topic_id END,
        status = CASE
          WHEN public.arena_problem_progress.status = 'ACCEPTED' THEN 'ACCEPTED'
          ELSE EXCLUDED.status
        END,
        attempts = public.arena_problem_progress.attempts + 1,
        best_time_ms = CASE
          WHEN EXCLUDED.status = 'ACCEPTED' AND public.arena_problem_progress.best_time_ms IS NOT NULL
            THEN LEAST(public.arena_problem_progress.best_time_ms, EXCLUDED.best_time_ms)
          WHEN EXCLUDED.status = 'ACCEPTED'
            THEN EXCLUDED.best_time_ms
          ELSE public.arena_problem_progress.best_time_ms
        END,
        last_code = EXCLUDED.last_code,
        solved_at = COALESCE(public.arena_problem_progress.solved_at, EXCLUDED.solved_at),
        updated_at = NOW()`,
      [
        entry.problemId,
        arena,
        entry.topicId || '',
        entry.status,
        isAccepted ? execMs : null,
        codeOrQuery,
        isAccepted ? timestamp : null,
      ]
    );
    return entry;
  }

  // Local mode: update arena_state.json problem progress mirror
  const state = readLocalState(baseDir);
  const existing = state.problems[entry.problemId] || {
    problemId: entry.problemId,
    arena,
    topicId: entry.topicId || '',
    status: 'UNSOLVED',
    attempts: 0,
    bestTimeMs: null,
    lastCode: '',
    patternNote: '',
    insightNote: '',
    solvedAt: null,
    updatedAt: timestamp,
  };
  existing.arena = arena;
  if (entry.topicId) existing.topicId = entry.topicId;
  if (existing.status !== 'ACCEPTED') existing.status = entry.status;
  existing.attempts = Number(existing.attempts || 0) + 1;
  if (isAccepted) {
    existing.bestTimeMs =
      existing.bestTimeMs !== null && existing.bestTimeMs !== undefined
        ? Math.min(existing.bestTimeMs, execMs)
        : execMs;
    if (!existing.solvedAt) existing.solvedAt = timestamp;
  }
  existing.lastCode = codeOrQuery;
  existing.updatedAt = new Date().toISOString();
  state.problems[entry.problemId] = existing;
  writeLocalState(state, baseDir);
  return entry;
}

function normalizePgRecentSubmissionRow(row) {
  const created =
    typeof row.created_at === 'string'
      ? row.created_at
      : row.created_at instanceof Date
        ? row.created_at.toISOString().replace('T', ' ').slice(0, 19)
        : String(row.created_at || '');
  const base = {
    timestamp: created,
    arena: row.arena,
    problemId: row.problem_id,
    problemTitle: row.problem_title || '',
    topicId: row.topic_id || '',
    difficulty: row.difficulty || '',
    status: row.status,
    executionTimeMs: Number(row.execution_time_ms ?? 0),
    error: row.error_text || null,
  };
  if (row.arena === 'sql') {
    base.rowCount = Number(row.row_count ?? 0);
  } else {
    base.peakMemoryBytes = Number(row.peak_memory_bytes ?? 0);
    base.passedTests = Number(row.passed_tests ?? 0);
    base.totalTests = Number(row.total_tests ?? 0);
  }
  return base;
}

export async function fetchSubmissionsPg(arena) {
  await ensureAppSchema();
  const res = arena
    ? await query(
        `SELECT * FROM public.arena_submissions WHERE arena = $1 ORDER BY created_at ASC, id ASC`,
        [arena]
      )
    : await query(`SELECT * FROM public.arena_submissions ORDER BY created_at ASC, id ASC`);
  return res.rows.map(normalizePgSubmissionRow);
}

export async function fetchSubmissionSummaryPg({ arena, allowedProblemIds } = {}) {
  await ensureAppSchema();

  const clauses = [];
  const params = [];
  if (arena) {
    params.push(arena);
    clauses.push(`arena = $${params.length}`);
  }
  let impossibleFilter = false;
  if (Array.isArray(allowedProblemIds)) {
    if (allowedProblemIds.length === 0) {
      impossibleFilter = true;
    } else {
      params.push(allowedProblemIds);
      clauses.push(`problem_id = ANY($${params.length}::text[])`);
    }
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

  const countsPromise = query(
    `SELECT arena, problem_id, status, COUNT(*)::int AS cnt
     FROM public.arena_submissions
     GROUP BY arena, problem_id, status`
  );

  const recentPromise = impossibleFilter
    ? Promise.resolve({ rows: [] })
    : query(
        `SELECT arena, problem_id, problem_title, topic_id, difficulty, status,
                execution_time_ms, peak_memory_bytes, passed_tests, total_tests,
                error_text, row_count, created_at
         FROM public.arena_submissions
         ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT 20`,
        params
      );

  const [countsRes, recentRes] = await Promise.all([countsPromise, recentPromise]);

  return {
    countsByProblemStatus: countsRes.rows.map((r) => ({
      arena: r.arena,
      problemId: r.problem_id,
      status: r.status,
      count: Number(r.cnt ?? 0),
    })),
    recentSubmissions: recentRes.rows.map(normalizePgRecentSubmissionRow),
  };
}

export async function fetchSolvedProblemIdsPg() {
  await ensureAppSchema();
  const res = await query(
    `SELECT DISTINCT problem_id FROM public.arena_submissions WHERE status = 'ACCEPTED'`
  );
  return new Set(res.rows.map((r) => r.problem_id));
}

export async function recordQuizAttempt(
  {
    questionId,
    arena,
    topicId = '',
    quizKind = 'arena',
    parentId = '',
    selectedOptionIds = [],
    isCorrect = false,
    notes = '',
  },
  baseDir
) {
  const normalizedSelected = Array.isArray(selectedOptionIds)
    ? selectedOptionIds.map(String)
    : [];
  const normKind = ['arena', 'video', 'post_exercise'].includes(quizKind) ? quizKind : 'arena';
  const normParentId = String(parentId || '');
  const createdAt = new Date().toISOString();

  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const res = await query(
      `INSERT INTO public.arena_quiz_attempts (
        question_id, arena, topic_id, quiz_kind, parent_id, selected_option_ids, is_correct, notes
      ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
      RETURNING id, question_id, arena, topic_id, quiz_kind, parent_id, selected_option_ids, is_correct, notes, created_at`,
      [
        questionId,
        arena,
        topicId || '',
        normKind,
        normParentId,
        JSON.stringify(normalizedSelected),
        Boolean(isCorrect),
        String(notes || ''),
      ]
    );
    const r = res.rows[0];
    return {
      id: Number(r.id),
      questionId: r.question_id,
      arena: r.arena,
      topicId: r.topic_id,
      quizKind: r.quiz_kind || 'arena',
      parentId: r.parent_id || '',
      selectedOptionIds: Array.isArray(r.selected_option_ids) ? r.selected_option_ids : [],
      isCorrect: Boolean(r.is_correct),
      notes: r.notes || '',
      createdAt: String(r.created_at),
    };
  }

  const state = readLocalState(baseDir);
  const attempt = {
    id: state.quizAttempts.length + 1,
    questionId,
    arena,
    topicId: topicId || '',
    quizKind: normKind,
    parentId: normParentId,
    selectedOptionIds: normalizedSelected,
    isCorrect: Boolean(isCorrect),
    notes: String(notes || ''),
    createdAt,
  };
  state.quizAttempts.push(attempt);
  writeLocalState(state, baseDir);
  return attempt;
}

export async function getAllQuizAttempts(baseDir) {
  return getQuizAttempts({ quizKind: 'all' }, baseDir);
}

export async function getQuizAttempts(
  { arena, topicId, questionId, quizKind = 'arena', parentId } = {},
  baseDir
) {
  let attempts = [];
  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const clauses = [];
    const params = [];
    if (arena) {
      params.push(arena);
      clauses.push(`arena = $${params.length}`);
    }
    if (topicId) {
      params.push(topicId);
      clauses.push(`topic_id = $${params.length}`);
    }
    if (questionId) {
      params.push(questionId);
      clauses.push(`question_id = $${params.length}`);
    }
    if (quizKind && quizKind !== 'all') {
      params.push(quizKind);
      clauses.push(`quiz_kind = $${params.length}`);
    }
    if (parentId) {
      params.push(parentId);
      clauses.push(`parent_id = $${params.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await query(
      `SELECT id, question_id, arena, topic_id, quiz_kind, parent_id, selected_option_ids, is_correct, notes, created_at
       FROM public.arena_quiz_attempts ${whereSql} ORDER BY created_at ASC, id ASC`,
      params
    );
    attempts = res.rows.map((r) => ({
      id: Number(r.id),
      questionId: r.question_id,
      arena: r.arena,
      topicId: r.topic_id,
      quizKind: r.quiz_kind || 'arena',
      parentId: r.parent_id || '',
      selectedOptionIds: Array.isArray(r.selected_option_ids) ? r.selected_option_ids : [],
      isCorrect: Boolean(r.is_correct),
      notes: r.notes || '',
      createdAt: String(r.created_at),
    }));
  } else {
    const state = readLocalState(baseDir);
    attempts = state.quizAttempts
      .filter((a) => {
        if (arena && a.arena !== arena) return false;
        if (topicId && a.topicId !== topicId) return false;
        if (questionId && a.questionId !== questionId) return false;
        if (quizKind && quizKind !== 'all' && (a.quizKind || 'arena') !== quizKind) return false;
        if (parentId && (a.parentId || '') !== parentId) return false;
        return true;
      })
      .map((a) => ({
        ...a,
        quizKind: a.quizKind || 'arena',
        parentId: a.parentId || '',
      }));
  }
  return attempts;
}

export async function getModuleProgress({ arena, topicId } = {}, baseDir) {
  const map = {};
  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const clauses = [];
    const params = [];
    if (arena) {
      params.push(arena);
      clauses.push(`arena = $${params.length}`);
    }
    if (topicId) {
      params.push(topicId);
      clauses.push(`topic_id = $${params.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await query(
      `SELECT arena, topic_id, reading_completed, reading_completed_at, video_completed, video_completed_at, updated_at
       FROM public.arena_module_progress ${whereSql}`,
      params
    );
    for (const r of res.rows) {
      const key = `${r.arena}:${r.topic_id}`;
      map[key] = {
        arena: r.arena,
        topicId: r.topic_id,
        readingCompleted: Boolean(r.reading_completed),
        readingCompletedAt: r.reading_completed_at ? String(r.reading_completed_at) : null,
        videoCompleted: Boolean(r.video_completed),
        videoCompletedAt: r.video_completed_at ? String(r.video_completed_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
      };
    }
    return map;
  }

  const state = readLocalState(baseDir);
  for (const [key, entry] of Object.entries(state.moduleProgress || {})) {
    if (!entry) continue;
    if (arena && entry.arena !== arena) continue;
    if (topicId && entry.topicId !== topicId) continue;
    map[key] = {
      arena: entry.arena,
      topicId: entry.topicId,
      readingCompleted: Boolean(entry.readingCompleted),
      readingCompletedAt: entry.readingCompletedAt || null,
      videoCompleted: Boolean(entry.videoCompleted),
      videoCompletedAt: entry.videoCompletedAt || null,
      updatedAt: entry.updatedAt || null,
    };
  }
  return map;
}

export async function saveModuleProgress(
  { arena, topicId, readingCompleted, videoCompleted },
  baseDir
) {
  const hasReading = typeof readingCompleted === 'boolean';
  const hasVideo = typeof videoCompleted === 'boolean';
  const readingParam = hasReading ? readingCompleted : null;
  const videoParam = hasVideo ? videoCompleted : null;
  const nowIso = new Date().toISOString();

  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const res = await query(
      `INSERT INTO public.arena_module_progress (
        arena, topic_id, reading_completed, reading_completed_at, video_completed, video_completed_at, updated_at
      ) VALUES (
        $1, $2,
        COALESCE($3::boolean, FALSE),
        CASE WHEN $3::boolean IS TRUE THEN NOW() ELSE NULL END,
        COALESCE($4::boolean, FALSE),
        CASE WHEN $4::boolean IS TRUE THEN NOW() ELSE NULL END,
        NOW()
      )
      ON CONFLICT (arena, topic_id) DO UPDATE SET
        reading_completed = COALESCE($3::boolean, public.arena_module_progress.reading_completed),
        reading_completed_at = CASE
          WHEN $3::boolean IS TRUE THEN COALESCE(public.arena_module_progress.reading_completed_at, NOW())
          WHEN $3::boolean IS FALSE THEN NULL
          ELSE public.arena_module_progress.reading_completed_at
        END,
        video_completed = COALESCE($4::boolean, public.arena_module_progress.video_completed),
        video_completed_at = CASE
          WHEN $4::boolean IS TRUE THEN COALESCE(public.arena_module_progress.video_completed_at, NOW())
          WHEN $4::boolean IS FALSE THEN NULL
          ELSE public.arena_module_progress.video_completed_at
        END,
        updated_at = NOW()
      RETURNING arena, topic_id, reading_completed, reading_completed_at, video_completed, video_completed_at, updated_at`,
      [arena, topicId, readingParam, videoParam]
    );
    const r = res.rows[0];
    return {
      arena: r.arena,
      topicId: r.topic_id,
      readingCompleted: Boolean(r.reading_completed),
      readingCompletedAt: r.reading_completed_at ? String(r.reading_completed_at) : null,
      videoCompleted: Boolean(r.video_completed),
      videoCompletedAt: r.video_completed_at ? String(r.video_completed_at) : null,
      updatedAt: r.updated_at ? String(r.updated_at) : null,
    };
  }

  const state = readLocalState(baseDir);
  const key = `${arena}:${topicId}`;
  const prev = state.moduleProgress[key] || {
    arena,
    topicId,
    readingCompleted: false,
    readingCompletedAt: null,
    videoCompleted: false,
    videoCompletedAt: null,
  };
  const nextReading = hasReading ? readingCompleted : Boolean(prev.readingCompleted);
  const nextVideo = hasVideo ? videoCompleted : Boolean(prev.videoCompleted);
  const record = {
    arena,
    topicId,
    readingCompleted: nextReading,
    readingCompletedAt: hasReading
      ? nextReading
        ? prev.readingCompletedAt || nowIso
        : null
      : prev.readingCompletedAt || null,
    videoCompleted: nextVideo,
    videoCompletedAt: hasVideo
      ? nextVideo
        ? prev.videoCompletedAt || nowIso
        : null
      : prev.videoCompletedAt || null,
    updatedAt: nowIso,
  };
  state.moduleProgress[key] = record;
  writeLocalState(state, baseDir);
  return record;
}

function coerceIntParam(value, fieldName, { defaultValue = null, min = null } = {}) {
  if (value === null || value === undefined || value === '') {
    return defaultValue;
  }
  if (typeof value === 'boolean' || typeof value === 'object') {
    const err = new Error(`Invalid numeric value for ${fieldName}`);
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    const err = new Error(`Invalid numeric value for ${fieldName}`);
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }
  const intVal = Math.trunc(num);
  if (min !== null && intVal < min) {
    const err = new Error(`Out-of-range integer value for ${fieldName}`);
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }
  return intVal;
}

function validateIsoDate(rawDate) {
  const dateStr = String(rawDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const err = new Error('sessionDate must be a valid YYYY-MM-DD date');
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    const err = new Error(`Invalid calendar date: ${dateStr}`);
    err.status = 400;
    err.statusCode = 400;
    throw err;
  }
  return dateStr;
}

function sanitizeMarkdownInline(value) {
  const singleLine = String(value || '')
    .replace(/\r?\n+/g, ' ')
    .trim();
  if (!singleLine) return '';
  return singleLine
    .replace(/^(#+)/, '\\$1')
    .replace(/^([>*+-]|\d+\.)(\s)/, '\\$1$2')
    .replace(/```+/g, (m) => m.replace(/`/g, '\\`'));
}

function getSafeBacktickFence(code) {
  const runs = String(code || '').match(/`{3,}/g);
  const maxRun = runs ? Math.max(...runs.map((r) => r.length)) : 2;
  return '`'.repeat(Math.max(3, maxRun + 1));
}

export async function upsertDailySession(
  {
    sessionDate,
    completedBlocks = [],
    sessionNotes = '',
    studyMinutes = 0,
    exercisesCompleted = 0,
    energyRating = null,
  },
  baseDir
) {
  const dateStr = validateIsoDate(sessionDate);
  const blocks = Array.isArray(completedBlocks) ? completedBlocks.map(String) : [];
  const mins = coerceIntParam(studyMinutes, 'studyMinutes', { defaultValue: 0, min: 0 });
  const exercises = coerceIntParam(exercisesCompleted, 'exercisesCompleted', {
    defaultValue: 0,
    min: 0,
  });
  const energy = coerceIntParam(energyRating, 'energyRating', { defaultValue: null, min: 0 });

  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const res = await query(
      `INSERT INTO public.arena_daily_sessions (
        session_date, completed_blocks, session_notes, study_minutes, exercises_completed, energy_rating, updated_at
      ) VALUES ($1::date, $2::jsonb, $3, $4, $5, $6, NOW())
      ON CONFLICT (session_date) DO UPDATE SET
        completed_blocks = EXCLUDED.completed_blocks,
        session_notes = EXCLUDED.session_notes,
        study_minutes = EXCLUDED.study_minutes,
        exercises_completed = EXCLUDED.exercises_completed,
        energy_rating = EXCLUDED.energy_rating,
        updated_at = NOW()
      RETURNING session_date, completed_blocks, session_notes, study_minutes, exercises_completed, energy_rating, updated_at`,
      [dateStr, JSON.stringify(blocks), String(sessionNotes || ''), mins, exercises, energy]
    );
    const r = res.rows[0];
    return {
      sessionDate: String(r.session_date).slice(0, 10),
      completedBlocks: Array.isArray(r.completed_blocks) ? r.completed_blocks : [],
      sessionNotes: r.session_notes || '',
      studyMinutes: Number(r.study_minutes ?? 0),
      exercisesCompleted: Number(r.exercises_completed ?? 0),
      energyRating: r.energy_rating === null ? null : Number(r.energy_rating),
      updatedAt: String(r.updated_at),
    };
  }

  const state = readLocalState(baseDir);
  const session = {
    sessionDate: dateStr,
    completedBlocks: blocks,
    sessionNotes: String(sessionNotes || ''),
    studyMinutes: mins,
    exercisesCompleted: exercises,
    energyRating: energy,
    updatedAt: new Date().toISOString(),
  };
  state.dailySessions[dateStr] = session;
  writeLocalState(state, baseDir);
  return session;
}

export async function getDailySessions({ from, to, limit } = {}, baseDir) {
  let list = [];
  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const clauses = [];
    const params = [];
    if (from) {
      params.push(String(from).slice(0, 10));
      clauses.push(`session_date >= $${params.length}::date`);
    }
    if (to) {
      params.push(String(to).slice(0, 10));
      clauses.push(`session_date <= $${params.length}::date`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = limit ? `LIMIT ${Math.max(1, Number(limit) || 30)}` : '';
    const res = await query(
      `SELECT session_date, completed_blocks, session_notes, study_minutes, exercises_completed, energy_rating, updated_at
       FROM public.arena_daily_sessions ${whereSql}
       ORDER BY session_date DESC ${limitSql}`,
      params
    );
    list = res.rows.map((r) => ({
      sessionDate: String(r.session_date).slice(0, 10),
      completedBlocks: Array.isArray(r.completed_blocks) ? r.completed_blocks : [],
      sessionNotes: r.session_notes || '',
      studyMinutes: Number(r.study_minutes ?? 0),
      exercisesCompleted: Number(r.exercises_completed ?? 0),
      energyRating: r.energy_rating === null ? null : Number(r.energy_rating),
      updatedAt: String(r.updated_at),
    }));
  } else {
    const state = readLocalState(baseDir);
    list = Object.values(state.dailySessions)
      .filter((s) => {
        if (from && s.sessionDate < String(from).slice(0, 10)) return false;
        if (to && s.sessionDate > String(to).slice(0, 10)) return false;
        return true;
      })
      .map((s) => ({
        ...s,
        exercisesCompleted: Number(s.exercisesCompleted ?? 0),
      }))
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
    if (limit) list = list.slice(0, Math.max(1, Number(limit) || 30));
  }
  return list;
}

export async function upsertMilestoneState({ milestoneId, status = 'PENDING', evidenceNote = '' }, baseDir) {
  const normStatus = String(status || 'PENDING').toUpperCase();
  const completedAt = normStatus === 'COMPLETED' ? new Date().toISOString() : null;

  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const res = await query(
      `INSERT INTO public.arena_roadmap_milestones (
        milestone_id, status, evidence_note, completed_at, updated_at
      ) VALUES ($1, $2, $3, $4::timestamptz, NOW())
      ON CONFLICT (milestone_id) DO UPDATE SET
        status = EXCLUDED.status,
        evidence_note = EXCLUDED.evidence_note,
        completed_at = CASE
          WHEN EXCLUDED.status = 'COMPLETED'
            THEN COALESCE(public.arena_roadmap_milestones.completed_at, EXCLUDED.completed_at)
          ELSE NULL
        END,
        updated_at = NOW()
      RETURNING milestone_id, status, evidence_note, completed_at, updated_at`,
      [milestoneId, normStatus, String(evidenceNote || ''), completedAt]
    );
    const r = res.rows[0];
    return {
      milestoneId: r.milestone_id,
      status: r.status,
      evidenceNote: r.evidence_note || '',
      completedAt: r.completed_at ? String(r.completed_at) : null,
      updatedAt: String(r.updated_at),
    };
  }

  const state = readLocalState(baseDir);
  const existing = state.milestones[milestoneId];
  const record = {
    milestoneId,
    status: normStatus,
    evidenceNote: String(evidenceNote || ''),
    completedAt:
      normStatus === 'COMPLETED'
        ? existing?.completedAt || completedAt
        : null,
    updatedAt: new Date().toISOString(),
  };
  state.milestones[milestoneId] = record;
  writeLocalState(state, baseDir);
  return record;
}

export async function getMilestoneStates(baseDir) {
  const map = {};
  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const res = await query(
      `SELECT milestone_id, status, evidence_note, completed_at, updated_at
       FROM public.arena_roadmap_milestones`
    );
    for (const r of res.rows) {
      map[r.milestone_id] = {
        milestoneId: r.milestone_id,
        status: r.status,
        evidenceNote: r.evidence_note || '',
        completedAt: r.completed_at ? String(r.completed_at) : null,
        updatedAt: String(r.updated_at),
      };
    }
  } else {
    const state = readLocalState(baseDir);
    Object.assign(map, state.milestones);
  }
  return map;
}

export async function syncProgressState(payload, baseDir) {
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.problems)
      ? payload.problems
      : payload?.problemId
        ? [payload]
        : [];

  const normalizedItems = [];
  for (const item of items) {
    if (!item || !item.problemId) continue;
    normalizedItems.push({
      item,
      attempts: coerceIntParam(item.attempts, 'attempts', { defaultValue: 0, min: 0 }),
      bestTimeMs: coerceIntParam(item.bestTimeMs, 'bestTimeMs', { defaultValue: null, min: 0 }),
    });
  }

  const updated = [];
  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    for (const { item, attempts, bestTimeMs } of normalizedItems) {
      const status = item.status || 'IN_PROGRESS';
      const solvedAt = status === 'ACCEPTED' ? item.solvedAt || new Date().toISOString() : null;
      const res = await query(
        `INSERT INTO public.arena_problem_progress (
          problem_id, arena, topic_id, status, attempts, best_time_ms,
          last_code, pattern_note, insight_note, solved_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz,NOW())
        ON CONFLICT (problem_id) DO UPDATE SET
          arena = CASE WHEN EXCLUDED.arena <> '' THEN EXCLUDED.arena ELSE public.arena_problem_progress.arena END,
          topic_id = CASE WHEN EXCLUDED.topic_id <> '' THEN EXCLUDED.topic_id ELSE public.arena_problem_progress.topic_id END,
          status = CASE
            WHEN public.arena_problem_progress.status = 'ACCEPTED' THEN 'ACCEPTED'
            ELSE EXCLUDED.status
          END,
          attempts = GREATEST(public.arena_problem_progress.attempts, EXCLUDED.attempts),
          best_time_ms = COALESCE(
            CASE
              WHEN EXCLUDED.best_time_ms IS NOT NULL AND public.arena_problem_progress.best_time_ms IS NOT NULL
                THEN LEAST(public.arena_problem_progress.best_time_ms, EXCLUDED.best_time_ms)
              ELSE COALESCE(EXCLUDED.best_time_ms, public.arena_problem_progress.best_time_ms)
            END,
            public.arena_problem_progress.best_time_ms
          ),
          last_code = CASE WHEN EXCLUDED.last_code <> '' THEN EXCLUDED.last_code ELSE public.arena_problem_progress.last_code END,
          pattern_note = CASE WHEN $11 THEN EXCLUDED.pattern_note ELSE public.arena_problem_progress.pattern_note END,
          insight_note = CASE WHEN $12 THEN EXCLUDED.insight_note ELSE public.arena_problem_progress.insight_note END,
          solved_at = COALESCE(public.arena_problem_progress.solved_at, EXCLUDED.solved_at),
          updated_at = NOW()
        RETURNING *`,
        [
          item.problemId,
          item.arena || '',
          item.topicId || '',
          status,
          attempts,
          bestTimeMs,
          String(item.lastCode ?? item.code ?? item.query ?? ''),
          String(item.patternNote ?? ''),
          String(item.insightNote ?? ''),
          solvedAt,
          item.patternNote !== undefined,
          item.insightNote !== undefined,
        ]
      );
      const r = res.rows[0];
      updated.push({
        problemId: r.problem_id,
        arena: r.arena,
        topicId: r.topic_id,
        status: r.status,
        attempts: Number(r.attempts ?? 0),
        bestTimeMs: r.best_time_ms === null ? null : Number(r.best_time_ms),
        lastCode: r.last_code || '',
        patternNote: r.pattern_note || '',
        insightNote: r.insight_note || '',
        solvedAt: r.solved_at ? String(r.solved_at) : null,
        updatedAt: String(r.updated_at),
      });
    }
    return { synced: updated.length, problems: updated };
  }

  const state = readLocalState(baseDir);
  for (const { item, attempts, bestTimeMs } of normalizedItems) {
    const prev = state.problems[item.problemId] || {
      problemId: item.problemId,
      arena: item.arena || '',
      topicId: item.topicId || '',
      status: 'UNSOLVED',
      attempts: 0,
      bestTimeMs: null,
      lastCode: '',
      patternNote: '',
      insightNote: '',
      solvedAt: null,
    };
    const nextStatus =
      prev.status === 'ACCEPTED' ? 'ACCEPTED' : item.status || prev.status || 'IN_PROGRESS';
    const incomingCode = item.lastCode ?? item.code ?? item.query;
    const nextRecord = {
      problemId: item.problemId,
      arena: item.arena || prev.arena || '',
      topicId: item.topicId || prev.topicId || '',
      status: nextStatus,
      attempts: Math.max(Number(prev.attempts || 0), attempts),
      bestTimeMs:
        bestTimeMs !== null
          ? prev.bestTimeMs !== null && prev.bestTimeMs !== undefined
            ? Math.min(prev.bestTimeMs, bestTimeMs)
            : bestTimeMs
          : prev.bestTimeMs,
      lastCode:
        incomingCode !== undefined && String(incomingCode) !== ''
          ? String(incomingCode)
          : prev.lastCode,
      patternNote:
        item.patternNote !== undefined ? String(item.patternNote) : prev.patternNote || '',
      insightNote:
        item.insightNote !== undefined ? String(item.insightNote) : prev.insightNote || '',
      solvedAt:
        prev.solvedAt ||
        (nextStatus === 'ACCEPTED' ? item.solvedAt || new Date().toISOString() : null),
      updatedAt: new Date().toISOString(),
    };
    state.problems[item.problemId] = nextRecord;
    updated.push(nextRecord);
  }
  writeLocalState(state, baseDir);
  return { synced: updated.length, problems: updated };
}

export async function getProgressState(baseDir) {
  if (shouldUsePostgres(baseDir)) {
    await ensureAppSchema();
    const [
      probRes,
      milestones,
      dailySessions,
      allQuizAttempts,
      moduleProgress,
    ] = await Promise.all([
      query(`SELECT * FROM public.arena_problem_progress`),
      getMilestoneStates(baseDir),
      getDailySessions({ limit: 30 }, baseDir),
      getAllQuizAttempts(baseDir),
      getModuleProgress({}, baseDir),
    ]);
    const quizAttempts = [];
    const videoQuizAttempts = [];
    const postExerciseQuizAttempts = [];
    for (const att of allQuizAttempts) {
      const kind = att.quizKind || 'arena';
      if (kind === 'video') {
        videoQuizAttempts.push(att);
      } else if (kind === 'post_exercise') {
        postExerciseQuizAttempts.push(att);
      } else {
        quizAttempts.push(att);
      }
    }
    const problems = {};
    for (const r of probRes.rows) {
      problems[r.problem_id] = {
        problemId: r.problem_id,
        arena: r.arena,
        topicId: r.topic_id,
        status: r.status,
        attempts: Number(r.attempts ?? 0),
        bestTimeMs: r.best_time_ms === null ? null : Number(r.best_time_ms),
        lastCode: r.last_code || '',
        patternNote: r.pattern_note || '',
        insightNote: r.insight_note || '',
        solvedAt: r.solved_at ? String(r.solved_at) : null,
        updatedAt: String(r.updated_at),
      };
    }
    return {
      problems,
      milestones,
      dailySessions,
      quizAttempts,
      videoQuizAttempts,
      postExerciseQuizAttempts,
      moduleProgress,
    };
  }

  const state = readLocalState(baseDir);
  const dailySessions = Object.values(state.dailySessions).sort((a, b) =>
    b.sessionDate.localeCompare(a.sessionDate)
  );
  const allAttempts = (state.quizAttempts || []).map((a) => ({
    ...a,
    quizKind: a.quizKind || 'arena',
    parentId: a.parentId || '',
  }));
  return {
    problems: state.problems,
    milestones: state.milestones,
    dailySessions,
    quizAttempts: allAttempts.filter((a) => a.quizKind === 'arena'),
    videoQuizAttempts: allAttempts.filter((a) => a.quizKind === 'video'),
    postExerciseQuizAttempts: allAttempts.filter((a) => a.quizKind === 'post_exercise'),
    moduleProgress: state.moduleProgress || {},
  };
}

export async function buildBitacoraExport({ format = 'md', baseDir } = {}) {
  const { readAllSubmissions } = await import('./telemetry.js');
  const catalog = loadProblems();
  const catalogById = new Map(catalog.map((p) => [p.id, p]));
  const allSubmissions = await readAllSubmissions(baseDir);
  const progressState = await getProgressState(baseDir);

  // Keep only catalog-valid accepted submissions (exclude test-harness, etc.)
  const acceptedByProblem = new Map();
  for (const sub of allSubmissions) {
    if (sub.status !== 'ACCEPTED') continue;
    if (!catalogById.has(sub.problemId)) continue;
    acceptedByProblem.set(sub.problemId, sub);
  }

  // Also include ACCEPTED problems from arena_problem_progress if not in raw submissions
  for (const [pid, pState] of Object.entries(progressState.problems || {})) {
    if (pState.status === 'ACCEPTED' && catalogById.has(pid) && !acceptedByProblem.has(pid)) {
      acceptedByProblem.set(pid, {
        timestamp: pState.solvedAt || pState.updatedAt || '',
        arena: pState.arena || catalogById.get(pid).arena,
        problemId: pid,
        status: 'ACCEPTED',
        executionTimeMs: pState.bestTimeMs ?? 0,
        query: pState.arena === 'sql' ? pState.lastCode : undefined,
        code: pState.arena !== 'sql' ? pState.lastCode : undefined,
      });
    }
  }

  const solvedEntries = [];
  for (const prob of catalog) {
    const sub = acceptedByProblem.get(prob.id);
    if (!sub) continue;
    const pState = progressState.problems?.[prob.id] || {};
    solvedEntries.push({
      problemId: prob.id,
      title: prob.title,
      difficulty: prob.difficulty,
      arena: prob.arena,
      topicId: prob.topicId,
      timestamp: sub.timestamp || pState.solvedAt || '',
      executionTimeMs: sub.executionTimeMs ?? pState.bestTimeMs ?? 0,
      patternNote: pState.patternNote || '',
      insightNote: pState.insightNote || '',
      code: sub.query || sub.code || pState.lastCode || '',
    });
  }

  // Sort chronologically by solve timestamp
  solvedEntries.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));

  const byArena = {};
  for (const arenaDef of ARENA_DEFINITIONS) {
    if (arenaDef.kind === 'quiz') {
      const quizzes = loadQuizzes({ arena: arenaDef.id });
      const attempts = (progressState.quizAttempts || []).filter((q) => q.arena === arenaDef.id);
      const latestByQ = new Map();
      for (const att of attempts) {
        latestByQ.set(att.questionId, att);
      }
      const correctCount = Array.from(latestByQ.values()).filter((a) => a.isCorrect).length;
      const total = quizzes.length;
      byArena[arenaDef.id] = {
        title: arenaDef.title,
        kind: 'quiz',
        solved: correctCount,
        answered: latestByQ.size,
        total,
        pct: total > 0 ? Number(((correctCount / total) * 100).toFixed(1)) : 0,
      };
    } else {
      const aProblems = catalog.filter((p) => p.arena === arenaDef.id);
      const aSolved = aProblems.filter((p) => acceptedByProblem.has(p.id)).length;
      const total = aProblems.length;
      byArena[arenaDef.id] = {
        title: arenaDef.title,
        kind: 'code',
        solved: aSolved,
        total,
        pct: total > 0 ? Number(((aSolved / total) * 100).toFixed(1)) : 0,
      };
    }
  }

  const roadmap = loadRoadmap();
  const milestonesMeta = new Map();
  if (roadmap && Array.isArray(roadmap.phases)) {
    for (const ph of roadmap.phases) {
      for (const ms of ph.milestones || []) {
        milestonesMeta.set(ms.id, ms);
      }
    }
  }

  const milestonesList = Object.values(progressState.milestones || {});
  const recentSessions = (progressState.dailySessions || []).slice(0, 14);
  const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const lines = [];
  lines.push('# Bitácora Unified Arena — Progreso Técnico e Insights');
  lines.push('');
  lines.push(`> **Generado (UTC):** ${generatedAt} | **Problemas de Código Resueltos:** ${solvedEntries.length}/${catalog.length}`);
  lines.push('');
  lines.push('## Resumen por Arena');
  lines.push('');
  lines.push('| **Módulo / Arena** | **Resueltos** | **Total** | **% Progreso** | **Estado** |');
  lines.push('| :--- | :---: | :---: | :---: | :--- |');
  for (const arenaDef of ARENA_DEFINITIONS) {
    const stat = byArena[arenaDef.id];
    const estado =
      stat.total > 0 && stat.solved >= stat.total
        ? 'Completado'
        : stat.solved > 0
          ? 'En Progreso'
          : 'Pendiente';
    lines.push(
      `| **${stat.title}** | ${stat.solved} | ${stat.total} | ${stat.pct}% | ${estado} |`
    );
  }
  lines.push('');

  if (solvedEntries.length > 0) {
    lines.push('## Problemas Resueltos e Insights Clave');
    lines.push('');
    for (const item of solvedEntries) {
      const lang = item.arena === 'sql' ? 'sql' : 'python';
      const safePattern = sanitizeMarkdownInline(item.patternNote) || 'Pendiente de documentar';
      const safeInsight = sanitizeMarkdownInline(item.insightNote) || 'Pendiente de documentar';
      const codeText = String(item.code || '').trim();
      const fence = getSafeBacktickFence(codeText);
      lines.push(`### [${item.problemId}] ${item.title} (${item.difficulty})`);
      lines.push(`- **Arena / Tema:** ${item.arena.toUpperCase()} · \`${item.topicId}\``);
      lines.push(`- **Fecha (UTC log) / Latencia:** ${item.timestamp || 'N/A'} • ${item.executionTimeMs} ms`);
      lines.push(`- **Patrón:** ${safePattern}`);
      lines.push(`- **Insight clave:** ${safeInsight}`);
      lines.push('');
      lines.push(`${fence}${lang}`);
      lines.push(codeText);
      lines.push(fence);
      lines.push('');
    }
  }

  if (milestonesList.length > 0) {
    lines.push('## Hitos de Carrera y Certificaciones');
    lines.push('');
    for (const ms of milestonesList) {
      const meta = milestonesMeta.get(ms.milestoneId);
      const title = meta?.title || ms.milestoneId;
      const safeEvidence = sanitizeMarkdownInline(ms.evidenceNote);
      lines.push(
        `- **[${ms.status}]** ${title}${safeEvidence ? ` — _${safeEvidence}_` : ''}`
      );
    }
    lines.push('');
  }

  if (recentSessions.length > 0) {
    lines.push('## Sesiones Diarias Recientes');
    lines.push('');
    for (const s of recentSessions) {
      const safeNotes = sanitizeMarkdownInline(s.sessionNotes);
      lines.push(
        `- **${s.sessionDate}** · ${s.studyMinutes} min · ${s.completedBlocks.length} bloques${safeNotes ? ` — ${safeNotes}` : ''}`
      );
    }
    lines.push('');
  }

  const markdown = lines.join('\n');
  const data = {
    generatedAt,
    summary: {
      totalCodingSolved: solvedEntries.length,
      totalCodingCatalog: catalog.length,
    },
    byArena,
    solvedEntries,
    milestones: milestonesList,
    recentSessions,
  };

  if (format === 'json') {
    return { markdown, data };
  }
  return { markdown, data };
}
