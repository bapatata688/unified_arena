import fs from 'node:fs';
import path from 'node:path';
import { CERT_TRACKS, loadProblems, loadQuizzes, loadTopics } from '../curriculum/loader.js';
import {
  fetchSubmissionSummaryPg,
  fetchSubmissionsPg,
  getAllQuizAttempts,
  getModuleProgress,
  recordSubmission,
  resolveTelemetryBaseDir,
  shouldUsePostgres,
} from './persistence.js';

export { resolveTelemetryBaseDir };

const CODING_ARENAS = ['sql', 'dsa', 'pandas', 'backend'];
const QUIZ_ARENAS = ['system-design', 'data-eng', 'gcp-de'];
const ALL_ARENAS = [...CODING_ARENAS, ...QUIZ_ARENAS];

export function getTelemetryPaths(baseDir, arena = 'dsa') {
  const resolvedBase = resolveTelemetryBaseDir(baseDir);
  const safeArena = ALL_ARENAS.includes(arena) ? arena : 'dsa';
  return {
    progressTxtPath: path.join(resolvedBase, `${safeArena}_progress.txt`),
    submissionsJsonlPath: path.join(resolvedBase, 'logs', `${safeArena}_submissions.jsonl`),
  };
}

function inferArena(record) {
  if (record.arena && ALL_ARENAS.includes(record.arena)) return record.arena;
  if (typeof record.query === 'string' && !record.code) return 'sql';
  return 'dsa';
}

