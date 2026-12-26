import { useState } from 'react';
import {
  Activity,
  Award,
  CalendarRange,
  Cloud,
  Cpu,
  Database,
  Download,
  KeyRound,
  Layers,
  Lock,
  Network,
  Play,
  Send,
  Server,
  ShieldCheck,
  Table2,
  Unlock,
} from 'lucide-react';
import {
  ARENAS,
  ARENA_MAP,
  DEFAULT_CERT_TRACKS,
  getDifficultyBadgeClass,
  getSqlDialectLabel,
} from '../constants/arenas.js';

const ARENA_ICONS = {
  sql: Database,
  dsa: Cpu,
  pandas: Table2,
  backend: Server,
  'system-design': Network,
  'gcp-de': Cloud,
};

export default function Navbar({
  topView,
  onSelectTopView,
  activeArena,
  onSelectArena,
  tracks,
  selectedTrack,
  onSelectTrack,
  topics,
  problems,
  quizzes,
  quizAttempts = {},
  currentTopic,
  currentProblem,
  currentQuiz,
  onSelectTopic,
  onSelectProblem,
  onSelectQuiz,
  telemetrySummary,
  onOpenTelemetry,
  onExportBitacora,
  onRun,
  onSubmit,
  loading,
  sqlDialect = 'mysql',
  writeProtected = false,
  ownerUnlocked = false,
  onSaveOwnerKey,
  onClearOwnerKey,
}) {
  const [showKeyPopover, setShowKeyPopover] = useState(false);
  const [keyInput, setKeyInput] = useState('');

  const solvedSet = new Set(telemetrySummary?.solvedProblems || []);
  const trackOptions =
    Array.isArray(tracks) && tracks.length > 0
      ? [{ id: 'all', name: 'All Tracks' }, ...tracks]
      : DEFAULT_CERT_TRACKS;

  const activeMeta = ARENA_MAP[activeArena] || ARENA_MAP.sql;
  const isQuizArena = activeMeta?.kind === 'quiz';

  const filteredProblems = currentTopic
    ? problems.filter((p) => p.topicId === currentTopic.id)
    : problems;
  const visibleProblems = filteredProblems.length > 0 ? filteredProblems : problems;

  const filteredQuizzes = currentTopic
    ? (quizzes || []).filter((q) => q.topicId === currentTopic.id)
    : quizzes || [];
  const visibleQuizzes =
    filteredQuizzes.length > 0 ? filteredQuizzes : quizzes || [];

  const isVisitor = writeProtected && !ownerUnlocked;
  const dialectLabel = getSqlDialectLabel(sqlDialect);

  const handleApplyKey = (e) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    onSaveOwnerKey?.(keyInput.trim());
    setKeyInput('');
    setShowKeyPopover(false);
  };

  return (
    <header className="border-b border-slate-800 bg-slate-900/95 backdrop-blur px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 select-none shrink-0 relative z-30">
      {/* Left: Brand + Primary View Toggle + Arena Controls */}
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 font-black tracking-tight shrink-0 pr-1">
          <Layers className="w-5 h-5 text-indigo-400" />
          <span className="text-sm font-bold bg-gradient-to-r from-indigo-400 via-sky-300 to-emerald-300 bg-clip-text text-transparent">
            UNIFIED ARENA
          </span>
        </div>

        {/* Primary View Toggle: Arena vs Roadmap & Routine 2027 */}
        <div
          role="tablist"
          aria-label="Primary View"
          className="flex items-center bg-slate-950 rounded-lg p-0.5 border border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={topView === 'arena'}
            onClick={() => onSelectTopView('arena')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
              topView === 'arena'
                ? 'bg-indigo-600/30 text-indigo-200 border border-indigo-500/50'
                : 'border border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Arena</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={topView === 'roadmap'}
            onClick={() => onSelectTopView('roadmap')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
              topView === 'roadmap'
                ? 'bg-emerald-600/25 text-emerald-200 border border-emerald-500/50'
                : 'border border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <CalendarRange className="w-3.5 h-3.5" />
            <span>Roadmap &amp; Routine 2027</span>
          </button>
        </div>

        {topView === 'arena' && (
          <>
            {/* 6-Arena Switcher */}
            <nav
              aria-label="Arena Switcher"
              className="flex flex-wrap items-center bg-slate-950 rounded-lg p-0.5 border border-slate-800"
            >
              {ARENAS.map((arena) => {
                const Icon = ARENA_ICONS[arena.id] || Database;
                const isActive = activeArena === arena.id;
                return (
                  <button
                    key={arena.id}
                    type="button"
                    onClick={() => onSelectArena(arena.id)}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-semibold border transition cursor-pointer ${
                      isActive
                        ? arena.activeTabClass
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/70'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{arena.label}</span>
                  </button>
                );
              })}
            </nav>

            {activeArena === 'sql' && (
              <span
                className={`hidden 2xl:inline text-[10px] font-mono px-2 py-0.5 rounded border ${
                  sqlDialect === 'postgres'
                    ? 'bg-sky-950/70 text-sky-300 border-sky-700/60'
                    : 'bg-indigo-950/70 text-indigo-300 border-indigo-700/60'
                }`}
              >
                {dialectLabel}
              </span>
            )}

            {/* Certification Track Filter */}
            <div className="flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-amber-400 shrink-0 hidden sm:inline" />
              <select
                aria-label="Certification Track"
                value={selectedTrack}
                onChange={(e) => onSelectTrack(e.target.value)}
                className="bg-slate-950 border border-slate-700/90 text-amber-200 text-xs rounded-lg px-2 py-1.5 max-w-[175px] truncate focus:outline-none focus:border-amber-500"
              >
                {trackOptions.map((track) => (
                  <option key={track.id} value={track.id}>
                    {track.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Topic Selector */}
            <select
              aria-label="Seleccionar módulo"
              value={currentTopic?.id || ''}
              onChange={(e) => {
                const match = topics.find((t) => t.id === e.target.value);
                if (match) onSelectTopic(match);
              }}
              className="bg-slate-800/90 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 border border-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 max-w-[165px] truncate"
            >
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.order != null ? `${String(t.order).padStart(2, '0')}. ` : ''}
                  {t.title}
                </option>
              ))}
            </select>

            {/* Problem or Quiz Question Selector */}
            {isQuizArena ? (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Seleccionar pregunta de quiz"
                  value={currentQuiz?.id || ''}
                  onChange={(e) => {
                    const match = (quizzes || []).find((q) => q.id === e.target.value);
                    if (match) onSelectQuiz?.(match);
                  }}
                  className="bg-slate-800/90 text-slate-100 text-xs rounded-lg px-2.5 py-1.5 border border-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500 max-w-[205px] truncate"
                >
                  {visibleQuizzes.map((q, idx) => {
                    const attempt = quizAttempts[q.id];
                    const attempted = Boolean(attempt || q.attempted);
                    const isCorrect = attempt ? attempt.isCorrect : q.lastCorrect;
                    const mark = attempted ? (isCorrect ? '✓ ' : '✗ ') : '';
                    return (
                      <option key={q.id} value={q.id}>
                        {mark}Q{idx + 1}: {q.question?.slice(0, 48) || q.id}
                      </option>
                    );
                  })}
                </select>

                {currentQuiz && (
                  <span
                    className={`hidden xl:inline text-[10px] px-2 py-0.5 rounded border font-semibold ${getDifficultyBadgeClass(
                      currentQuiz.difficulty
                    )}`}
                  >
                    {currentQuiz.difficulty}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Seleccionar ejercicio"
                  value={currentProblem?.id || ''}
                  onChange={(e) => {
                    const match = problems.find((p) => p.id === e.target.value);
                    if (match) onSelectProblem(match);
                  }}
                  className="bg-slate-800/90 text-slate-100 text-xs rounded-lg px-2.5 py-1.5 border border-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 max-w-[205px] truncate"
                >
                  {visibleProblems.map((p) => (
                    <option key={p.id} value={p.id}>
                      {solvedSet.has(p.id) ? '✓ ' : ''}
                      {p.title} ({p.difficulty})
                    </option>
                  ))}
                </select>

                {currentProblem && (
                  <span
                    className={`hidden xl:inline text-[10px] px-2 py-0.5 rounded border font-semibold ${getDifficultyBadgeClass(
                      currentProblem.difficulty
                    )}`}
                  >
                    {currentProblem.difficulty}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Right: Run/Submit (code arenas) + Owner Mode Lock + Bitácora Export + Telemetry */}
      <div className="flex items-center gap-1.5 shrink-0">
        {topView === 'arena' && !isQuizArena && (
          <>
            <button
              type="button"
              onClick={onRun}
              disabled={loading || !currentProblem}
              title="Ejecutar casos visibles (Ctrl + Enter)"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-sky-400 fill-sky-400" />
              <span>Run</span>
            </button>

            <button
              type="button"
              onClick={onSubmit}
              disabled={loading || !currentProblem}
              title="Enviar solución y registrar telemetría (Ctrl + Shift + Enter)"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/50 transition disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Submit</span>
            </button>
          </>
        )}

        {/* Owner Mode Lock/Unlock Toggle */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowKeyPopover((v) => !v)}
            title={
              isVisitor
                ? 'Visitor Practice Mode (read-only) — Clic para desbloquear Owner Mode'
                : 'Owner Mode activo — Clic para gestionar X-Arena-Key'
            }
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition cursor-pointer ${
              isVisitor
                ? 'bg-amber-950/50 hover:bg-amber-950/80 border-amber-700/60 text-amber-300'
                : 'bg-emerald-950/40 hover:bg-emerald-950/70 border-emerald-700/50 text-emerald-300'
            }`}
          >
            {isVisitor ? (
              <Lock className="w-3.5 h-3.5" />
            ) : ownerUnlocked ? (
              <Unlock className="w-3.5 h-3.5" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span className="hidden xl:inline font-mono text-[11px]">
              {isVisitor ? 'Visitor' : 'Owner'}
            </span>
          </button>

          {showKeyPopover && (
            <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-700 bg-slate-900 p-3.5 shadow-2xl z-50 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-100 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                  <span>Owner Mode (ARENA_WRITE_KEY)</span>
                </span>
              </div>

              <p className="text-[11px] text-slate-400 leading-snug">
                {isVisitor
                  ? 'El servidor está en modo portafolio protegido. Ingresa tu ARENA_WRITE_KEY para persistir envíos, quizzes, notas y sesiones en Neon DB.'
                  : ownerUnlocked
                    ? 'Owner Key activa en localStorage (se envía como header X-Arena-Key).'
                    : 'Entorno local sin bloqueo (persistencia abierta). Puedes guardar una key si el entorno remoto la requiere.'}
              </p>

              <form onSubmit={handleApplyKey} className="space-y-2">
                <input
                  type="password"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="Ingresa ARENA_WRITE_KEY..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="submit"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
                  >
                    Guardar Key
                  </button>
                  {ownerUnlocked && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearOwnerKey?.();
                        setShowKeyPopover(false);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-700/60 cursor-pointer"
                    >
                      Bloquear
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Quick Bitácora Export */}
        {onExportBitacora && (
          <button
            type="button"
            onClick={onExportBitacora}
            title="Descargar Bitácora (.md)"
            className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700/80 text-teal-300 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Bitácora</span>
          </button>
        )}

        {/* Telemetry Button */}
        <button
          type="button"
          onClick={onOpenTelemetry}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700/80 text-slate-200 transition cursor-pointer"
          title="Ver telemetría por Arena y Track"
        >
          <Activity className="w-3.5 h-3.5 text-teal-400" />
          <span className="font-mono">
            {telemetrySummary?.solvedCount ?? 0}/
            {telemetrySummary?.totalCatalogProblems ?? problems.length}
          </span>
          {telemetrySummary?.globalCompletionPct != null && (
            <span className="hidden md:inline text-[10px] text-slate-400 font-mono">
              ({telemetrySummary.globalCompletionPct}%)
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
