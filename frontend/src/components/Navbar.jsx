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
      if (showPicker && pickerRef.current && !pickerRef.current.contains(e.target)) {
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
    <header className="h-12 border-b border-slate-800/90 bg-slate-900/95 backdrop-blur-md px-3 flex items-center justify-between gap-2 select-none shrink-0 relative z-40">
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

      {/* Center: Unified Arena / Track / Topic / Problem Picker (Arena view only) */}
      {topView === 'arena' && (
        <div className="relative flex-1 flex justify-center min-w-0 max-w-md mx-auto" ref={pickerRef}>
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
            <div className="absolute left-1/2 -translate-x-1/2 top-10 w-[min(94vw,660px)] rounded-xl border border-slate-700/90 bg-slate-900 shadow-2xl shadow-black/70 overflow-hidden z-50">
              {/* 6-Arena Switcher inside Picker */}
              <div className="p-2.5 border-b border-slate-800 bg-slate-950/60 flex items-center gap-1 overflow-x-auto">
                {ARENAS.map((arena) => {
                  const Icon = ARENA_ICONS[arena.id] || Database;
                  const isActive = activeArena === arena.id;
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
                    </button>
                  );
                })}
                {activeArena === 'sql' && (
                  <span className="ml-auto text-[10px] font-mono text-slate-400 px-1.5 shrink-0">
                    {dialectLabel}
                  </span>
                )}
              </div>

              {/* Filters Row: Track + Topic + Search */}
              <div className="p-2.5 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="relative sm:col-span-4">
                  <Award className="w-3.5 h-3.5 text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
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

                <div className="relative sm:col-span-4">
                  <select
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
                        {t.order != null ? `${String(t.order).padStart(2, '0')}. ` : ''}
                        {t.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 text-slate-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="relative sm:col-span-4">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="Buscar en arena..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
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

      {/* Right: Primary Actions + Telemetry + Overflow Menu */}
      <div className="flex items-center gap-1.5 shrink-0">
        {topView === 'arena' && !isQuizArena && (
          <>
            <button
              type="button"
              onClick={onRun}
              disabled={loading || !currentProblem}
              title="Run visible cases (Ctrl+Enter)"
              className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/80 transition disabled:opacity-45 cursor-pointer"
            >
              <Play className="w-3 h-3 text-sky-400 fill-sky-400" />
              <span className="hidden sm:inline">Run</span>
            </button>

            <button
              type="button"
              onClick={onSubmit}
              disabled={loading || !currentProblem}
              title="Submit solution (Ctrl+Shift+Enter)"
              className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition disabled:opacity-45 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span className="hidden sm:inline">Submit</span>
            </button>
          </>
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
            <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-700/90 bg-slate-900 p-3 shadow-2xl z-50 space-y-3 text-xs">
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
                  <span className="text-[10px] font-mono text-slate-400">{dialectLabel}</span>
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
                    <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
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
    </header>
  );
}
