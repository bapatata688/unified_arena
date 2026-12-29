import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  Circle,
  Cloud,
  Cpu,
  Database,
  Download,
  KeyRound,
  Layers,
  Lock,
  MoreHorizontal,
  Network,
  Play,
  Search,
  Send,
  Server,
  ShieldCheck,
  Table2,
  Unlock,
  Workflow,
  XCircle,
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
  'data-eng': Workflow,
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
  topics = [],
  problems = [],
  quizzes = [],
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
  const [showPicker, setShowPicker] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const pickerRef = useRef(null);
  const mobileTriggerRef = useRef(null);
  const mobileDrawerRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!showPicker && !showMenu) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowPicker(false);
        setShowMenu(false);
      }
    };
    const handleClickOutside = (e) => {
      const inDesktopPicker = pickerRef.current && pickerRef.current.contains(e.target);
      const inMobileTrigger =
        mobileTriggerRef.current && mobileTriggerRef.current.contains(e.target);
      const inMobileDrawer =
        mobileDrawerRef.current && mobileDrawerRef.current.contains(e.target);
      if (showPicker && !inDesktopPicker && !inMobileTrigger && !inMobileDrawer) {
        setShowPicker(false);
      }
      if (showMenu && menuRef.current && !menuRef.current.contains(e.target)) {
        setShowMenu(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showPicker, showMenu]);

  const solvedSet = useMemo(
    () => new Set(telemetrySummary?.solvedProblems || []),
    [telemetrySummary]
  );

  const trackOptions =
    Array.isArray(tracks) && tracks.length > 0
      ? [{ id: 'all', name: 'All Tracks' }, ...tracks]
      : DEFAULT_CERT_TRACKS;

  const activeMeta = ARENA_MAP[activeArena] || ARENA_MAP.sql;
  const ActiveIcon = ARENA_ICONS[activeArena] || Database;
  const isQuizArena = activeMeta?.kind === 'quiz';
  const dialectLabel = getSqlDialectLabel(sqlDialect);

  const baseItems = useMemo(() => {
    const rawList = isQuizArena ? quizzes || [] : problems || [];
    if (!pickerSearch.trim() && currentTopic) {
      const scoped = rawList.filter((it) => it.topicId === currentTopic.id);
      return scoped.length > 0 ? scoped : rawList;
    }
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return rawList;
    return rawList.filter((it) => {
      const title = (it.title || it.question || '').toLowerCase();
      return title.includes(q) || String(it.id || '').toLowerCase().includes(q);
    });
  }, [isQuizArena, quizzes, problems, currentTopic, pickerSearch]);

  const isVisitor = writeProtected && !ownerUnlocked;
  const solvedCount = telemetrySummary?.solvedCount ?? 0;
  const totalCatalog = telemetrySummary?.totalCatalogProblems ?? problems.length;

  // Per-arena completion stats (for all 7 arena pills + active arena progress strip)
  const arenaProgressMap = useMemo(() => {
    const out = {};
    const byArena = telemetrySummary?.byArena || {};
    for (const arena of ARENAS) {
      const stat = byArena[arena.id];
      if (stat) {
        const isQ = arena.kind === 'quiz';
        const done = isQ ? (stat.correctCount ?? 0) : (stat.solvedCount ?? 0);
        const total = isQ ? (stat.totalQuestions ?? 0) : (stat.totalProblems ?? 0);
        const pct =
          stat.completionPct != null
            ? Math.round(Number(stat.completionPct))
            : total > 0
              ? Math.round((done / total) * 100)
              : 0;
        out[arena.id] = { done, total, pct };
      } else {
        out[arena.id] = { done: 0, total: 0, pct: 0 };
      }
    }
    return out;
  }, [telemetrySummary]);

  // Per-module completion stats for the active arena's <select> dropdown
  const topicProgressMap = useMemo(() => {
    const map = {};
    const rawList = isQuizArena ? quizzes || [] : problems || [];
    for (const t of topics) {
      map[t.id] = { done: 0, total: 0, pct: 0 };
    }
    for (const item of rawList) {
      if (!item?.topicId) continue;
      if (!map[item.topicId]) map[item.topicId] = { done: 0, total: 0, pct: 0 };
      map[item.topicId].total += 1;
      const done = isQuizArena
        ? Boolean(
            quizAttempts[item.id] ? quizAttempts[item.id].isCorrect : item.lastCorrect
          )
        : solvedSet.has(item.id);
      if (done) map[item.topicId].done += 1;
    }
    for (const stats of Object.values(map)) {
      stats.pct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
    }
    return map;
  }, [topics, problems, quizzes, isQuizArena, quizAttempts, solvedSet]);

  const activeArenaProg = arenaProgressMap[activeArena] || { done: 0, total: 0, pct: 0 };
  const activeTopicProg = currentTopic
    ? topicProgressMap[currentTopic.id] || { done: 0, total: 0, pct: 0 }
    : { done: 0, total: 0, pct: 0 };

  const formatTopicOptionLabel = (t) => {
    const prefix = t.order != null ? `${String(t.order).padStart(2, '0')}. ` : '';
    const st = topicProgressMap[t.id];
    if (!st || st.total === 0) return `${prefix}${t.title}`;
    const check = st.pct === 100 ? ' ✓' : '';
    return `${prefix}${t.title} — ${st.pct}% (${st.done}/${st.total})${check}`;
  };

  const pickerTitle = isQuizArena
    ? currentQuiz
      ? currentQuiz.question?.slice(0, 42) || currentQuiz.id
      : 'Select Question'
    : currentProblem?.title || 'Select Problem';

  const handleApplyKey = (e) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    onSaveOwnerKey?.(keyInput.trim());
    setKeyInput('');
    setShowMenu(false);
  };

  return (
    <header className="border-b border-slate-800/90 bg-slate-900/95 backdrop-blur-md px-3 select-none shrink-0 relative z-40">
      <div className="h-11 md:h-12 flex items-center justify-between gap-2">
        {/* Left: Brand + Primary Mode Toggle */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTopView('arena')}
            className="flex items-center gap-1.5 shrink-0 cursor-pointer group"
            title="Unified Arena"
          >
            <div className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center group-hover:border-indigo-400/60 transition">
              <Layers className="w-3.5 h-3.5 text-indigo-300" />
            </div>
            <span className="hidden md:inline text-xs font-extrabold tracking-tight text-slate-100">
              UA
            </span>
          </button>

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
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                topView === 'arena'
                  ? 'bg-slate-800 text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Arena
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={topView === 'roadmap'}
              onClick={() => onSelectTopView('roadmap')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                topView === 'roadmap'
                  ? 'bg-slate-800 text-emerald-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CalendarRange className="w-3 h-3 hidden sm:inline" />
              <span>Roadmap</span>
            </button>
          </div>
        </div>

        {/* Center (Desktop md+): Unified Arena / Track / Topic / Problem Picker */}
        {topView === 'arena' && (
          <div className="hidden md:flex relative flex-1 justify-center min-w-0 max-w-md mx-auto" ref={pickerRef}>
            <button
              type="button"
              onClick={() => setShowPicker((v) => !v)}
              aria-expanded={showPicker}
              className="w-full max-w-[360px] h-8 px-2.5 rounded-lg bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-slate-700 flex items-center justify-between gap-2 text-xs transition cursor-pointer min-w-0"
              title="Cambiar Arena, Track, Módulo o Ejercicio"
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <ActiveIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="font-mono text-[11px] font-semibold text-indigo-300 shrink-0">
                  {activeMeta.shortLabel || activeMeta.label}
                </span>
                <span className="text-slate-600 shrink-0">/</span>
                <span className="text-slate-200 truncate font-medium">{pickerTitle}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
                  showPicker ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showPicker && (
              <div className="absolute left-1/2 -translate-x-1/2 top-10 w-[min(94vw,680px)] rounded-xl border border-slate-600/80 ring-1 ring-white/10 bg-slate-900 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] overflow-hidden z-50">
                {/* 7-Arena Switcher inside Picker (with live completion %) */}
                <div className="p-2.5 border-b border-slate-800 bg-slate-950/60 flex items-center gap-1 overflow-x-auto">
                  {ARENAS.map((arena) => {
                    const Icon = ARENA_ICONS[arena.id] || Database;
                    const isActive = activeArena === arena.id;
                    const aProg = arenaProgressMap[arena.id] || { pct: 0 };
                    return (
                      <button
                        key={arena.id}
                        type="button"
                        onClick={() => {
                          onSelectArena(arena.id);
                          setPickerSearch('');
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border whitespace-nowrap transition cursor-pointer ${
                          isActive
                            ? arena.activeTabClass
                            : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{arena.shortLabel || arena.label}</span>
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            aProg.pct === 100
                              ? 'text-emerald-300'
                              : aProg.pct > 0
                                ? 'text-sky-300'
                                : 'text-slate-500'
                          }`}
                        >
                          {aProg.pct}%
                        </span>
                      </button>
                    );
                  })}
                  {activeArena === 'sql' && (
                    <span className="ml-auto text-xs font-mono text-slate-400 px-1.5 shrink-0">
                      {dialectLabel}
                    </span>
                  )}
                </div>

                {/* Filters Row: Track + Topic (with % per module) + Search */}
                <div className="p-2.5 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="relative sm:col-span-3">
                    <Award className="w-3.5 h-3.5 text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      id="navbar-track-select"
                      name="certificationTrack"
                      aria-label="Certification Track"
                      value={selectedTrack}
                      onChange={(e) => onSelectTrack(e.target.value)}
                      className="w-full appearance-none bg-slate-950 border border-slate-800 text-slate-200 text-xs rounded-lg pl-8 pr-6 py-1.5 focus:outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {trackOptions.map((track) => (
                        <option key={track.id} value={track.id}>
                          {track.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3 h-3 text-slate-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  <div className="relative sm:col-span-5">
                    <select
                      id="navbar-topic-select"
                      name="activeTopic"
                      aria-label="Seleccionar módulo"
                      value={currentTopic?.id || ''}
                      onChange={(e) => {
                        const match = topics.find((t) => t.id === e.target.value);
                        if (match) onSelectTopic(match);
                        setPickerSearch('');
                      }}
                      className="w-full appearance-none bg-slate-950 border border-slate-800 text-slate-200 text-xs rounded-lg pl-2.5 pr-6 py-1.5 focus:outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {formatTopicOptionLabel(t)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3 h-3 text-slate-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  <div className="relative sm:col-span-4">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="navbar-picker-search"
                      name="pickerSearch"
                      aria-label="Buscar en arena"
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Buscar en arena..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {/* Live Arena & Active Module Completion Bar */}
                <div className="px-3.5 py-2 border-b border-slate-800/80 bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">
                      Arena {activeMeta.shortLabel || activeMeta.label}:
                    </span>
                    <span className="font-bold text-indigo-300 tabular-nums">
                      {activeArenaProg.pct}% ({activeArenaProg.done}/{activeArenaProg.total})
                    </span>
                  </div>
                  {currentTopic && (
                    <div className="flex items-center gap-2 min-w-[180px]">
                      <span className="text-slate-400">Módulo:</span>
                      <div className="w-20 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            activeTopicProg.pct === 100 ? 'bg-emerald-400' : 'bg-indigo-400'
                          }`}
                          style={{ width: `${activeTopicProg.pct}%` }}
                        />
                      </div>
                      <span
                        className={`font-bold tabular-nums ${
                          activeTopicProg.pct === 100 ? 'text-emerald-300' : 'text-slate-200'
                        }`}
                      >
                        {activeTopicProg.pct}% ({activeTopicProg.done}/{activeTopicProg.total})
                      </span>
                    </div>
                  )}
                </div>

                {/* Scrollable Problems / Quiz List */}
                <div className="max-h-[50vh] overflow-y-auto divide-y divide-slate-800/60">
                  {baseItems.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Sin resultados para tu filtro.
                    </div>
                  ) : (
                    baseItems.map((item, idx) => {
                      const isSelected = isQuizArena
                        ? currentQuiz?.id === item.id
                        : currentProblem?.id === item.id;
                      const attempt = isQuizArena ? quizAttempts[item.id] : null;
                      const isDone = isQuizArena
                        ? Boolean(attempt ? attempt.isCorrect : item.lastCorrect)
                        : solvedSet.has(item.id);
                      const isWrong = isQuizArena
                        ? Boolean(attempt ? !attempt.isCorrect : item.attempted && !item.lastCorrect)
                        : false;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (isQuizArena) {
                              onSelectQuiz?.(item);
                            } else {
                              onSelectProblem(item);
                            }
                            setShowPicker(false);
                          }}
                          className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-600/20 text-indigo-100'
                              : 'hover:bg-slate-800/60 text-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isDone ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : isWrong ? (
                              <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            ) : (
                              <Circle className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            )}
                            <span className="text-xs font-medium truncate">
                              {isQuizArena ? `Q${idx + 1}: ${item.question || item.id}` : item.title}
                            </span>
                          </div>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold shrink-0 ${getDifficultyBadgeClass(
                              item.difficulty
                            )}`}
                          >
                            {item.difficulty}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Right: Primary Actions (desktop) + Telemetry + Overflow Menu */}
        <div className="flex items-center gap-1.5 shrink-0">
          {topView === 'arena' && !isQuizArena && (
            <div className="hidden md:flex items-center gap-1.5">
              <button
                type="button"
                onClick={onRun}
                disabled={loading || !currentProblem}
                title="Run visible cases (Ctrl+Enter)"
                className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/80 transition disabled:opacity-45 cursor-pointer"
              >
                <Play className="w-3 h-3 text-sky-400 fill-sky-400" />
                <span>Run</span>
              </button>

              <button
                type="button"
                onClick={onSubmit}
                disabled={loading || !currentProblem}
                title="Submit solution (Ctrl+Shift+Enter)"
                className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3 h-3" />
                <span>Submit</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenTelemetry}
            className="h-8 flex items-center gap-1.5 px-2.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 transition cursor-pointer"
            title="Ver telemetría por Arena y Track"
          >
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-mono tabular-nums font-semibold">
              {solvedCount}/{totalCatalog}
            </span>
          </button>

          {/* Overflow Menu: Owner/Visitor Key + Export Bitácora */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setShowMenu((v) => !v)}
              aria-expanded={showMenu}
              title={
                isVisitor
                  ? 'Menú (Visitor read-only — clic para desbloquear Owner Key o exportar)'
                  : 'Menú (Owner Key y exportación)'
              }
              className="h-8 w-8 rounded-lg flex items-center justify-center bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 transition cursor-pointer relative"
            >
              <MoreHorizontal className="w-4 h-4" />
              {writeProtected && (
                <span
                  className={`w-2 h-2 rounded-full absolute -top-0.5 -right-0.5 border border-slate-900 ${
                    isVisitor ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
              )}
            </button>

            {showMenu && (
              <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-600/80 ring-1 ring-white/10 bg-slate-900 p-3 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] z-50 space-y-3 text-xs">
                {/* Access Mode & Key Form */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                      {isVisitor ? (
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                      ) : ownerUnlocked ? (
                        <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      <span>{isVisitor ? 'Visitor Mode' : 'Owner Mode'}</span>
                    </span>
                    {activeArena === 'sql' && (
                      <span className="text-[10px] font-mono text-slate-400">{dialectLabel}</span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-400 leading-snug">
                    {isVisitor
                      ? 'Modo portafolio solo lectura. Ingresa ARENA_WRITE_KEY para persistir tu progreso en Neon DB.'
                      : ownerUnlocked
                        ? 'Owner Key activa en localStorage (header X-Arena-Key).'
                        : 'Entorno local con escritura abierta.'}
                  </p>

                  <form onSubmit={handleApplyKey} className="space-y-2">
                    <div className="relative">
                      <label htmlFor="navbar-owner-key-input" className="sr-only">
                        ARENA_WRITE_KEY
                      </label>
                      <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="navbar-owner-key-input"
                        name="arenaWriteKey"
                        type="password"
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                        placeholder="ARENA_WRITE_KEY..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-100 font-mono focus:outline-none focus:border-indigo-400"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition cursor-pointer"
                      >
                        Guardar Key
                      </button>
                      {ownerUnlocked && (
                        <button
                          type="button"
                          onClick={() => {
                            onClearOwnerKey?.();
                            setShowMenu(false);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-700/60 transition cursor-pointer"
                        >
                          Bloquear
                        </button>
                      )}
                    </div>
                  </form>
                </div>

                {onExportBitacora && (
                  <div className="pt-2.5 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        onExportBitacora();
                        setShowMenu(false);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Exportar Bitácora (.md)</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile (< md) Clean Second Row: Full-Width Picker + Run/Submit (Zero Clipping) */}
      {topView === 'arena' && (
        <div className="md:hidden pb-2 pt-0.5 flex items-center gap-1.5">
          <button
            ref={mobileTriggerRef}
            type="button"
            aria-expanded={showPicker}
            aria-label="Seleccionar arena, módulo o ejercicio"
            onClick={() => setShowPicker((v) => !v)}
            className="flex-1 h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs min-w-0 cursor-pointer"
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <ActiveIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="font-mono text-[11px] font-semibold text-indigo-300 shrink-0">
                {activeMeta.shortLabel || activeMeta.label}
              </span>
              <span className="text-slate-600 shrink-0">/</span>
              <span className="text-slate-200 truncate font-medium">{pickerTitle}</span>
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
                showPicker ? 'rotate-180' : ''
              }`}
            />
          </button>

          {!isQuizArena && (
            <>
              <button
                type="button"
                onClick={onRun}
                disabled={loading || !currentProblem}
                title="Run"
                className="h-8 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sky-400 inline-flex items-center gap-1 text-xs font-semibold shrink-0 disabled:opacity-45 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-sky-400" />
                <span>Run</span>
              </button>
              <button
                type="button"
                onClick={onSubmit}
                disabled={loading || !currentProblem}
                title="Submit"
                className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white inline-flex items-center gap-1 text-xs font-semibold shrink-0 disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      )}

      {/* Mobile Picker Drawer (renders cleanly when toggled on < md) */}
      {topView === 'arena' && showPicker && (
        <>
          <div
            className="md:hidden fixed inset-x-0 top-21 bottom-0 bg-black/50 z-40"
            onClick={() => setShowPicker(false)}
          />
          <div
            ref={mobileDrawerRef}
            className="md:hidden fixed inset-x-2 top-22 max-h-[72vh] rounded-xl border border-slate-600/80 ring-1 ring-white/10 bg-slate-900 shadow-2xl overflow-hidden flex flex-col z-50"
          >
            <div className="p-2 border-b border-slate-800 bg-slate-950/60 flex items-center gap-1 overflow-x-auto">
              {ARENAS.map((arena) => {
                const Icon = ARENA_ICONS[arena.id] || Database;
                const isActive = activeArena === arena.id;
                const aProg = arenaProgressMap[arena.id] || { pct: 0 };
                return (
                  <button
                    key={arena.id}
                    type="button"
                    onClick={() => {
                      onSelectArena(arena.id);
                      setPickerSearch('');
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                      isActive
                        ? arena.activeTabClass
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{arena.shortLabel || arena.label}</span>
                    <span className="font-mono text-[11px] opacity-85">{aProg.pct}%</span>
                  </button>
                );
              })}
            </div>

            <div className="p-2 border-b border-slate-800 space-y-1.5">
              <select
                id="navbar-mobile-topic-select"
                name="mobileActiveTopic"
                aria-label="Seleccionar módulo móvil"
                value={currentTopic?.id || ''}
                onChange={(e) => {
                  const match = topics.find((t) => t.id === e.target.value);
                  if (match) onSelectTopic(match);
                  setPickerSearch('');
                }}
                className="w-full bg-slate-950 border border-slate-800 text-slate-200 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:border-indigo-500"
              >
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {formatTopicOptionLabel(t)}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  id="navbar-mobile-track-select"
                  name="mobileCertificationTrack"
                  aria-label="Seleccionar track móvil"
                  value={selectedTrack}
                  onChange={(e) => onSelectTrack(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 text-slate-200 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-indigo-500"
                >
                  {trackOptions.map((track) => (
                    <option key={track.id} value={track.id}>
                      {track.name}
                    </option>
                  ))}
                </select>

                <input
                  id="navbar-mobile-picker-search"
                  name="mobilePickerSearch"
                  aria-label="Buscar ejercicio móvil"
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Buscar..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="px-3 py-1.5 border-b border-slate-800/80 bg-slate-950/45 flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="text-indigo-300 font-semibold tabular-nums">
                {activeMeta.shortLabel || activeMeta.label}: {activeArenaProg.pct}% ({activeArenaProg.done}/{activeArenaProg.total})
              </span>
              {currentTopic && (
                <span className="text-emerald-300 font-semibold tabular-nums">
                  Módulo: {activeTopicProg.pct}% ({activeTopicProg.done}/{activeTopicProg.total})
                </span>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
              {baseItems.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500">
                  Sin resultados para tu filtro.
                </div>
              ) : (
                baseItems.map((item, idx) => {
                  const isSelected = isQuizArena
                    ? currentQuiz?.id === item.id
                    : currentProblem?.id === item.id;
                  const attempt = isQuizArena ? quizAttempts[item.id] : null;
                  const isDone = isQuizArena
                    ? Boolean(attempt ? attempt.isCorrect : item.lastCorrect)
                    : solvedSet.has(item.id);
                  const isWrong = isQuizArena
                    ? Boolean(attempt ? !attempt.isCorrect : item.attempted && !item.lastCorrect)
                    : false;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (isQuizArena) onSelectQuiz?.(item);
                        else onSelectProblem(item);
                        setShowPicker(false);
                      }}
                      className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 text-xs cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600/20 text-indigo-100'
                          : 'text-slate-200 active:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isDone ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : isWrong ? (
                          <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                        )}
                        <span className="truncate font-medium">
                          {isQuizArena ? `Q${idx + 1}: ${item.question || item.id}` : item.title}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold shrink-0 ${getDifficultyBadgeClass(
                          item.difficulty
                        )}`}
                      >
                        {item.difficulty}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </header>
  );
}
