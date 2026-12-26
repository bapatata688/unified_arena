import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  GitCompare,
  Globe,
  HardDrive,
  ShieldAlert,
  Terminal,
  XCircle,
} from 'lucide-react';
import { getSqlDialectLabel } from '../constants/arenas.js';

function formatMemory(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isDataFrameLike(val) {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val.__type__ === 'DataFrame' ||
        (Array.isArray(val.columns) && Array.isArray(val.rows)))
  );
}

function isLoopAntiPatternError(text) {
  if (!text) return false;
  return /iterrows|itertuples|iteritems|axis\s*=\s*1|forbidLoops|row.?iteration|anti-?pattern|bucle/i.test(
    String(text)
  );
}

function SqlTable({ rows }) {
  if (!rows || rows.length === 0) {
    return (
      <div className="p-5 text-xs font-mono text-slate-400 italic">
        (0 filas devueltas / Conjunto vacío)
      </div>
    );
  }
  const columns = Object.keys(rows[0]);
  return (
    <div className="overflow-x-auto select-text">
      <table className="w-full text-xs text-left border-collapse font-mono tabular-nums">
        <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-300 sticky top-0">
          <tr>
            {columns.map((col) => (
              <th key={col} className="px-3 py-2 font-semibold tracking-wider whitespace-nowrap">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/60">
          {rows.map((row, idx) => (
            <tr key={idx} className="hover:bg-slate-900/50 transition-colors">
              {columns.map((col) => {
                const val = row[col];
                return (
                  <td key={col} className="px-3 py-1.5 whitespace-nowrap text-slate-200">
                    {val === null || val === undefined ? (
                      <span className="text-slate-500 italic font-semibold text-[11px]">
                        NULL
                      </span>
                    ) : (
                      String(val)
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PandasDataFrameTable({ title, df, accent = 'sky' }) {
  const columns = df.columns || [];
  const rows = df.rows || [];
  const titleColor = accent === 'emerald' ? 'text-emerald-300' : 'text-rose-300';
  const borderAccent =
    accent === 'emerald' ? 'border-emerald-500/30' : 'border-rose-500/30';

  return (
    <div className={`rounded-xl border ${borderAccent} bg-slate-950 overflow-hidden shadow-sm`}>
      <div
        className={`px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 text-[11px] font-mono font-semibold tabular-nums ${titleColor}`}
      >
        {title} ({rows.length}×{columns.length})
      </div>
      {columns.length === 0 ? (
        <div className="p-3 text-xs font-mono text-slate-400 italic">(DataFrame vacío)</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] text-left border-collapse font-mono tabular-nums">
            <thead className="bg-slate-900/60 text-slate-300 border-b border-slate-800">
              <tr>
                {columns.map((col, idx) => (
                  <th key={idx} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {rows.slice(0, 15).map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-900/40">
                  {columns.map((_, cIdx) => {
                    const val = Array.isArray(row) ? row[cIdx] : row?.[columns[cIdx]];
                    return (
                      <td key={cIdx} className="px-2.5 py-1.5 whitespace-nowrap text-slate-200">
                        {val === null || val === undefined ? (
                          <span className="text-slate-500 italic">NULL</span>
                        ) : (
                          String(val)
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HttpTraceCard({ trace }) {
  if (!trace) return null;
  const method = (trace.method || 'HTTP').toUpperCase();
  const actualStatus = trace.statusCode ?? trace.actualStatus;
  const actualBody =
    trace.responseBody !== undefined ? trace.responseBody : trace.actualJson;

  const allowedStatuses = Array.isArray(trace.expectedStatus)
    ? trace.expectedStatus.map(Number)
    : trace.expectedStatus != null
      ? [Number(trace.expectedStatus)]
      : null;

  const statusMatch =
    allowedStatuses && actualStatus != null
      ? allowedStatuses.includes(Number(actualStatus))
      : null;

  const expectedStatusLabel = Array.isArray(trace.expectedStatus)
    ? trace.expectedStatus.join(' | ')
    : trace.expectedStatus;

  const formatBody = (body) =>
    typeof body === 'string' ? body : JSON.stringify(body, null, 2);

  return (
    <div className="rounded-xl bg-slate-900/80 border border-slate-800/90 p-3.5 font-mono text-xs space-y-2.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-amber-400" />
          {trace.stepIndex != null && (
            <span className="text-[10px] text-slate-400 tabular-nums">#{trace.stepIndex}</span>
          )}
          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
            {method}
          </span>
          <span className="text-slate-100 font-semibold">{trace.path || trace.url || '/'}</span>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
          {trace.expectedStatus != null && (
            <span className="px-2 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-800">
              Expected: {expectedStatusLabel}
            </span>
          )}
          {actualStatus != null && (
            <span
              className={`px-2 py-0.5 rounded border ${
                statusMatch === false || trace.passed === false
                  ? 'bg-rose-950/70 text-rose-300 border-rose-800'
                  : 'bg-sky-950/70 text-sky-300 border-sky-800'
              }`}
            >
              Actual: {actualStatus}
            </span>
          )}
          {trace.passed !== undefined && (
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                trace.passed
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                  : 'bg-rose-950/70 text-rose-300 border-rose-800'
              }`}
            >
              {trace.passed ? 'PASS' : 'FAIL'}
            </span>
          )}
        </div>
      </div>

      {trace.expectedJson !== undefined && (
        <div>
          <span className="text-slate-400 block mb-1 text-[11px]">Expected JSON:</span>
          <pre className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/80 text-emerald-300 overflow-x-auto text-[11px]">
            {formatBody(trace.expectedJson)}
          </pre>
        </div>
      )}
      {actualBody !== undefined && (
        <div>
          <span className="text-slate-400 block mb-1 text-[11px]">Response Body:</span>
          <pre
            className={`p-2.5 rounded-lg bg-slate-950 border border-slate-800/80 overflow-x-auto text-[11px] ${
              trace.passed === false ? 'text-rose-300' : 'text-sky-200'
            }`}
          >
            {formatBody(actualBody)}
          </pre>
        </div>
      )}
      {trace.error && (
        <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-800/60 text-rose-200 whitespace-pre-wrap text-[11px]">
          {trace.error}
        </div>
      )}
    </div>
  );
}

function getVerdictBadge(status) {
  switch (status) {
    case 'ACCEPTED':
      return {
        label: 'ACCEPTED',
        Icon: CheckCircle2,
        container: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
        iconClass: 'text-emerald-400',
      };
    case 'WRONG_ANSWER':
      return {
        label: 'WRONG ANSWER',
        Icon: XCircle,
        container: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
        iconClass: 'text-rose-400',
      };
    case 'SYNTAX_ERROR':
      return {
        label: 'SYNTAX ERROR',
        Icon: AlertTriangle,
        container: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
        iconClass: 'text-amber-400',
      };
    case 'TIME_LIMIT_EXCEEDED':
      return {
        label: 'TIME LIMIT EXCEEDED',
        Icon: Clock,
        container: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
        iconClass: 'text-amber-400',
      };
    default:
      return {
        label: status || 'ERROR',
        Icon: AlertTriangle,
        container: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
        iconClass: 'text-rose-400',
      };
  }
}

export default function ConsoleOutput({
  result,
  loading,
  arena = 'sql',
  lastAction,
  sqlDialect = 'mysql',
}) {
  const [sqlTab, setSqlTab] = useState('output');
  const dialectLabel = getSqlDialectLabel(sqlDialect);

  useEffect(() => {
    if (result) {
      if (result.status === 'ACCEPTED' || !result.diff) {
        setSqlTab('output');
      } else if (result.diff) {
        setSqlTab('diff');
      }
    }
  }, [result]);

  if (loading) {
    const loadingMsg =
      arena === 'sql'
        ? `Ejecutando consulta en ${dialectLabel} sandbox...`
        : arena === 'pandas'
          ? 'Ejecutando pipeline vectorizado Pandas + AST Guard...'
          : arena === 'backend'
            ? 'Ejecutando pruebas ASGI / FastAPI TestClient offline...'
            : 'Ejecutando en sandbox aislado Python 3.12 (tracemalloc + perf_counter)...';

    return (
      <div className="h-full flex items-center justify-center bg-[#060913] text-slate-300">
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-900/70 border border-slate-800">
          <div className="w-4 h-4 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-mono">{loadingMsg}</span>
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-[#060913] text-slate-400 p-6 text-center select-none">
        <div className="w-12 h-12 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center justify-center mb-3 shadow-inner">
          <Terminal className="w-6 h-6 text-slate-500 stroke-[1.5]" />
        </div>
        <p className="text-xs font-medium text-slate-300 mb-2">
          Consola de Ejecución Lista
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <kbd className="kbd-chip">Ctrl+Enter</kbd>
            <span>Run visible tests</span>
          </span>
          <span className="text-slate-600">•</span>
          <span className="inline-flex items-center gap-1">
            <kbd className="kbd-chip">Ctrl+Shift+Enter</kbd>
            <span>Submit &amp; save telemetry</span>
          </span>
        </div>
      </div>
    );
  }

  const isSqlResult =
    arena === 'sql' ||
    Array.isArray(result.output) ||
    Array.isArray(result.expected) ||
    (result.diff && typeof result.diff === 'object' && !Array.isArray(result.diff));

  const verdict = getVerdictBadge(result.status);
  const VerdictIcon = verdict.Icon;

  // SQL Console Layout
  if (isSqlResult) {
    return (
      <div className="h-full flex flex-col bg-[#060913]">
        <div className="min-h-11 px-4 py-1.5 bg-slate-900/90 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 select-none shrink-0">
          <div className="flex items-center gap-2.5">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold ${verdict.container}`}
            >
              <VerdictIcon className={`w-3.5 h-3.5 ${verdict.iconClass}`} />
              <span>{verdict.label}</span>
            </div>

            {lastAction && (
              <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300 font-mono">
                {lastAction}
              </span>
            )}

            <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[11px] text-sky-300 font-mono tabular-nums">
              <Clock className="w-3 h-3" />
              <span>{result.executionTimeMs ?? 0} ms</span>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="SQL Output Views"
            className="flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sqlTab === 'output'}
              onClick={() => setSqlTab('output')}
              className={`text-xs px-2.5 py-1 rounded-md font-medium tabular-nums transition cursor-pointer ${
                sqlTab === 'output'
                  ? 'bg-slate-800 text-slate-100 font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tu Resultado ({result.output?.length || 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sqlTab === 'expected'}
              onClick={() => setSqlTab('expected')}
              className={`text-xs px-2.5 py-1 rounded-md font-medium tabular-nums transition cursor-pointer ${
                sqlTab === 'expected'
                  ? 'bg-slate-800 text-slate-100 font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Esperado ({result.expected?.length || 0})
            </button>
            {result.diff && (
              <button
                type="button"
                role="tab"
                aria-selected={sqlTab === 'diff'}
                onClick={() => setSqlTab('diff')}
                className={`text-xs px-2.5 py-1 rounded-md font-medium transition flex items-center gap-1 cursor-pointer ${
                  sqlTab === 'diff'
                    ? 'bg-rose-950/80 text-rose-200 font-semibold border border-rose-700/70'
                    : 'text-rose-400 hover:text-rose-300'
                }`}
              >
                <GitCompare className="w-3 h-3" />
                <span>Diff</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto select-text">
          {result.status === 'SYNTAX_ERROR' ||
          result.status === 'ERROR' ||
          result.status === 'TIME_LIMIT_EXCEEDED' ? (
            <div className="p-4">
              <div className="rounded-xl bg-rose-950/35 border border-rose-900/60 p-4">
                <div className="flex items-center gap-2 text-rose-300 text-xs font-bold mb-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  <span>Error de Consulta en {dialectLabel}</span>
                </div>
                <pre className="text-xs font-mono text-rose-200 whitespace-pre-wrap leading-relaxed">
                  {result.error}
                </pre>
              </div>
            </div>
          ) : (
            <>
              {sqlTab === 'output' && <SqlTable rows={result.output} />}
              {sqlTab === 'expected' && <SqlTable rows={result.expected} />}
              {sqlTab === 'diff' && result.diff && (
                <div className="p-4 space-y-3 font-mono text-xs">
                  {result.diff.columnOrderMismatch && (
                    <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-900/60 text-rose-200">
                      <span className="font-bold block mb-1">
                        Discrepancia en Orden de Proyección de Columnas:
                      </span>
                      <div>Columnas obtenidas: [{result.diff.actualColumns.join(', ')}]</div>
                      <div>Columnas esperadas: [{result.diff.expectedColumns.join(', ')}]</div>
                    </div>
                  )}
                  {result.diff.columnMismatch && (
                    <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-900/60 text-rose-200">
                      <span className="font-bold block mb-1">
                        Discrepancia en Nombres de Columnas:
                      </span>
                      <div>Obtenidas: [{result.diff.actualColumns.join(', ')}]</div>
                      <div>Esperadas: [{result.diff.expectedColumns.join(', ')}]</div>
                    </div>
                  )}
                  {result.diff.rowCountMismatch && (
                    <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-900/60 text-amber-200 tabular-nums">
                      <span className="font-bold block mb-1">
                        Discrepancia en Cantidad de Filas:
                      </span>
                      <div>Filas devueltas: {result.diff.actualRowCount}</div>
                      <div>Filas requeridas: {result.diff.expectedRowCount}</div>
                    </div>
                  )}
                  {result.diff.sampleMismatches?.length > 0 && (
                    <div className="space-y-2">
                      <span className="font-bold text-slate-200 block">
                        Diferencias Muestra en Datos:
                      </span>
                      {result.diff.sampleMismatches.map((m, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-xs space-y-1"
                        >
                          <div className="text-slate-400 font-semibold tabular-nums">
                            [Fila #{m.index + 1}]
                          </div>
                          <div className="text-rose-300">- Obtenido: {JSON.stringify(m.actual)}</div>
                          <div className="text-emerald-300">
                            + Esperado: {JSON.stringify(m.expected)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // Python Arenas Console Layout (DSA, Pandas, Backend / FastAPI)
  const failed = result.failedTestCase;
  const failedId = failed?.testId ?? failed?.id;
  const loopWarning =
    arena === 'pandas' &&
    (isLoopAntiPatternError(result.error) || isLoopAntiPatternError(failed?.diff));

  const httpTraces = Array.isArray(result.httpTrace)
    ? result.httpTrace
    : failed &&
        (failed.method ||
          failed.statusCode != null ||
          failed.actualStatus != null ||
          failed.expectedStatus != null)
      ? [failed]
      : [];

  return (
    <div className="h-full flex flex-col bg-[#060913]">
      {/* Sticky Verdict Header */}
      <div className="min-h-11 px-4 py-1.5 bg-slate-900/90 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold ${verdict.container}`}
          >
            <VerdictIcon className={`w-3.5 h-3.5 ${verdict.iconClass}`} />
            <span>{verdict.label}</span>
          </div>
          {result.totalTests != null && (
            <span className="text-slate-300 font-mono text-xs tabular-nums">
              {result.passedTests ?? 0}/{result.totalTests} tests
            </span>
          )}
          {lastAction && (
            <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300 font-mono">
              {lastAction}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-sky-300">
            <Clock className="w-3 h-3" />
            {result.executionTimeMs ?? 0} ms
          </span>
          {result.peakMemoryBytes != null && (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-purple-300">
              <HardDrive className="w-3 h-3" />
              {formatMemory(result.peakMemoryBytes)}
            </span>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs select-text">
        {/* Pandas AST Loop Anti-Pattern Banner */}
        {loopWarning && (
          <div className="rounded-xl bg-amber-950/40 border border-amber-500/40 p-3.5 flex items-start gap-2.5 text-amber-200">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold text-amber-300">
                AST Vectorization Guard: Bucle por Fila Prohibido
              </div>
              <div className="text-[11px] text-amber-200/90 leading-relaxed">
                Reemplaza `.iterrows()`, `.itertuples()`, `.apply(..., axis=1)` o bucles sobre
                filas por operaciones vectorizadas de Pandas/NumPy (`np.select`,
                `groupby().transform()`, máscaras booleanas).
              </div>
            </div>
          </div>
        )}

        {/* HTTP Trace Cards (Backend / FastAPI) */}
        {httpTraces.length > 0 && (
          <div className="space-y-2.5">
            {httpTraces.map((trace, idx) => (
              <HttpTraceCard key={idx} trace={trace} />
            ))}
          </div>
        )}

        {/* Failed Test Case Details */}
        {failed && (
          <div className="rounded-xl bg-rose-950/25 border border-rose-500/35 p-3.5 font-mono space-y-2.5">
            <div className="text-rose-300 font-semibold flex items-center gap-1.5 tabular-nums">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Caso fallido {failedId != null ? `#${failedId}` : ''}</span>
            </div>

            {failed.input !== undefined && (
              <div className="break-all bg-slate-950/80 px-2.5 py-2 rounded-lg border border-slate-800/80">
                <span className="text-slate-400">Input: </span>
                <span className="text-slate-200">{JSON.stringify(failed.input)}</span>
              </div>
            )}

            {/* DataFrame visual diff when expected/actual are DataFrames */}
            {isDataFrameLike(failed.expected) || isDataFrameLike(failed.actual) ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 pt-1">
                {isDataFrameLike(failed.actual) && (
                  <PandasDataFrameTable
                    title="Actual DataFrame"
                    df={failed.actual}
                    accent="rose"
                  />
                )}
                {isDataFrameLike(failed.expected) && (
                  <PandasDataFrameTable
                    title="Expected DataFrame"
                    df={failed.expected}
                    accent="emerald"
                  />
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                {failed.expected !== undefined && (
                  <div className="break-all bg-slate-950/80 px-2.5 py-2 rounded-lg border border-emerald-900/40">
                    <span className="text-slate-400">Expected: </span>
                    <span className="text-emerald-300">{JSON.stringify(failed.expected)}</span>
                  </div>
                )}
                {failed.actual !== undefined && (
                  <div className="break-all bg-slate-950/80 px-2.5 py-2 rounded-lg border border-rose-900/40">
                    <span className="text-slate-400">Actual: </span>
                    <span className="text-rose-300">{JSON.stringify(failed.actual)}</span>
                  </div>
                )}
              </div>
            )}

            {(failed.diffMessage || failed.diff) && (
              <pre className="mt-1 p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-rose-200 whitespace-pre-wrap overflow-x-auto text-[11px]">
                {failed.diffMessage ||
                  (typeof failed.diff === 'string'
                    ? failed.diff
                    : JSON.stringify(failed.diff, null, 2))}
              </pre>
            )}
          </div>
        )}

        {/* Standalone Error & Stack Trace */}
        {result.error && !failed && (
          <div className="rounded-xl bg-rose-950/30 border border-rose-500/35 p-3.5 font-mono text-rose-200 whitespace-pre-wrap">
            {result.error}
            {result.stackTrace && (
              <pre className="mt-2 text-[11px] text-rose-300/80 overflow-x-auto">
                {result.stackTrace}
              </pre>
            )}
          </div>
        )}

        {/* Captured Stdout */}
        {result.userStdout && (
          <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-1.5 font-mono">
              Stdout (print)
            </div>
            <pre className="font-mono text-slate-200 whitespace-pre-wrap overflow-x-auto">
              {result.userStdout}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