export async function logSubmission(record, baseDir) {
  const arena = inferArena(record);

  if (arena === 'sql') {
    const timestamp =
      record.timestamp || new Date().toISOString().replace('T', ' ').substring(0, 19);
    const statusLabel = record.status || 'ERROR';
    const sqlText = String(record.query || record.code || '').trim();

    const jsonRecord = {
      timestamp,
      arena: 'sql',
      problemId: record.problemId,
      problemTitle: record.problemTitle || '',
      topicId: record.topicId || '',
      difficulty: record.difficulty || '',
      status: statusLabel,
      executionTimeMs: record.executionTimeMs ?? 0,
      query: record.query || record.code || '',
      rowCount: record.rowCount ?? 0,
      error: record.error || null,
      diff: record.diff || null,
    };

    if (!shouldUsePostgres(baseDir)) {
      const { progressTxtPath, submissionsJsonlPath } = getTelemetryPaths(baseDir, arena);
      fs.mkdirSync(path.dirname(submissionsJsonlPath), { recursive: true });
      fs.mkdirSync(path.dirname(progressTxtPath), { recursive: true });

      let txtBlock = `\n================================================================================\n`;
      txtBlock += `FECHA: ${timestamp}\n`;
      txtBlock += `PROBLEMA: [${record.problemId}] ${record.problemTitle || ''} (${record.difficulty || ''}) - ${record.topicTitle || ''}\n`;
      txtBlock += `ESTADO: ${statusLabel}\n`;
      txtBlock += `DURACIÓN: ${record.executionTimeMs ?? 0} ms\n`;
      txtBlock += `--------------------------------------------------------------------------------\n`;
      txtBlock += `CONSULTA EJECUTADA:\n${sqlText}\n`;
      txtBlock += `--------------------------------------------------------------------------------\n`;

      if (statusLabel === 'ACCEPTED') {
        txtBlock += `RESULTADO: Coincidencia exacta con la solución esperada (${record.rowCount ?? 0} filas devueltas).\n`;
      } else if (statusLabel === 'WRONG_ANSWER') {
        txtBlock += `DIFF / ANÁLISIS DE FALLO:\n`;
        if (record.diff) {
          if (record.diff.columnOrderMismatch) {
            txtBlock += `• Discrepancia en orden de columnas: [${record.diff.actualColumns.join(', ')}] (esperado: [${record.diff.expectedColumns.join(', ')}])\n`;
          }
          if (record.diff.columnMismatch) {
            txtBlock += `• Columnas obtenidas: [${record.diff.actualColumns.join(', ')}]\n`;
            txtBlock += `• Columnas esperadas: [${record.diff.expectedColumns.join(', ')}]\n`;
          }
          if (record.diff.rowCountMismatch) {
            txtBlock += `• Filas obtenidas: ${record.diff.actualRowCount} | Filas esperadas: ${record.diff.expectedRowCount}\n`;
          }
          if (Array.isArray(record.diff.sampleMismatches) && record.diff.sampleMismatches.length > 0) {
            txtBlock += `• Discrepancias de datos:\n`;
            record.diff.sampleMismatches.forEach((m, idx) => {
              txtBlock += `  [Fila ${idx + 1}] Esperado: ${JSON.stringify(m.expected)} | Obtenido: ${JSON.stringify(m.actual)}\n`;
            });
          }
        }
      } else {
        txtBlock += `ERROR DE EJECUCIÓN:\n${record.error || 'Unknown error'}\n`;
      }
      txtBlock += `================================================================================\n`;

      fs.appendFileSync(progressTxtPath, txtBlock, 'utf8');
      fs.appendFileSync(submissionsJsonlPath, JSON.stringify(jsonRecord) + '\n', 'utf8');
    }

    await recordSubmission(jsonRecord, baseDir);
    return jsonRecord;
  }

  // Python arenas (dsa, pandas, backend)
  const timestamp = record.timestamp || new Date().toISOString();
  const entry = {
    timestamp,
    arena,
    problemId: record.problemId,
    topicId: record.topicId || 'unknown',
    status: record.status,
    executionTimeMs: record.executionTimeMs ?? 0,
    peakMemoryBytes: record.peakMemoryBytes ?? 0,
    passedTests: record.passedTests ?? 0,
    totalTests: record.totalTests ?? 0,
    code: record.code || '',
    error: record.error || null,
  };

  if (!shouldUsePostgres(baseDir)) {
    const { progressTxtPath, submissionsJsonlPath } = getTelemetryPaths(baseDir, arena);
    fs.mkdirSync(path.dirname(submissionsJsonlPath), { recursive: true });
    fs.mkdirSync(path.dirname(progressTxtPath), { recursive: true });

    fs.appendFileSync(submissionsJsonlPath, JSON.stringify(entry) + '\n', 'utf8');

    const block = [
      `[${timestamp}] [${arena.toUpperCase()}] ${entry.problemId} (${entry.topicId}) -> ${entry.status}`,
      `  Tests: ${entry.passedTests}/${entry.totalTests} | Time: ${entry.executionTimeMs}ms | PeakMem: ${entry.peakMemoryBytes}B`,
      entry.error ? `  Error: ${String(entry.error).split('\n')[0]}` : null,
      '---',
    ]
      .filter(Boolean)
      .join('\n');

    fs.appendFileSync(progressTxtPath, block + '\n', 'utf8');
  }

  await recordSubmission(entry, baseDir);
  return entry;
}

export async function readAllSubmissions(baseDir, arena) {
  if (shouldUsePostgres(baseDir)) {
    const rows = await fetchSubmissionsPg(arena);
    rows.sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
    return rows;
  }

  const targetArenas = arena && CODING_ARENAS.includes(arena) ? [arena] : CODING_ARENAS;
  const records = [];

  for (const a of targetArenas) {
    const { submissionsJsonlPath } = getTelemetryPaths(baseDir, a);
    if (!fs.existsSync(submissionsJsonlPath)) continue;

    const lines = fs
      .readFileSync(submissionsJsonlPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);

    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (!parsed.arena) parsed.arena = a;
        records.push(parsed);
      } catch {
        // Skip malformed line
      }
    }
  }

  records.sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
  return records;
}

