import {
  Activity,
  Award,
  Cpu,
  Database,
  Layers,
  Play,
  Send,
  Server,
  Table2,
} from 'lucide-react';
import { ARENAS, DEFAULT_CERT_TRACKS, getDifficultyBadgeClass } from '../constants/arenas.js';

const ARENA_ICONS = {
  sql: Database,
  dsa: Cpu,
  pandas: Table2,
  backend: Server,
};

export default function Navbar({
  activeArena,
  onSelectArena,
  tracks,
  selectedTrack,
  onSelectTrack,
  topics,
  problems,
  currentTopic,
  currentProblem,
  onSelectTopic,
  onSelectProblem,
  telemetrySummary,
  onOpenTelemetry,
  onRun,
  onSubmit,
  loading,
}) {
  const solvedSet = new Set(telemetrySummary?.solvedProblems || []);
  const trackOptions =
    Array.isArray(tracks) && tracks.length > 0
      ? [{ id: 'all', name: 'All Tracks' }, ...tracks]
      : DEFAULT_CERT_TRACKS;

  const filteredProblems = currentTopic
    ? problems.filter((p) => p.topicId === currentTopic.id)
    : problems;

  const visibleProblems = filteredProblems.length > 0 ? filteredProblems : problems;

  return (
    <header className="border-b border-slate-800 bg-slate-900/95 backdrop-blur px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 select-none shrink-0">
      {/* Left: Brand + Arena Switcher + Track Filter */}
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 font-black tracking-tight shrink-0 pr-1">
          <Layers className="w-5 h-5 text-indigo-400" />
          <span className="text-sm font-bold bg-gradient-to-r from-indigo-400 via-sky-300 to-emerald-300 bg-clip-text text-transparent">
            UNIFIED ARENA
          </span>
        </div>

        {/* 4-Arena Switcher */}
        <nav
          aria-label="Arena Switcher"
          className="flex items-center bg-slate-950 rounded-lg p-0.5 border border-slate-800"
        >
          {ARENAS.map((arena) => {
            const Icon = ARENA_ICONS[arena.id] || Database;
            const isActive = activeArena === arena.id;
            return (
              <button
                key={arena.id}
                type="button"
                onClick={() => onSelectArena(arena.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border transition cursor-pointer ${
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

        {/* HackerRank Certification Track Filter */}
        <div className="flex items-center gap-1.5">
          <Award className="w-3.5 h-3.5 text-amber-400 shrink-0 hidden sm:inline" />
          <select
            aria-label="HackerRank Certification Track"
            value={selectedTrack}
            onChange={(e) => onSelectTrack(e.target.value)}
            className="bg-slate-950 border border-slate-700/90 text-amber-200 text-xs rounded-lg px-2 py-1.5 max-w-[195px] truncate focus:outline-none focus:border-amber-500"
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
          className="bg-slate-800/90 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 border border-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 max-w-[180px] truncate"
        >
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.order != null ? `${String(t.order).padStart(2, '0')}. ` : ''}
              {t.title}
            </option>
          ))}
        </select>

        {/* Problem Selector */}
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Seleccionar ejercicio"
            value={currentProblem?.id || ''}
            onChange={(e) => {
              const match = problems.find((p) => p.id === e.target.value);
              if (match) onSelectProblem(match);
            }}
            className="bg-slate-800/90 text-slate-100 text-xs rounded-lg px-2.5 py-1.5 border border-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 max-w-[220px] truncate"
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
      </div>

      {/* Right: Run, Submit, Telemetry */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onRun}
          disabled={loading || !currentProblem}
          title="Ejecutar casos visibles (Ctrl + Enter)"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition disabled:opacity-50 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 text-sky-400 fill-sky-400" />
          <span>Run</span>
          <kbd className="hidden 2xl:inline text-[9px] text-slate-400 bg-slate-900 px-1 py-0.5 rounded">
            Ctrl ↵
          </kbd>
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
          <kbd className="hidden 2xl:inline text-[9px] text-emerald-100 bg-emerald-700 px-1 py-0.5 rounded">
            Ctrl ⇧ ↵
          </kbd>
        </button>

        <button
          type="button"
          onClick={onOpenTelemetry}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700/80 text-slate-200 transition cursor-pointer"
          title="Ver telemetría por Arena y Track"
        >
          <Activity className="w-3.5 h-3.5 text-teal-400" />
          <span className="font-mono">
            {telemetrySummary?.solvedCount ?? 0}/{telemetrySummary?.totalCatalogProblems ?? problems.length}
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
