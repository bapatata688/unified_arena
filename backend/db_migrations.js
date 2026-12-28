import { getDialect, getPool } from './db.js';

let schemaPromise = null;
let schemaInitializedForPool = null;

const MIGRATIONS_SQL = `
CREATE SCHEMA IF NOT EXISTS sql_sandbox;

CREATE TABLE IF NOT EXISTS public.arena_submissions (
  id BIGSERIAL PRIMARY KEY,
  arena TEXT NOT NULL,
  problem_id TEXT NOT NULL,
  problem_title TEXT NOT NULL DEFAULT '',
  topic_id TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  execution_time_ms INTEGER NOT NULL DEFAULT 0,
  peak_memory_bytes BIGINT NOT NULL DEFAULT 0,
  passed_tests INTEGER NOT NULL DEFAULT 0,
  total_tests INTEGER NOT NULL DEFAULT 0,
  code_or_query TEXT NOT NULL DEFAULT '',
  error_text TEXT,
  diff_json JSONB,
  row_count INTEGER NOT NULL DEFAULT 0,
  source_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_arena_submissions_arena_problem_created
  ON public.arena_submissions (arena, problem_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_arena_submissions_created
  ON public.arena_submissions (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_arena_submissions_source_hash
  ON public.arena_submissions (source_hash)
  WHERE source_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.arena_problem_progress (
  problem_id TEXT PRIMARY KEY,
  arena TEXT NOT NULL,
  topic_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'UNSOLVED',
  attempts INTEGER NOT NULL DEFAULT 0,
  best_time_ms INTEGER,
  last_code TEXT NOT NULL DEFAULT '',
  pattern_note TEXT NOT NULL DEFAULT '',
  insight_note TEXT NOT NULL DEFAULT '',
  solved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_arena_problem_progress_arena_status
  ON public.arena_problem_progress (arena, status);

CREATE TABLE IF NOT EXISTS public.arena_quiz_attempts (
  id BIGSERIAL PRIMARY KEY,
  question_id TEXT NOT NULL,
  arena TEXT NOT NULL,
  topic_id TEXT NOT NULL DEFAULT '',
  selected_option_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_correct BOOLEAN NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_arena_quiz_attempts_question_created
  ON public.arena_quiz_attempts (question_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_arena_quiz_attempts_arena_topic
  ON public.arena_quiz_attempts (arena, topic_id);

ALTER TABLE public.arena_quiz_attempts
  ADD COLUMN IF NOT EXISTS quiz_kind TEXT NOT NULL DEFAULT 'arena';

ALTER TABLE public.arena_quiz_attempts
  ADD COLUMN IF NOT EXISTS parent_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_arena_quiz_attempts_kind_arena_topic
  ON public.arena_quiz_attempts (quiz_kind, arena, topic_id);

CREATE TABLE IF NOT EXISTS public.arena_module_progress (
  arena TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  reading_completed BOOLEAN NOT NULL DEFAULT FALSE,
  reading_completed_at TIMESTAMPTZ,
  video_completed BOOLEAN NOT NULL DEFAULT FALSE,
  video_completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (arena, topic_id)
);

CREATE TABLE IF NOT EXISTS public.arena_daily_sessions (
  session_date DATE PRIMARY KEY,
  completed_blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
  session_notes TEXT NOT NULL DEFAULT '',
  study_minutes INTEGER NOT NULL DEFAULT 0,
  exercises_completed INTEGER NOT NULL DEFAULT 0,
  energy_rating INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.arena_daily_sessions
  ADD COLUMN IF NOT EXISTS exercises_completed INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.arena_roadmap_milestones (
  milestone_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'PENDING',
  evidence_note TEXT NOT NULL DEFAULT '',
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

const SCHEMA_READINESS_PROBE_SQL = `
SELECT
  to_regclass('public.arena_submissions') IS NOT NULL
  AND to_regclass('public.arena_problem_progress') IS NOT NULL
  AND to_regclass('public.arena_quiz_attempts') IS NOT NULL
  AND to_regclass('public.arena_module_progress') IS NOT NULL
  AND to_regclass('public.arena_daily_sessions') IS NOT NULL
  AND to_regclass('public.arena_roadmap_milestones') IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.arena_quiz_attempts')
      AND attname = 'quiz_kind'
      AND NOT attisdropped
  )
  AND EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.arena_quiz_attempts')
      AND attname = 'parent_id'
      AND NOT attisdropped
  )
  AND EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.arena_daily_sessions')
      AND attname = 'exercises_completed'
      AND NOT attisdropped
  )
  AND EXISTS (
    SELECT 1
    FROM pg_namespace
    WHERE nspname = 'sql_sandbox'
  ) AS ready;
`;

export async function ensureAppSchema({ force = false } = {}) {
  if (getDialect() !== 'postgres') {
    return { dialect: 'mysql', applied: false };
  }

  const pgPool = getPool();
  if (!force && schemaPromise && schemaInitializedForPool === pgPool) {
    return schemaPromise;
  }

  schemaInitializedForPool = pgPool;
  schemaPromise = (async () => {
    const client = await pgPool.connect();
    try {
      if (!force) {
        const probeRes = await client.query(SCHEMA_READINESS_PROBE_SQL);
        if (probeRes.rows?.[0]?.ready === true) {
          return { dialect: 'postgres', applied: false };
        }
      }
      await client.query(MIGRATIONS_SQL);
      return { dialect: 'postgres', applied: true };
    } finally {
      client.release();
    }
  })().catch((err) => {
    schemaPromise = null;
    schemaInitializedForPool = null;
    throw err;
  });

  return schemaPromise;
}

export function resetAppSchemaCache() {
  schemaPromise = null;
  schemaInitializedForPool = null;
}
