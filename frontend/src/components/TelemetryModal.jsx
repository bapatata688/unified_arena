import { useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Layers,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ARENA_MAP, TRACK_LABEL_MAP } from '../constants/arenas.js';
import { apiFetch } from '../lib/api.js';

function normalizeBreakdownEntries(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => [item.id || item.arena || item.track, item]);
  }
  return Object.entries(raw);
}

export default function TelemetryModal({
  isOpen,
  onClose,
  telemetry,
  topics,
  writeProtected = false,
  ownerUnlocked = false,
  sqlDialect = 'mysql',
}) {
  const [exportStatus, setExportStatus] = useState(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const topicMap = Object.fromEntries((topics || []).map((t) => [t.id, t]));
  const topicEntries = Object.entries(telemetry?.topicStats || {});
  const arenaEntries = normalizeBreakdownEntries(telemetry?.byArena);
  const trackEntries = normalizeBreakdownEntries(telemetry?.byTrack);

  const totalSubmissions = telemetry?.totalSubmissions ?? 0;
  const acceptedCount = telemetry?.acceptedCount ?? telemetry?.accepted ?? 0;
  const solvedCount = telemetry?.solvedCount ?? 0;
  const totalCatalog = telemetry?.totalCatalogProblems ?? 0;
  const completionPct = telemetry?.globalCompletionPct ?? 0;

  const errorCount =
    (telemetry?.statusBreakdown?.WRONG_ANSWER ?? telemetry?.wrongAnswer ?? 0) +
    (telemetry?.statusBreakdown?.RUNTIME_ERROR ?? 0) +
    (telemetry?.statusBreakdown?.SYNTAX_ERROR ?? telemetry?.syntaxError ?? 0) +
    (telemetry?.statusBreakdown?.TIME_LIMIT_EXCEEDED ?? 0) +
    (telemetry?.statusBreakdown?.MEMORY_LIMIT_EXCEEDED ?? 0);

  const recentList = telemetry?.recentSubmissions || telemetry?.history || [];
  const isVisitor = writeProtected && !ownerUnlocked;

  const fetchBitacoraMarkdown = async () => {
    setExportStatus(null);
    const res = await apiFetch('/api/export/bitacora?format=md');
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.text();
  };

  const handleDownloadBitacora = async () => {
    try {
      const md = await fetchBitacoraMarkdown();
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `bitacora_unified_arena_${today}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportStatus('Bitácora descargada (.md).');
    } catch (err) {
      setExportStatus(`Error al exportar bitácora: ${err.message}`);
    }
  };

  const handleCopyBitacora = async () => {
    try {
      const md = await fetchBitacoraMarkdown();
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setExportStatus('Bitácora copiada al portapapeles.');
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setExportStatus(`Error al copiar bitácora: ${err.message}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Layers className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-bold text-slate-100">
              Telemetría Unificada &amp; Progreso 2027
            </h2>
            {isVisitor ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-700/60">
                <Lock className="w-3 h-3" />
                Visitor Practice Mode (read-only portfolio)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-700/60">
                <ShieldCheck className="w-3 h-3" />
                Owner Mode ({sqlDialect === 'postgres' ? 'Neon Sync Active' : 'Local Sync Active'})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1 rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-6 text-xs">
          {/* Top KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Progreso Coding Global</div>
              <div className="text-lg font-bold text-emerald-400 mt-1 font-mono">
                {solvedCount}/{totalCatalog} ({completionPct}%)
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Total Envíos</div>
              <div className="text-lg font-bold text-sky-400 mt-1 font-mono">
                {totalSubmissions}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Accepted</div>
              <div className="text-lg font-bold text-emerald-300 mt-1 font-mono">
                {acceptedCount}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Wrong / Error</div>
              <div className="text-lg font-bold text-rose-400 mt-1 font-mono">{errorCount}</div>
            </div>
          </div>

          {/* By Arena Breakdown (All 6 Arenas: Coding + Quiz) */}
          {arenaEntries.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                Progreso por Arena ({arenaEntries.length} Arenas)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {arenaEntries.map(([arenaId, stat]) => {
                  const arenaMeta = ARENA_MAP[arenaId] || { label: arenaId, kind: 'code' };
                  const isQuiz =
                    arenaMeta.kind === 'quiz' ||
                    stat?.kind === 'quiz' ||
                    stat?.totalQuestions != null;

                  const total = isQuiz
                    ? stat?.totalQuestions ?? stat?.total ?? 0
                    : stat?.total ?? stat?.totalProblems ?? 0;
                  const done = isQuiz
                    ? stat?.correctCount ?? stat?.solved ?? 0
                    : stat?.solved ?? stat?.solvedCount ?? 0;
                  const answered = isQuiz ? stat?.answeredCount ?? done : null;
                  const subs = stat?.totalSubmissions ?? stat?.submissions;
                  const pct =
                    stat?.completionPct ??
                    (total > 0 ? Number(((done / total) * 100).toFixed(1)) : 0);

                  return (
                    <div
                      key={arenaId}
                      className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-slate-100 truncate">
                            {arenaMeta.label}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
                            {isQuiz ? 'Quiz' : 'Code'}
                          </span>
                        </div>
                        <span className="font-mono text-emerald-400 shrink-0">
                          {done}/{total}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            isQuiz ? 'bg-cyan-500' : 'bg-indigo-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                        <span>
                          {pct}% {isQuiz ? 'acierto' : 'completado'}
                        </span>
                        {isQuiz ? (
                          <span>{answered ?? 0} respondidas</span>
                        ) : (
                          subs != null && <span>{subs} envíos</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* By Certification Track Breakdown */}
          {trackEntries.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-amber-400" />
                <span>Rutas de Certificación</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {trackEntries.map(([trackId, stat]) => {
                  const total =
                    stat?.totalCount ??
                    stat?.total ??
                    stat?.problemCount ??
                    stat?.totalProblems ??
                    0;
                  const solved = stat?.solved ?? stat?.solvedCount ?? 0;
                  const pct =
                    stat?.completionPct ??
                    (total > 0 ? Number(((solved / total) * 100).toFixed(1)) : 0);
                  const displayName = stat?.name || TRACK_LABEL_MAP[trackId] || trackId;

                  return (
                    <div
                      key={trackId}
                      className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-200 truncate">{displayName}</span>
                        <span className="font-mono text-amber-300 shrink-0">
                          {solved}/{total} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-amber-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Per Topic Breakdown */}
          {topicEntries.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                Avance por Módulo ({topicEntries.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {topicEntries.map(([topicId, stat]) => {
                  const total = stat?.total ?? 0;
                  const solved = stat?.solved ?? 0;
                  const pct =
                    stat?.completionPct ??
                    (total > 0 ? Number(((solved / total) * 100).toFixed(1)) : 0);

                  return (
                    <div
                      key={topicId}
                      className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {stat?.arena && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                              {ARENA_MAP[stat.arena]?.label || stat.arena}
                            </span>
                          )}
                          <span className="font-medium text-slate-200 truncate">
                            {topicMap[topicId]?.title || topicId}
                          </span>
                        </div>
                        <span className="font-mono text-emerald-400 shrink-0">
                          {solved}/{total} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recent Submissions */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
              Últimos Envíos Registrados
            </h3>
            {recentList.length === 0 ? (
              <div className="text-slate-500 italic py-4 text-center">
                Aún no hay envíos registrados. Usa Submit (Ctrl+Shift+Enter) para guardar tu progreso.
              </div>
            ) : (
              <div className="space-y-1.5">
                {recentList.map((item, idx) => {
                  const arenaBadge = item.arena
                    ? ARENA_MAP[item.arena]?.label || item.arena
                    : null;
                  return (
                    <div
                      key={idx}
                      className="px-3 py-2 rounded bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 font-mono"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            item.status === 'ACCEPTED' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        />
                        {arenaBadge && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                            {arenaBadge}
                          </span>
                        )}
                        <span className="text-slate-200 truncate">
                          {item.problemTitle || item.problemId}
                        </span>
                        <span
                          className={
                            item.status === 'ACCEPTED' ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {item.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-slate-400 shrink-0">
                        <span>{item.executionTimeMs ?? 0}ms</span>
                        <span className="hidden sm:flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {item.timestamp ? new Date(item.timestamp).toLocaleString() : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer with Bitácora Export */}
        <div className="px-5 py-3 border-t border-slate-800 bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadBitacora}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-600/25 hover:bg-teal-600/40 text-teal-200 border border-teal-500/40 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Bitácora (.md)</span>
            </button>

            <button
              type="button"
              onClick={handleCopyBitacora}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-sky-400" />
                  <span>Copy Bitácora Markdown</span>
                </>
              )}
            </button>

            {exportStatus && (
              <span className="text-[11px] font-mono text-slate-300">{exportStatus}</span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
