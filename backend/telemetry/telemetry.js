import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CERT_TRACKS, loadProblems } from '../curriculum/loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const ARENAS = ['sql', 'dsa', 'pandas', 'backend'];

export function resolveTelemetryBaseDir(baseDir) {
  return (
    baseDir ||
    process.env.UNIFIED_TELEMETRY_DIR ||
    process.env.SQL_TELEMETRY_DIR ||
    REPO_ROOT
  );
}

export function getTelemetryPaths(baseDir, arena = 'dsa') {
  const resolvedBase = resolveTelemetryBaseDir(baseDir);
  const safeArena = ARENAS.includes(arena) ? arena : 'dsa';
  return {
    progressTxtPath: path.join(resolvedBase, `${safeArena}_progress.txt`),
    submissionsJsonlPath: path.join(resolvedBase, 'logs', `${safeArena}_submissions.jsonl`),
  };
}

function inferArena(record) {
  if (record.arena && ARENAS.includes(record.arena)) return record.arena;
  if (typeof record.query === 'string' && !record.code) return 'sql';
  return 'dsa';
}

export function logSubmission(record, baseDir) {
  const arena = inferArena(record);
  const { progressTxtPath, submissionsJsonlPath } = getTelemetryPaths(baseDir, arena);
  fs.mkdirSync(path.dirname(submissionsJsonlPath), { recursive: true });
  fs.mkdirSync(path.dirname(progressTxtPath), { recursive: true });

  if (arena === 'sql') {
    const timestamp = record.timestamp || new Date().toISOString().replace('T', ' ').substring(0, 19);
    const statusLabel = record.status || 'ERROR';
    const sqlText = String(record.query || record.code || '').trim();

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

    const jsonRecord = {
      timestamp,
      arena: 'sql',
      problemId: record.problemId,
      problemTitle: record.problemTitle || '',
      status: statusLabel,
      executionTimeMs: record.executionTimeMs ?? 0,
      query: record.query || record.code || '',
      error: record.error || null,
      diff: record.diff || null,
    };
    fs.appendFileSync(submissionsJsonlPath, JSON.stringify(jsonRecord) + '\n', 'utf8');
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
  return entry;
}

export function readAllSubmissions(baseDir, arena) {
  const targetArenas = arena && ARENAS.includes(arena) ? [arena] : ARENAS;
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

export function getTelemetrySummary(catalogArg, baseDirArg, options = {}) {
  let catalog = catalogArg;
  let baseDir = baseDirArg;
  if (typeof catalogArg === 'string') {
    baseDir = catalogArg;
    catalog = loadProblems();
  } else if (!Array.isArray(catalogArg)) {
    catalog = loadProblems();
  }

  const { arena, track } = options || {};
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

  let records = readAllSubmissions(baseDir, arena);
  if (track) {
    const allowedIds = new Set(filteredCatalog.map((p) => p.id));
    records = records.filter((r) => allowedIds.has(r.problemId));
  }

  const totalSubmissions = records.length;
  const acceptedRecords = records.filter((r) => r.status === 'ACCEPTED');
  const solvedProblemSet = new Set(acceptedRecords.map((r) => r.problemId));
  const solvedProblems = Array.from(solvedProblemSet);
  const solvedCount = solvedProblems.length;

  const wrongAnswer = records.filter((r) => r.status === 'WRONG_ANSWER').length;
  const runtimeError = records.filter((r) => r.status === 'RUNTIME_ERROR').length;
  const syntaxErrorCount = records.filter(
    (r) =>
      r.status === 'SYNTAX_ERROR' ||
      r.status === 'ERROR' ||
      r.status === 'TIME_LIMIT_EXCEEDED' ||
      r.status === 'RUNTIME_ERROR' ||
      r.status === 'MEMORY_LIMIT_EXCEEDED'
  ).length;
  const timeoutError = records.filter((r) => r.status === 'TIME_LIMIT_EXCEEDED').length;
  const memoryError = records.filter((r) => r.status === 'MEMORY_LIMIT_EXCEEDED').length;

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

  // Per-arena summary across full catalog + full logs
  const allRecords = readAllSubmissions(baseDir);
  const allSolvedSet = new Set(
    allRecords.filter((r) => r.status === 'ACCEPTED').map((r) => r.problemId)
  );

  const byArena = {};
  for (const a of ARENAS) {
    const aProblems = catalog.filter((p) => p.arena === a);
    const aSolved = aProblems.filter((p) => allSolvedSet.has(p.id)).length;
    const aSubmissions = allRecords.filter((r) => (r.arena || problemIndex.get(r.problemId)?.arena) === a);
    byArena[a] = {
      totalProblems: aProblems.length,
      solvedCount: aSolved,
      completionPct: aProblems.length > 0 ? Number(((aSolved / aProblems.length) * 100).toFixed(1)) : 0,
      totalSubmissions: aSubmissions.length,
      acceptedCount: aSubmissions.filter((r) => r.status === 'ACCEPTED').length,
    };
  }

  const byTrack = {};
  for (const t of CERT_TRACKS) {
    const tProblems = catalog.filter(
      (p) => Array.isArray(p.certTracks) && p.certTracks.includes(t.id)
    );
    const tSolved = tProblems.filter((p) => allSolvedSet.has(p.id)).length;
    byTrack[t.id] = {
      id: t.id,
      name: t.name,
      totalProblems: tProblems.length,
      solvedCount: tSolved,
      completionPct: tProblems.length > 0 ? Number(((tSolved / tProblems.length) * 100).toFixed(1)) : 0,
    };
  }

  const recent = records.slice(-20).reverse();

  return {
    totalSubmissions,
    accepted: acceptedRecords.length,
    acceptedCount: acceptedRecords.length,
    solvedCount,
    totalCatalogProblems,
    globalCompletionPct,
    solvedProblems,
    wrongAnswer,
    syntaxError: syntaxErrorCount,
    statusBreakdown: {
      ACCEPTED: acceptedRecords.length,
      WRONG_ANSWER: wrongAnswer,
      RUNTIME_ERROR: runtimeError,
      SYNTAX_ERROR: records.filter((r) => r.status === 'SYNTAX_ERROR').length,
      TIME_LIMIT_EXCEEDED: timeoutError,
      MEMORY_LIMIT_EXCEEDED: memoryError,
    },
    topicStats,
    byArena,
    byTrack,
    history: recent,
    recentSubmissions: recent,
  };
}
