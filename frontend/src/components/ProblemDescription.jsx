import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Globe,
  Lightbulb,
  NotebookPen,
  Save,
  Server,
  Table2,
  Zap,
} from 'lucide-react';
import {
  ARENA_MAP,
  TRACK_LABEL_MAP,
  getDifficultyBadgeClass,
  getSqlDialectLabel,
} from '../constants/arenas.js';

function isDataFrameObj(val) {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val.__type__ === 'DataFrame' ||
        (Array.isArray(val.columns) && Array.isArray(val.rows)))
  );
}

function isSeriesObj(val) {
  return Boolean(
    val &&
      typeof val === 'object' &&
      val.__type__ === 'Series' &&
      Array.isArray(val.values)
  );
}

function DataFramePreview({ label, df }) {
  const columns = df.columns || [];
  const rows = df.rows || [];
  const dtypes = df.dtypes || {};

  return (
    <div className="rounded-lg border border-slate-800/90 bg-slate-950/90 overflow-hidden shadow-sm">
      <div className="px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-[11px] font-mono">
        <span className="text-sky-300 font-semibold flex items-center gap-1.5">
          <Table2 className="w-3.5 h-3.5" />
          <span className="tabular-nums">
            {label} ({rows.length}×{columns.length})
          </span>
        </span>
        {Object.keys(dtypes).length > 0 && (
          <span className="text-slate-400 truncate max-w-[60%]">
            {Object.entries(dtypes)
              .map(([k, v]) => `${k}:${v}`)
              .join(', ')}
          </span>
        )}
      </div>
      {columns.length === 0 ? (
        <div className="p-3 text-[11px] font-mono text-slate-400 italic">
          (DataFrame vacío — 0 columnas)
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] text-left border-collapse font-mono tabular-nums">
            <thead className="bg-slate-900/75 text-slate-300 border-b border-slate-800">
              <tr>
                {columns.map((col, idx) => (
                  <th key={idx} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-2.5 py-2 text-slate-400 italic text-center"
                  >
                    (0 filas)
                  </td>
                </tr>
              ) : (
                rows.slice(0, 12).map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-900/50 transition-colors">
                    {columns.map((_, cIdx) => {
                      const cell = Array.isArray(row) ? row[cIdx] : row?.[columns[cIdx]];
                      return (
                        <td key={cIdx} className="px-2.5 py-1.5 whitespace-nowrap text-slate-200">
                          {cell === null || cell === undefined ? (
                            <span className="text-slate-500 italic">NULL</span>
                          ) : (
                            String(cell)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {rows.length > 12 && (
            <div className="px-2.5 py-1 text-[10px] font-mono text-slate-400 bg-slate-900/50 border-t border-slate-800 tabular-nums">
              ... +{rows.length - 12} filas más
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SeriesPreview({ label, series }) {
  return (
    <div className="rounded-lg border border-slate-800/90 bg-slate-950/90 p-3 font-mono text-[11px]">
      <div className="text-sky-300 font-semibold mb-1">
        {label}: Series(name={JSON.stringify(series.name ?? null)}, dtype={series.dtype || 'auto'})
      </div>
      <div className="text-slate-200 break-all">{JSON.stringify(series.values)}</div>
    </div>
  );
}

function HttpStepPreview({ step, idx }) {
  const method = (step.method || 'GET').toUpperCase();
  const methodColors = {
    GET: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    POST: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    PUT: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    PATCH: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    DELETE: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  };

  return (
    <div className="rounded-lg border border-slate-800/90 bg-slate-950/85 p-3 space-y-1.5 font-mono text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {idx != null && (
            <span className="text-slate-400 tabular-nums">Paso {idx + 1}</span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
              methodColors[method] || 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            {method}
          </span>
          <span className="text-slate-100">{step.path}</span>
        </div>
        {step.expectedStatus != null && (
          <span className="text-emerald-300 bg-emerald-950/60 border border-emerald-800/70 px-2 py-0.5 rounded text-[10px] tabular-nums">
            Expect HTTP {step.expectedStatus}
          </span>
        )}
      </div>

      {step.params && Object.keys(step.params).length > 0 && (
        <div className="text-slate-300">
          <span className="text-slate-400">Query Params: </span>
          {JSON.stringify(step.params)}
        </div>
      )}
      {step.headers && Object.keys(step.headers).length > 0 && (
        <div className="text-slate-300">
          <span className="text-slate-400">Headers: </span>
          {JSON.stringify(step.headers)}
        </div>
      )}
      {step.json !== undefined && (
        <div className="text-sky-200 break-all">
          <span className="text-slate-400">Body JSON: </span>
          {JSON.stringify(step.json)}
        </div>
      )}
      {step.expectedJson !== undefined && (
        <div className="text-emerald-300 break-all">
          <span className="text-slate-400">Expected JSON: </span>
          {JSON.stringify(step.expectedJson)}
        </div>
      )}
      {step.expectedSubset !== undefined && (
        <div className="text-emerald-300 break-all">
          <span className="text-slate-400">Expected Subset: </span>
          {JSON.stringify(step.expectedSubset)}
        </div>
      )}
    </div>
  );
}

export default function ProblemDescription({
  problem,
  isSolved,
  sqlDialect = 'mysql',
  patternNote = '',
  insightNote = '',
  onPatternNoteChange,
  onInsightNoteChange,
  onSaveNotesNow,
  noteSyncState = 'idle',
  isVisitorReadOnly = false,
}) {
  const [showDML, setShowDML] = useState(true);
  const [openHints, setOpenHints] = useState(false);
  const [openNotes, setOpenNotes] = useState(false);
  const [showMockSpec, setShowMockSpec] = useState(true);
  const dialectLabel = getSqlDialectLabel(sqlDialect);

  if (!problem) {
    return (
      <div className="p-8 text-center text-slate-400 text-sm">
        Cargando especificación del ejercicio...
      </div>
    );
  }

  const arenaInfo = ARENA_MAP[problem.arena] || ARENA_MAP.sql;

  return (
    <div className="h-full overflow-y-auto px-5 sm:px-6 py-5 sm:py-6 text-slate-200 space-y-6">
      {/* Elevated Problem Header Card */}
      <div className="surface-card rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs px-2.5 py-0.5 rounded-md border font-semibold ${getDifficultyBadgeClass(
                problem.difficulty
              )}`}
            >
              {problem.difficulty}
            </span>
            <span
              className={`text-[11px] px-2.5 py-0.5 rounded-md border font-mono ${arenaInfo.badgeClass}`}
            >
              {arenaInfo.label}
            </span>
            <span className="text-[11px] text-slate-400 font-mono bg-slate-950/70 px-2 py-0.5 rounded border border-slate-800">
              ID: {problem.id}
            </span>
          </div>

          {isSolved && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Resuelto</span>
            </span>
          )}
        </div>

        <h1 className="text-lg sm:text-xl font-bold text-slate-50 tracking-tight leading-snug">
          {problem.title}
        </h1>

        <div className="flex flex-wrap items-center gap-1.5">
          {problem.codec && (
            <span className="text-[11px] font-mono text-slate-300 bg-slate-950/80 px-2 py-0.5 rounded border border-slate-800">
              codec: {problem.codec}
            </span>
          )}
          {problem.isInPlace && (
            <span className="text-[11px] font-mono text-purple-300 bg-purple-500/15 px-2 py-0.5 rounded border border-purple-500/30">
              in-place
            </span>
          )}
          {problem.forbidLoops && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-300 bg-sky-500/15 px-2 py-0.5 rounded border border-sky-500/30">
              <Zap className="w-3 h-3" />
              vectorized-only (no row loops)
            </span>
          )}
          {problem.executionMode && (
            <span className="text-[11px] font-mono text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
              mode: {problem.executionMode}
            </span>
          )}

          {Array.isArray(problem.certTracks) &&
            problem.certTracks.map((trackId) => (
              <span
                key={trackId}
                className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-950/80 text-slate-300 border border-slate-800"
              >
                {TRACK_LABEL_MAP[trackId] || trackId}
              </span>
            ))}
        </div>
      </div>

      {/* Markdown Problem Description */}
      <div className="prose prose-invert max-w-none text-slate-200 text-[14px] leading-[1.65] space-y-4">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h3: ({ children }) => (
              <h3 className="text-sm font-bold text-slate-100 mt-5 mb-2 flex items-center gap-2">
                <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>{children}</span>
              </h3>
            ),
            p: ({ children }) => (
              <p className="text-slate-200 text-[14px] leading-[1.65] mb-3">{children}</p>
            ),
            ul: ({ children }) => (
              <ul className="list-disc list-inside space-y-1.5 my-2.5 text-[14px] text-slate-200 pl-1">
                {children}
              </ul>
            ),
            ol: ({ children }) => (
              <ol className="list-decimal list-inside space-y-1.5 my-2.5 text-[14px] text-slate-200 pl-1">
                {children}
              </ol>
            ),
            table: ({ children }) => (
              <div className="overflow-x-auto my-4 rounded-xl border border-slate-800/90 bg-slate-900/60 shadow-sm">
                <table className="w-full text-xs text-left border-collapse tabular-nums">
                  {children}
                </table>
              </div>
            ),
            thead: ({ children }) => (
              <thead className="bg-slate-800/80 text-slate-200 uppercase tracking-wider font-mono text-[11px] border-b border-slate-700">
                {children}
              </thead>
            ),
            tbody: ({ children }) => (
              <tbody className="divide-y divide-slate-800/60 font-mono text-xs">
                {children}
              </tbody>
            ),
            tr: ({ children }) => (
              <tr className="hover:bg-slate-800/40 transition-colors">{children}</tr>
            ),
            th: ({ children }) => (
              <th className="px-3 py-2 font-semibold text-slate-200">{children}</th>
            ),
            td: ({ children }) => (
              <td className="px-3 py-2 text-slate-200">{children}</td>
            ),
            pre: ({ children }) => <>{children}</>,
            code: ({ className, children }) => {
              const isBlock = Boolean(className) || String(children).includes('\n');
              if (!isBlock) {
                return (
                  <code className="bg-slate-800/90 text-indigo-300 px-1.5 py-0.5 rounded text-xs font-mono border border-slate-700/60">
                    {children}
                  </code>
                );
              }
              return (
                <pre className="p-3.5 my-3 text-xs font-mono bg-slate-950/90 text-slate-100 rounded-xl border border-slate-800 overflow-x-auto leading-relaxed">
                  <code>{children}</code>
                </pre>
              );
            },
          }}
        >
          {problem.description || ''}
        </ReactMarkdown>
      </div>

      {/* SQL Schema / DDL Accordion */}
      {(problem.schemaDDL || problem.seedDML) && (
        <div className="pt-4 border-t border-slate-800/90">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
              <Database className="w-4 h-4" />
              <span>DDL de Creación y Datos Semilla ({dialectLabel} Sandbox)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowDML((v) => !v)}
              aria-expanded={showDML}
              className="flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-slate-100 transition px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:bg-slate-800 cursor-pointer"
            >
              {showDML ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>{showDML ? 'Ocultar DDL' : 'Mostrar DDL'}</span>
            </button>
          </div>

          {showDML && (
            <div className="mt-2 space-y-3">
              {problem.schemaDDL && (
                <div className="rounded-xl border border-slate-800/90 bg-slate-950/90 p-3.5 shadow-sm">
                  <span className="text-[11px] font-mono text-indigo-300 font-semibold block mb-1.5">
                    Schema DDL:
                  </span>
                  <pre className="text-xs font-mono text-slate-200 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                    {problem.schemaDDL.trim()}
                  </pre>
                </div>
              )}
              {problem.seedDML && (
                <div className="rounded-xl border border-slate-800/90 bg-slate-950/90 p-3.5 shadow-sm">
                  <span className="text-[11px] font-mono text-teal-300 font-semibold block mb-1.5">
                    Seed DML:
                  </span>
                  <pre className="text-xs font-mono text-slate-200 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                    {problem.seedDML.trim()}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Backend Mock API Spec Viewer (Pillar A rest_client) */}
      {problem.mockApiSpec && (
        <div className="pt-4 border-t border-slate-800/90 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <Globe className="w-4 h-4" />
              <span>Mock API Contract (Offline ASGI — http://mockapi.local)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowMockSpec((v) => !v)}
              aria-expanded={showMockSpec}
              className="flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-slate-100 px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:bg-slate-800 transition cursor-pointer"
            >
              {showMockSpec ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>{showMockSpec ? 'Ocultar Contract' : 'Ver Contract'}</span>
            </button>
          </div>

          {showMockSpec && (
            <div className="rounded-xl border border-amber-500/30 bg-slate-900/85 p-3.5 space-y-2.5 text-xs font-mono shadow-sm">
              <div className="flex items-center gap-2 text-amber-200 font-semibold">
                <Server className="w-3.5 h-3.5" />
                <span>Base URL: http://mockapi.local</span>
              </div>
              {Array.isArray(problem.mockApiSpec.routes) && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider">
                    Endpoints Disponibles:
                  </div>
                  {problem.mockApiSpec.routes.map((route, i) => (
                    <div
                      key={i}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="text-sky-300 font-semibold">
                        {(route.method || 'GET').toUpperCase()} {route.path}
                      </span>
                      {route.description && (
                        <span className="text-slate-400 text-[11px]">{route.description}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {!Array.isArray(problem.mockApiSpec.routes) && (
                <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-200 overflow-x-auto max-h-56">
                  {JSON.stringify(problem.mockApiSpec, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* Visible Test Cases (DSA, Pandas, Backend) */}
      {Array.isArray(problem.visibleTestCases) && problem.visibleTestCases.length > 0 && (
        <div className="pt-4 border-t border-slate-800/90 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 tabular-nums">
            Casos de Prueba Visibles ({problem.visibleTestCases.length})
          </h3>

          {problem.visibleTestCases.map((tc, idx) => {
            const isMultiStepHttp = Array.isArray(tc.steps);
            const isSingleHttp = Boolean(tc.method && tc.path);

            return (
              <div
                key={tc.id ?? idx}
                className="rounded-xl bg-slate-900/75 border border-slate-800/90 p-3.5 text-xs space-y-2.5 shadow-sm"
              >
                <div className="flex items-center justify-between font-mono text-slate-300">
                  <span className="font-semibold tabular-nums">Caso #{idx + 1}</span>
                  {tc.description && (
                    <span className="text-[11px] text-slate-400 truncate max-w-[70%]">
                      {tc.description}
                    </span>
                  )}
                </div>

                {isMultiStepHttp ? (
                  <div className="space-y-2">
                    {tc.steps.map((step, sIdx) => (
                      <HttpStepPreview key={sIdx} step={step} idx={sIdx} />
                    ))}
                  </div>
                ) : isSingleHttp ? (
                  <HttpStepPreview step={tc} />
                ) : (
                  <div className="space-y-2 font-mono">
                    {tc.input !== undefined && (
                      <div className="space-y-1.5">
                        {typeof tc.input === 'object' &&
                        tc.input !== null &&
                        !Array.isArray(tc.input) &&
                        Object.values(tc.input).some(
                          (v) => isDataFrameObj(v) || isSeriesObj(v)
                        ) ? (
                          Object.entries(tc.input).map(([argName, argVal]) => {
                            if (isDataFrameObj(argVal)) {
                              return (
                                <DataFramePreview
                                  key={argName}
                                  label={`Input: ${argName}`}
                                  df={argVal}
                                />
                              );
                            }
                            if (isSeriesObj(argVal)) {
                              return (
                                <SeriesPreview
                                  key={argName}
                                  label={`Input: ${argName}`}
                                  series={argVal}
                                />
                              );
                            }
                            return (
                              <div key={argName} className="text-slate-200 break-all">
                                <span className="text-sky-400">{argName}: </span>
                                {JSON.stringify(argVal)}
                              </div>
                            );
                          })
                        ) : (
                          <div className="break-all bg-slate-950/80 px-2.5 py-2 rounded-lg border border-slate-800/80">
                            <span className="text-sky-400">Input: </span>
                            <span className="text-slate-200">{JSON.stringify(tc.input)}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {tc.expected !== undefined && (
                      <div>
                        {isDataFrameObj(tc.expected) ? (
                          <DataFramePreview label="Expected Output" df={tc.expected} />
                        ) : isSeriesObj(tc.expected) ? (
                          <SeriesPreview label="Expected Output" series={tc.expected} />
                        ) : (
                          <div className="break-all bg-slate-950/80 px-2.5 py-2 rounded-lg border border-slate-800/80">
                            <span className="text-emerald-400">Expected: </span>
                            <span className="text-slate-200">{JSON.stringify(tc.expected)}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Collapsible Problem Notes (Patrón & Insight clave for Bitácora) */}
      <div className="border border-slate-800/90 rounded-xl bg-slate-900/60 overflow-hidden shadow-sm">
        <button
          type="button"
          onClick={() => setOpenNotes((v) => !v)}
          aria-expanded={openNotes}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-teal-300 hover:bg-slate-800/50 transition cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <NotebookPen className="w-4 h-4" />
            <span>Notas de Bitácora (Patrón &amp; Insight clave)</span>
            {(patternNote || insightNote) && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-teal-950/70 border border-teal-700/50 text-teal-300">
                Con notas
              </span>
            )}
          </span>
          <span className="flex items-center gap-2">
            {noteSyncState === 'dirty' && (
              <span className="text-[10px] font-mono text-amber-300">Sin guardar</span>
            )}
            {noteSyncState === 'saving' && (
              <span className="text-[10px] font-mono text-sky-300">Sincronizando...</span>
            )}
            {noteSyncState === 'saved' && (
              <span className="text-[10px] font-mono text-emerald-400">Sincronizado</span>
            )}
            {openNotes ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </span>
        </button>

        {openNotes && (
          <div className="px-4 pb-4 pt-3 border-t border-slate-800 space-y-3 text-xs bg-slate-950/40">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                Patrón
              </label>
              <input
                type="text"
                value={patternNote}
                onChange={(e) => onPatternNoteChange?.(e.target.value)}
                placeholder="Ej. Anti-Join con NOT EXISTS / Two Pointers / Window LAG"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-teal-400 transition"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                Insight clave
              </label>
              <textarea
                rows={2}
                value={insightNote}
                onChange={(e) => onInsightNoteChange?.(e.target.value)}
                placeholder="Ej. NOT IN falla si hay NULLs por lógica trivalente (3VL); usar NOT EXISTS o LEFT JOIN IS NULL."
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-teal-400 resize-y transition"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] text-slate-400">
                {isVisitorReadOnly
                  ? 'Guardado en localStorage (desbloquea Owner Key para persistir en Neon DB).'
                  : 'Auto-sync cada 30s cuando hay cambios o al enviar solución.'}
              </span>
              {onSaveNotesNow && (
                <button
                  type="button"
                  onClick={onSaveNotesNow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600/20 hover:bg-teal-600/35 text-teal-200 border border-teal-500/40 text-[11px] font-semibold cursor-pointer transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar nota</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Progressive Hints */}
      {Array.isArray(problem.hints) && problem.hints.length > 0 && (
        <div className="border border-slate-800/90 rounded-xl bg-slate-900/60 overflow-hidden shadow-sm">
          <button
            type="button"
            onClick={() => setOpenHints((v) => !v)}
            aria-expanded={openHints}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-amber-300 hover:bg-slate-800/50 transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Lightbulb className="w-4 h-4" />
              <span className="tabular-nums">
                Pistas Progresivas ({problem.hints.length})
              </span>
            </span>
            {openHints ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>
          {openHints && (
            <ul className="px-4 pb-3.5 space-y-2 text-xs text-slate-200 list-disc list-inside border-t border-slate-800 pt-3 bg-slate-950/40 leading-relaxed">
              {problem.hints.map((hint, i) => (
                <li key={i}>{hint}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