export async function getTelemetrySummary(catalogArg, baseDirArg, options = {}) {
  let catalog = catalogArg;
  let baseDir = baseDirArg;
  if (typeof catalogArg === 'string') {
    baseDir = catalogArg;
    catalog = loadProblems();
  } else if (!Array.isArray(catalogArg)) {
    catalog = loadProblems();
  }

  const { arena, track, prefetchedQuizAttempts, prefetchedModuleProgress } = options || {};
  const problemIndex = new Map(catalog.map((p) => [p.id, p]));

  let filteredCatalog = catalog;
  if (arena) {
    filteredCatalog = filteredCatalog.filter((p) => p.arena === arena);
  }
  if (track) {
    filteredCatalog = filteredCatalog.filter(
      (p) => Array.isArray(p.certTracks) && p.certTracks.includes(track)
    );
  }

  const allowedIds = new Set(filteredCatalog.map((p) => p.id));
  const usePg = shouldUsePostgres(baseDir);

  const [submissionData, combinedQuizAttempts, moduleProgress] = await Promise.all([
    usePg
      ? fetchSubmissionSummaryPg({ arena, allowedProblemIds: Array.from(allowedIds) })
      : readAllSubmissions(baseDir),
    prefetchedQuizAttempts !== undefined && prefetchedQuizAttempts !== null
      ? Promise.resolve(prefetchedQuizAttempts)
      : getAllQuizAttempts(baseDir),
    prefetchedModuleProgress !== undefined && prefetchedModuleProgress !== null
      ? Promise.resolve(prefetchedModuleProgress)
      : getModuleProgress({}, baseDir),
  ]);

  let totalSubmissions = 0;
  let acceptedCount = 0;
  let wrongAnswer = 0;
  let runtimeError = 0;
  let syntaxOnlyError = 0;
  let timeoutError = 0;
  let memoryError = 0;
  let otherError = 0;
  const solvedProblemSet = new Set();
  const allSolvedSet = new Set();
  const arenaSubTotals = {};
  const arenaAccTotals = {};
  let recent = [];

  if (usePg) {
    for (const row of submissionData.countsByProblemStatus || []) {
      const prob = problemIndex.get(row.problemId);
      if (!prob) continue;
      const resolvedArena = row.arena || prob.arena;
      const cnt = Number(row.count ?? 0);

      arenaSubTotals[resolvedArena] = (arenaSubTotals[resolvedArena] || 0) + cnt;
      if (row.status === 'ACCEPTED') {
        allSolvedSet.add(row.problemId);
        arenaAccTotals[resolvedArena] = (arenaAccTotals[resolvedArena] || 0) + cnt;
      }

      if (arena && resolvedArena !== arena) continue;
      if (!allowedIds.has(row.problemId)) continue;

      totalSubmissions += cnt;
      if (row.status === 'ACCEPTED') {
        acceptedCount += cnt;
        solvedProblemSet.add(row.problemId);
      } else if (row.status === 'WRONG_ANSWER') {
        wrongAnswer += cnt;
      } else if (row.status === 'RUNTIME_ERROR') {
        runtimeError += cnt;
      } else if (row.status === 'SYNTAX_ERROR') {
        syntaxOnlyError += cnt;
      } else if (row.status === 'TIME_LIMIT_EXCEEDED') {
        timeoutError += cnt;
      } else if (row.status === 'MEMORY_LIMIT_EXCEEDED') {
        memoryError += cnt;
      } else if (row.status === 'ERROR') {
        otherError += cnt;
      }
    }
    recent = Array.isArray(submissionData.recentSubmissions) ? submissionData.recentSubmissions : [];
  } else {
    const allCatalogRecords = submissionData.filter((r) => problemIndex.has(r.problemId));
    for (const r of allCatalogRecords) {
      const resolvedArena = r.arena || problemIndex.get(r.problemId)?.arena;
      arenaSubTotals[resolvedArena] = (arenaSubTotals[resolvedArena] || 0) + 1;
      if (r.status === 'ACCEPTED') {
        allSolvedSet.add(r.problemId);
        arenaAccTotals[resolvedArena] = (arenaAccTotals[resolvedArena] || 0) + 1;
      }
    }

    let records = arena
      ? allCatalogRecords.filter((r) => (r.arena || problemIndex.get(r.problemId)?.arena) === arena)
      : allCatalogRecords;

    if (track || arena) {
      records = records.filter((r) => allowedIds.has(r.problemId));
    }

    totalSubmissions = records.length;
    for (const r of records) {
      if (r.status === 'ACCEPTED') {
        acceptedCount += 1;
        if (allowedIds.has(r.problemId)) {
          solvedProblemSet.add(r.problemId);
        }
      } else if (r.status === 'WRONG_ANSWER') {
        wrongAnswer += 1;
      } else if (r.status === 'RUNTIME_ERROR') {
        runtimeError += 1;
      } else if (r.status === 'SYNTAX_ERROR') {
        syntaxOnlyError += 1;
      } else if (r.status === 'TIME_LIMIT_EXCEEDED') {
        timeoutError += 1;
      } else if (r.status === 'MEMORY_LIMIT_EXCEEDED') {
        memoryError += 1;
      } else if (r.status === 'ERROR') {
        otherError += 1;
      }
    }
    recent = records.slice(-20).reverse();
  }

  const solvedProblems = Array.from(solvedProblemSet);
  const solvedCount = solvedProblems.length;
  const syntaxErrorCount =
    syntaxOnlyError + otherError + timeoutError + runtimeError + memoryError;

  const totalCatalogProblems = filteredCatalog.length;
  const globalCompletionPct =
    totalCatalogProblems > 0 ? Number(((solvedCount / totalCatalogProblems) * 100).toFixed(1)) : 0;

  const topicStats = {};
  for (const prob of filteredCatalog) {
    const key = prob.topicId;
    if (!topicStats[key]) {
      topicStats[key] = { arena: prob.arena, total: 0, solved: 0, completionPct: 0 };
    }
    topicStats[key].total += 1;
    if (solvedProblemSet.has(prob.id)) {
      topicStats[key].solved += 1;
    }
  }
  for (const key of Object.keys(topicStats)) {
    const stat = topicStats[key];
    stat.completionPct = stat.total > 0 ? Number(((stat.solved / stat.total) * 100).toFixed(1)) : 0;
  }

  const byArena = {};
  for (const a of CODING_ARENAS) {
    const aProblems = catalog.filter((p) => p.arena === a);
    const aSolved = aProblems.filter((p) => allSolvedSet.has(p.id)).length;
    byArena[a] = {
      kind: 'code',
      totalProblems: aProblems.length,
      solvedCount: aSolved,
      completionPct:
        aProblems.length > 0 ? Number(((aSolved / aProblems.length) * 100).toFixed(1)) : 0,
      totalSubmissions: arenaSubTotals[a] || 0,
      acceptedCount: arenaAccTotals[a] || 0,
    };
  }

  const allQuizzes = typeof loadQuizzes === 'function' ? loadQuizzes({ quizKind: 'arena' }) : [];
  const allVideoQuizzes = typeof loadQuizzes === 'function' ? loadQuizzes({ quizKind: 'video' }) : [];
  const allPostQuizzes = typeof loadQuizzes === 'function' ? loadQuizzes({ quizKind: 'post_exercise' }) : [];
  const allTopics = typeof loadTopics === 'function' ? loadTopics() : [];

  const allQuizAttempts = [];
  const rawVideoAttempts = [];
  const rawPostAttempts = [];
  for (const att of combinedQuizAttempts || []) {
    const kind = att.quizKind || 'arena';
    if (kind === 'video') {
      rawVideoAttempts.push(att);
    } else if (kind === 'post_exercise') {
      rawPostAttempts.push(att);
    } else {
      allQuizAttempts.push(att);
    }
  }

  const videoQuizIdSet = new Set(allVideoQuizzes.map((q) => q.id));
  const postQuizIdSet = new Set(allPostQuizzes.map((q) => q.id));
  const videoQuizAttempts = rawVideoAttempts.filter((a) => videoQuizIdSet.has(a.questionId));
  const postExerciseQuizAttempts = rawPostAttempts.filter((a) => postQuizIdSet.has(a.questionId));

  const latestVideoByQ = new Map();
  for (const att of videoQuizAttempts) {
    latestVideoByQ.set(att.questionId, att);
  }
  const latestPostByQ = new Map();
  for (const att of postExerciseQuizAttempts) {
    latestPostByQ.set(att.questionId, att);
  }

  function getArenaFlowStats(arenaId) {
    const topicsForArena = allTopics.filter((t) => t.arena === arenaId);
    const topicIds = new Set(topicsForArena.map((t) => t.id));
    let readingDone = 0;
    let videoDone = 0;
    for (const t of topicsForArena) {
      const mp = moduleProgress[`${arenaId}:${t.id}`];
      if (mp?.readingCompleted) readingDone += 1;
      if (mp?.videoCompleted) videoDone += 1;
    }
    const vQuizzes = allVideoQuizzes.filter(
      (q) => q.arena === arenaId || (!q.arena && topicIds.has(q.topicId))
    );
    const vPassed = vQuizzes.filter((q) => latestVideoByQ.get(q.id)?.isCorrect).length;
    const pQuizzes = allPostQuizzes.filter(
      (q) => q.arena === arenaId || (!q.arena && topicIds.has(q.topicId))
    );
    const pPassed = pQuizzes.filter((q) => latestPostByQ.get(q.id)?.isCorrect).length;

    return {
      modulesTotal: topicsForArena.length,
      readingDone,
      videoDone,
      videoQuizPassed: vPassed,
      videoQuizTotal: vQuizzes.length,
      postQuizPassed: pPassed,
      postQuizTotal: pQuizzes.length,
    };
  }

  for (const a of CODING_ARENAS) {
    Object.assign(byArena[a], getArenaFlowStats(a));
  }

  const latestQuizById = new Map();
  for (const att of allQuizAttempts) {
    latestQuizById.set(att.questionId, att);
  }
  const solvedQuizIds = new Set(
    Array.from(latestQuizById.entries())
      .filter(([, att]) => att.isCorrect)
      .map(([qid]) => qid)
  );

  for (const qa of QUIZ_ARENAS) {
    const qaQuestions = allQuizzes.filter((q) => q.arena === qa);
    const qaQuestionIds = new Set(qaQuestions.map((q) => q.id));
    const qaAttempts = allQuizAttempts.filter((att) => att.arena === qa && qaQuestionIds.has(att.questionId));
    const latestForArena = new Map();
    for (const att of qaAttempts) {
      latestForArena.set(att.questionId, att);
    }
    const answeredCount = latestForArena.size;
    const correctCount = Array.from(latestForArena.values()).filter((a) => a.isCorrect).length;
    byArena[qa] = {
      kind: 'quiz',
      totalQuestions: qaQuestions.length,
      answeredCount,
      correctCount,
      completionPct:
        qaQuestions.length > 0 ? Number(((correctCount / qaQuestions.length) * 100).toFixed(1)) : 0,
      totalAttempts: qaAttempts.length,
      ...getArenaFlowStats(qa),
    };
  }

  const byTrack = {};
  for (const t of CERT_TRACKS) {
    const tProblems = catalog.filter(
      (p) => Array.isArray(p.certTracks) && p.certTracks.includes(t.id)
    );
    const tQuizzes = allQuizzes.filter(
      (q) => Array.isArray(q.certTracks) && q.certTracks.includes(t.id)
    );
    const tSolvedProblems = tProblems.filter((p) => allSolvedSet.has(p.id)).length;
    const tSolvedQuizzes = tQuizzes.filter((q) => solvedQuizIds.has(q.id)).length;
    const tTotal = tProblems.length + tQuizzes.length;
    const tSolved = tSolvedProblems + tSolvedQuizzes;
    byTrack[t.id] = {
      id: t.id,
      name: t.name,
      totalProblems: tProblems.length,
      totalQuizzes: tQuizzes.length,
      totalCount: tTotal,
      solvedCount: tSolved,
      completionPct: tTotal > 0 ? Number(((tSolved / tTotal) * 100).toFixed(1)) : 0,
    };
  }

  return {
    totalSubmissions,
    accepted: acceptedCount,
    acceptedCount,
    solvedCount,
    totalCatalogProblems,
    globalCompletionPct,
    solvedProblems,
    wrongAnswer,
    syntaxError: syntaxErrorCount,
    statusBreakdown: {
      ACCEPTED: acceptedCount,
      WRONG_ANSWER: wrongAnswer,
      RUNTIME_ERROR: runtimeError,
      SYNTAX_ERROR: syntaxOnlyError,
      TIME_LIMIT_EXCEEDED: timeoutError,
      MEMORY_LIMIT_EXCEEDED: memoryError,
    },
    topicStats,
    byArena,
    byTrack,
    moduleProgress,
    videoQuizAttempts,
    postExerciseQuizAttempts,
    history: recent,
    recentSubmissions: recent,
  };
}
