import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closePool, ensureAppSchema, getDialect, query } from '../backend/db.js';
import { loadProblems } from '../backend/curriculum/loader.js';
import { computeSubmissionSourceHash } from '../backend/telemetry/persistence.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

export async function seedNeonFromLogs({
  logsDir = path.join(REPO_ROOT, 'logs'),
  dryRun = false,
} = {}) {
  if (!dryRun && getDialect() !== 'postgres') {
    throw new Error(
      'seed_neon_from_logs requires PostgreSQL (set DATABASE_URL or DB_DIALECT=postgres).'
    );
  }

  const sqlLogPath = path.join(logsDir, 'sql_submissions.jsonl');
  if (!fs.existsSync(sqlLogPath)) {
    return { totalLines: 0, imported: 0, skippedDuplicates: 0, skippedNonCatalog: 0, solvedProblems: [] };
  }

  if (!dryRun) {
    await ensureAppSchema();
  }

  const catalog = loadProblems({ arena: 'sql' });
  const catalogById = new Map(catalog.map((p) => [p.id, p]));

  const lines = fs
    .readFileSync(sqlLogPath, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);

  let imported = 0;
  let skippedDuplicates = 0;
  let skippedNonCatalog = 0;
  let skippedNonAccepted = 0;
  const solvedProblemSet = new Set();

  for (const line of lines) {
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    const problem = catalogById.get(parsed.problemId);
    if (!problem) {
      skippedNonCatalog++;
      continue;
    }
    if (parsed.status !== 'ACCEPTED') {
      skippedNonAccepted++;
      continue;
    }

    solvedProblemSet.add(problem.id);
    const timestamp = parsed.timestamp || new Date().toISOString().replace('T', ' ').slice(0, 19);
    const codeOrQuery = String(parsed.query || parsed.code || '').trim();
    const execMs = Number(parsed.executionTimeMs ?? 0);
    const sourceHash = computeSubmissionSourceHash({
      timestamp,
      arena: 'sql',
      problemId: problem.id,
      status: 'ACCEPTED',
      query: codeOrQuery,
    });

    if (dryRun) {
      imported++;
      continue;
    }

    const insertRes = await query(
      `INSERT INTO public.arena_submissions (
        arena, problem_id, problem_title, topic_id, difficulty,
        status, execution_time_ms, peak_memory_bytes, passed_tests, total_tests,
        code_or_query, error_text, diff_json, row_count, source_hash, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,0,$8,$9,$10::jsonb,$11,$12,$13::timestamptz)
      ON CONFLICT (source_hash) WHERE source_hash IS NOT NULL DO NOTHING
      RETURNING id`,
      [
        'sql',
        problem.id,
        problem.title || parsed.problemTitle || '',
        problem.topicId || '',
        problem.difficulty || '',
        'ACCEPTED',
        execMs,
        codeOrQuery,
        parsed.error || null,
        parsed.diff ? JSON.stringify(parsed.diff) : null,
        Number(parsed.rowCount ?? 0),
        sourceHash,
        timestamp,
      ]
    );

    if (insertRes.rowCount === 0) {
      skippedDuplicates++;
      continue;
    }

    imported++;
    await query(
      `INSERT INTO public.arena_problem_progress (
        problem_id, arena, topic_id, status, attempts, best_time_ms,
        last_code, solved_at, updated_at
      ) VALUES ($1,'sql',$2,'ACCEPTED',1,$3,$4,$5::timestamptz,NOW())
      ON CONFLICT (problem_id) DO UPDATE SET
        topic_id = EXCLUDED.topic_id,
        status = 'ACCEPTED',
        attempts = public.arena_problem_progress.attempts + 1,
        best_time_ms = CASE
          WHEN public.arena_problem_progress.best_time_ms IS NOT NULL
            THEN LEAST(public.arena_problem_progress.best_time_ms, EXCLUDED.best_time_ms)
          ELSE EXCLUDED.best_time_ms
        END,
        last_code = EXCLUDED.last_code,
        solved_at = COALESCE(public.arena_problem_progress.solved_at, EXCLUDED.solved_at),
        updated_at = NOW()`,
      [problem.id, problem.topicId || '', execMs, codeOrQuery, timestamp]
    );
  }

  return {
    totalLines: lines.length,
    imported,
    skippedDuplicates,
    skippedNonCatalog,
    skippedNonAccepted,
    solvedProblems: Array.from(solvedProblemSet),
  };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  const dryRun = process.argv.includes('--dry-run');
  seedNeonFromLogs({ dryRun })
    .then(async (summary) => {
      console.log('[seed_neon_from_logs]', JSON.stringify(summary, null, 2));
      await closePool();
    })
    .catch(async (err) => {
      console.error('[seed_neon_from_logs] FAILED:', err);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
