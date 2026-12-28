import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Flame,
  Image as ImageIcon,
  Maximize2,
  RefreshCw,
  Target,
  X,
} from 'lucide-react';
import { ARENAS, TRACK_LABEL_MAP } from '../constants/arenas.js';
import { formatTextTimes12h, getChartUrl } from '../lib/api.js';

const WEEK_DAYS = [
  { key: 'mon', short: 'L', label: 'Lun', offset: 0 },
  { key: 'tue', short: 'M', label: 'Mar', offset: 1 },
  { key: 'wed', short: 'X', label: 'Mié', offset: 2 },
  { key: 'thu', short: 'J', label: 'Jue', offset: 3 },
  { key: 'fri', short: 'V', label: 'Vie', offset: 4 },
  { key: 'sat', short: 'S', label: 'Sáb', offset: 5 },
  { key: 'sun', short: 'D', label: 'Dom', offset: 6 },
];

const CORE_HABITS = [
  {
    id: 'wake-4am',
    label: 'Despertar 4:00 AM',
    matchFn: (blocks) => blocks.some((b) => /-wake\b|-wake-/.test(b)),
  },
  {
    id: 'uopeople',
    label: 'UoPeople Deep Focus',
    matchFn: (blocks) => blocks.some((b) => /uopeople/.test(b)),
  },
  {
    id: 'arena',
    label: 'Unified Arena Block',
    matchFn: (blocks, s) =>
      blocks.some((b) => /arena/.test(b)) || Number(s?.studyMinutes || 0) >= 45 || Number(s?.exercisesCompleted || 0) > 0,
  },
  {
    id: 'gym-track-b',
    label: 'Track B Gym (L/J/V/S)',
    matchFn: (blocks, _s, dayKey) =>
      dayKey === 'tue' || dayKey === 'wed' || dayKey === 'sun'
        ? blocks.some((b) => /rest|sleep|church/.test(b))
        : blocks.some((b) => /(?:^|-)(?:mon|thu|fri|sat)-gym$/.test(b)),
  },
  {
    id: 'caffeine-cutoff',
    label: 'Cafeína < 11:30 AM',
    matchFn: (blocks, s) =>
      blocks.some((b) => /tigo-am|tigo-continuous|sat-arena|sun-church/.test(b)) || Number(s?.energyRating || 0) >= 3,
  },
  {
    id: 'sleep-7h',
    label: 'Sueño >= 7.0 h',
    matchFn: (blocks) => blocks.some((b) => /sleep/.test(b)),
  },
  {
    id: 'macros-water',
    label: 'Macros 2,145 kcal · 175g P',
    matchFn: (blocks) => blocks.some((b) => /breakfast|lunch|dinner|meal/.test(b)),
  },
];

const CHART_TABS = [
  { id: 'study-hours-trend', label: 'Horas & Energía' },
  { id: 'arena-progress', label: '7 Arenas (4 Pilares)' },
  { id: 'milestone-velocity', label: 'Velocidad de Hitos' },
];

function getWeekDatesIso(referenceIso) {
  const baseStr = String(referenceIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const [y, m, d] = baseStr.split('-').map(Number);
  const dt = y && m && d ? new Date(Date.UTC(y, m - 1, d)) : new Date();
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt.getTime() + diffToMonday * 86400000);
  return WEEK_DAYS.map((wd) => {
    const cur = new Date(monday.getTime() + wd.offset * 86400000);
    const iso = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}-${String(
      cur.getUTCDate()
    ).padStart(2, '0')}`;
    return { ...wd, iso };
  });
}

function RadialDonutGauge({ pct, label, sublabel, color = '#22d3ee', id }) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const r = 34;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-950/80 p-3.5 flex items-center gap-3.5">
      <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0" aria-label={`${label}: ${clamped}%`}>
        <defs>
          <linearGradient id={`grad-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor="#6366f1" />
          </linearGradient>
        </defs>
        <circle cx="42" cy="42" r={r} fill="none" stroke="#1e293b" strokeWidth="8" />
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke={`url(#grad-${id})`}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 42 42)"
          className="transition-all duration-500"
        />
        <text
          x="42"
          y="45"
          textAnchor="middle"
          className="fill-slate-100 font-mono font-bold text-[13px]"
        >
          {Math.round(clamped)}%
        </text>
      </svg>
      <div className="min-w-0">
        <div className="text-[13px] font-bold text-slate-100 truncate">{label}</div>
        <div className="text-xs font-mono text-slate-400 mt-0.5 tabular-nums">{sublabel}</div>
      </div>
    </div>
  );
}

function DottedRingGauge({ pct, label, sublabel, activeColor = '#10b981', dots = 20 }) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const litDots = Math.round((clamped / 100) * dots);
  const cx = 42;
  const cy = 42;
  const radius = 33;

  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-950/80 p-3.5 flex items-center gap-3.5">
      <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0" aria-label={`${label}: ${clamped}%`}>
        {Array.from({ length: dots }).map((_, idx) => {
          const angle = (-Math.PI / 2) + (idx / dots) * (2 * Math.PI);
          const x = cx + radius * Math.cos(angle);
          const y = cy + radius * Math.sin(angle);
          const isLit = idx < litDots;
          return (
            <circle
              key={idx}
              cx={x}
              cy={y}
              r={isLit ? 3.2 : 2.5}
              fill={isLit ? activeColor : '#1e293b'}
            />
          );
        })}
        <text
          x="42"
          y="45"
          textAnchor="middle"
          className="fill-slate-100 font-mono font-bold text-[13px]"
        >
          {Math.round(clamped)}%
        </text>
      </svg>
      <div className="min-w-0">
        <div className="text-[13px] font-bold text-slate-100 truncate">{label}</div>
        <div className="text-xs font-mono text-slate-400 mt-0.5 tabular-nums">{sublabel}</div>
      </div>
    </div>
  );
}

export default function ProgressDashboard({
  phases = [],
  crossArenaMilestones = [],
  telemetrySummary = null,
  sessions = [],
  sessionDate,
  onJumpToArena,
  onOpenRoutineDay,
}) {
  const [selectedChart, setSelectedChart] = useState('study-hours-trend');
  const [chartFormat, setChartFormat] = useState('svg');
  const [chartRefreshTick, setChartRefreshTick] = useState(0);
  const [chartError, setChartError] = useState(false);
  const [chartLoading, setChartLoading] = useState(true);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [habitOverrides, setHabitOverrides] = useState({});

  // Refresh matplotlib charts automatically when sessions or telemetry counts update
  useEffect(() => {
    setChartRefreshTick((t) => t + 1);
    setChartError(false);
    setChartLoading(true);
  }, [sessions, telemetrySummary?.solvedCount, telemetrySummary?.totalSubmissions, selectedChart, chartFormat]);

  useEffect(() => {
    if (!zoomOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setZoomOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomOpen]);

  const moduleStats = useMemo(() => {
    let modulesTotal = 0;
    let readingDone = 0;
    let videoDone = 0;
    let videoQuizPassed = 0;
    let videoQuizTotal = 0;
    let postQuizPassed = 0;
    let postQuizTotal = 0;
    let itemsDone = 0;
    let itemsTotal = 0;

    for (const p of phases) {
      const mods = Array.isArray(p.modules) ? p.modules : [];
      modulesTotal += mods.length;
      for (const m of mods) {
        if (m.readingCompleted) readingDone += 1;
        if (m.videoCompleted) videoDone += 1;
        videoQuizPassed += Number(m.videoQuizPassedCount || 0);
        videoQuizTotal += Number(m.videoQuizTotalCount || 0);
        postQuizPassed += Number(m.postQuizPassedCount || 0);
        postQuizTotal += Number(m.postQuizTotalCount || 0);
      }
      const arenaId = p.arena || p.arenaId;
      const stat = telemetrySummary?.byArena?.[arenaId];
      const target = Number(p.targetCount || stat?.totalProblems || stat?.totalQuestions || 0);
      const done = Number(
        stat
          ? stat.kind === 'quiz'
            ? stat.correctCount ?? 0
            : stat.solvedCount ?? 0
          : p.completedCount ?? 0
      );
      itemsTotal += target;
      itemsDone += done;
    }

    if (modulesTotal === 0) modulesTotal = 62;
    if (itemsTotal === 0) itemsTotal = 238;

    const byArenaStats = telemetrySummary?.byArena || {};
    if (videoQuizTotal === 0 || postQuizTotal === 0) {
      for (const st of Object.values(byArenaStats)) {
        if (videoQuizTotal === 0) {
          videoQuizPassed += Number(st?.videoQuizPassed || 0);
          videoQuizTotal += Number(st?.videoQuizTotal || 0);
        }
        if (postQuizTotal === 0) {
          postQuizPassed += Number(st?.postQuizPassed || 0);
          postQuizTotal += Number(st?.postQuizTotal || 0);
        }
      }
    }

    const miniDone = videoQuizPassed + postQuizPassed;
    const miniTotal = videoQuizTotal + postQuizTotal;

    const readingPct = modulesTotal > 0 ? (readingDone / modulesTotal) * 100 : 0;
    const videoPct = modulesTotal > 0 ? (videoDone / modulesTotal) * 100 : 0;
    const itemsPct = itemsTotal > 0 ? (itemsDone / itemsTotal) * 100 : 0;
    const miniPct = miniTotal > 0 ? (miniDone / miniTotal) * 100 : 0;
    const overallPct = (readingPct + videoPct + itemsPct + (miniTotal > 0 ? miniPct : itemsPct)) / 4;

    return {
      modulesTotal,
      readingDone,
      videoDone,
      itemsDone,
      itemsTotal,
      miniDone,
      miniTotal,
      readingPct,
      videoPct,
      itemsPct,
      miniPct,
      overallPct,
    };
  }, [phases, telemetrySummary]);

  // Ref Image 2: Last 14 sessions sorted chronologically for interactive bar+trend & energy SVG
  const chartSessions = useMemo(() => {
    const clean = (sessions || [])
      .filter((s) => s && (s.sessionDate || s.date))
      .map((s) => ({
        date: String(s.sessionDate || s.date).slice(0, 10),
        hours: Math.max(0, Number(s.studyMinutes || 0) / 60),
        minutes: Math.max(0, Number(s.studyMinutes || 0)),
        exercises: Math.max(0, Number(s.exercisesCompleted || 0)),
        energy:
          s.energyRating != null && s.energyRating !== ''
            ? Math.min(5, Math.max(1, Number(s.energyRating)))
            : null,
        completedBlocks: Array.isArray(s.completedBlocks) ? s.completedBlocks : [],
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
    return clean.slice(-14);
  }, [sessions]);

  const ma3Hours = useMemo(() => {
    return chartSessions.map((_, i) => {
      const slice = chartSessions.slice(Math.max(0, i - 2), i + 1);
      return slice.reduce((acc, s) => acc + s.hours, 0) / slice.length;
    });
  }, [chartSessions]);

  // Ref Image 3: Weekly Habit Matrix (Mon-Sun)
  const weekDaysWithSessions = useMemo(() => {
    const dates = getWeekDatesIso(sessionDate);
    const byDate = new Map();
    for (const s of sessions || []) {
      const d = String(s.sessionDate || s.date || '').slice(0, 10);
      if (d) byDate.set(d, s);
    }
    return dates.map((wd) => {
      const s = byDate.get(wd.iso) || null;
      const blocks = Array.isArray(s?.completedBlocks) ? s.completedBlocks : [];
      return { ...wd, session: s, blocks };
    });
  }, [sessions, sessionDate]);

  const habitGridData = useMemo(() => {
    const rows = CORE_HABITS.map((habit) => {
      const cells = weekDaysWithSessions.map((d) => {
        const overrideKey = `${habit.id}:${d.iso}`;
        const hasOverride = Object.prototype.hasOwnProperty.call(habitOverrides, overrideKey);
        const done = hasOverride
          ? Boolean(habitOverrides[overrideKey])
          : d.session
            ? habit.matchFn(d.blocks, d.session, d.key)
            : false;
        return { ...d, done, overrideKey };
      });
      const count = cells.filter((c) => c.done).length;
      return {
        ...habit,
        cells,
        count,
        pct: Math.round((count / 7) * 100),
      };
    });

    const dailyCompletion = weekDaysWithSessions.map((d, idx) => {
      const doneForDay = rows.filter((r) => r.cells[idx]?.done).length;
      return {
        ...d,
        doneCount: doneForDay,
        pct: Math.round((doneForDay / CORE_HABITS.length) * 100),
      };
    });

    return { rows, dailyCompletion };
  }, [weekDaysWithSessions, habitOverrides]);

  const toggleHabitCell = (overrideKey, currentVal) => {
    setHabitOverrides((prev) => ({
      ...prev,
      [overrideKey]: !currentVal,
    }));
  };

  const trackEntries = useMemo(() => {
    const raw = telemetrySummary?.byTrack || {};
    return Object.entries(raw).map(([id, stat]) => ({
      id,
      name: stat?.name || TRACK_LABEL_MAP[id] || id,
      solved: stat?.solvedCount ?? stat?.solved ?? 0,
      total: stat?.totalCount ?? stat?.totalProblems ?? 0,
      pct: stat?.completionPct ?? 0,
    }));
  }, [telemetrySummary]);

  const activeChartUrl = useMemo(
    () => getChartUrl(selectedChart, chartFormat, chartRefreshTick),
    [selectedChart, chartFormat, chartRefreshTick]
  );

  const handleManualRefreshChart = useCallback(() => {
    setChartError(false);
    setChartLoading(true);
    setChartRefreshTick((t) => t + 1);
  }, []);

  const overallBadgePct = Math.round(moduleStats.overallPct);

  return (
    <div className="space-y-5">
      {/* SECTION 1 (Ref Image 1): 7-Phase Chevron Pipeline + Completeness Callout + 4 Radial/Dotted Gauges */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/55 p-4 sm:p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-[15px] font-bold text-slate-100">
              Pipeline de Maestría (7 Arenas · 62 Módulos · 238 Ítems)
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-300">
            Ventana 2027: 4:00 AM – 10:00 PM
          </span>
        </div>

        {/* Chevron Stepper Pipeline */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {ARENAS.map((arena, idx) => {
            const p = phases.find((ph) => (ph.arena || ph.arenaId) === arena.id);
            const stat = telemetrySummary?.byArena?.[arena.id];
            const total = Number(p?.targetCount || stat?.totalProblems || stat?.totalQuestions || 0);
            const done = Number(
              stat
                ? stat.kind === 'quiz'
                  ? stat.correctCount ?? 0
                  : stat.solvedCount ?? 0
                : p?.completedCount ?? 0
            );
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;
            const isComplete = total > 0 && done >= total;
            const isActive = !isComplete && done > 0;

            return (
              <button
                key={arena.id}
                type="button"
                onClick={() => onJumpToArena?.(arena.id)}
                className={`group relative rounded-lg border px-3 py-2.5 text-left transition cursor-pointer ${
                  isComplete
                    ? 'border-emerald-500/60 bg-emerald-950/35 text-emerald-100'
                    : isActive
                      ? 'border-cyan-400/60 bg-cyan-950/30 text-cyan-100'
                      : 'border-slate-800 bg-slate-950/80 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs font-mono">
                  <span className="font-bold opacity-85">STEP {idx + 1}</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 group-hover:translate-x-0.5 transition" />
                </div>
                <div className="text-[13px] font-bold truncate mt-0.5">{arena.shortLabel}</div>
                <div className="flex items-center justify-between text-xs font-mono mt-1 tabular-nums">
                  <span>
                    {done}/{total}
                  </span>
                  <span className={isComplete ? 'text-emerald-300' : isActive ? 'text-cyan-300' : 'text-slate-400'}>
                    {pct}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Striped Completeness Bar with Floating % Callout Badge */}
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-semibold text-slate-300 uppercase tracking-wider">
              Global Mastery Completeness
            </span>
            <span className="font-mono text-xs text-cyan-300 tabular-nums">
              {moduleStats.itemsDone}/{moduleStats.itemsTotal} ítems · {moduleStats.readingDone}/{moduleStats.modulesTotal} guías
            </span>
          </div>
          <div className="relative pt-7 pb-1">
            <div
              className="absolute top-0 -translate-x-1/2 px-2.5 py-0.5 rounded bg-indigo-500 text-white font-mono font-bold text-xs shadow-md tabular-nums transition-all duration-500"
              style={{ left: `${Math.max(4, Math.min(96, overallBadgePct))}%` }}
            >
              {overallBadgePct}%
            </div>
            <div className="h-3 rounded-full bg-slate-950 border border-slate-800 overflow-hidden relative">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(2, moduleStats.overallPct)}%`,
                  backgroundImage:
                    'repeating-linear-gradient(-45deg, #06b6d4 0px, #06b6d4 8px, #6366f1 8px, #6366f1 16px)',
                }}
              />
            </div>
          </div>
        </div>

        {/* 4 Radial Donut & Dotted Ring % Gauges */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <RadialDonutGauge
            id="reading"
            pct={moduleStats.readingPct}
            label="Step 1 · Teoría Staff"
            sublabel={`${moduleStats.readingDone}/${moduleStats.modulesTotal} lecturas`}
            color="#22d3ee"
          />
          <DottedRingGauge
            pct={moduleStats.videoPct}
            label="Step 2 · Videos Curados"
            sublabel={`${moduleStats.videoDone}/${moduleStats.modulesTotal} vistos`}
            activeColor="#a855f7"
          />
          <RadialDonutGauge
            id="exercises"
            pct={moduleStats.itemsPct}
            label="Step 3 · Ejercicios & Quizzes"
            sublabel={`${moduleStats.itemsDone}/${moduleStats.itemsTotal} completados`}
            color="#10b981"
          />
          <DottedRingGauge
            pct={moduleStats.miniPct}
            label="Mini-Quizzes (Video + Post)"
            sublabel={
              moduleStats.miniTotal > 0
                ? `${moduleStats.miniDone}/${moduleStats.miniTotal} dominados`
                : 'Listo al iniciar módulos'
            }
            activeColor="#f59e0b"
          />
        </div>

        {/* Cross-Arena Readiness Gates (e.g. q1-bairesdev-gate) */}
        {crossArenaMilestones.length > 0 && (
          <div className="space-y-3 pt-1">
            {crossArenaMilestones.map((cm) => (
              <div
                key={cm.id}
                className="rounded-xl border border-amber-500/35 bg-amber-950/15 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-[13px] font-bold text-amber-100">{cm.title}</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-amber-300 tabular-nums">
                    {cm.overallPct ?? 0}% readiness
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(cm.requirements || []).map((req, rIdx) => (
                    <div
                      key={`${cm.id}-${req.arena}-${rIdx}`}
                      className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-200 uppercase font-bold">
                          {req.arena}
                          {Array.isArray(req.topicIds) ? ` (${req.topicIds.length} tópicos)` : ''}
                        </span>
                        <span className={req.met ? 'text-emerald-400 font-bold' : 'text-amber-300'}>
                          {req.current ?? 0}/{req.threshold}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-900 overflow-hidden">
                        <div
                          className={`h-full transition-all ${req.met ? 'bg-emerald-400' : 'bg-amber-400'}`}
                          style={{ width: `${req.progressPct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECTION 2 (Ref Image 2): Full-Width Matplotlib Backend Gallery + Interactive Trend Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Full-Width Backend Matplotlib Analytics Gallery */}
        <div className="lg:col-span-12 rounded-2xl border border-slate-800/90 bg-slate-900/55 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-400" />
              <h3 className="text-[15px] font-bold text-slate-100">
                Galería Matplotlib Backend (Render Servidor)
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {CHART_TABS.map((ct) => (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => setSelectedChart(ct.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition cursor-pointer ${
                    selectedChart === ct.id
                      ? 'bg-indigo-600/25 border-indigo-400/60 text-indigo-100'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {ct.label}
                </button>
              ))}

              <div className="flex items-center rounded-md border border-slate-800 bg-slate-950 p-0.5 text-xs font-mono">
                <button
                  type="button"
                  onClick={() => setChartFormat('svg')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    chartFormat === 'svg' ? 'bg-slate-800 text-cyan-300 font-bold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() => setChartFormat('png')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    chartFormat === 'png' ? 'bg-slate-800 text-cyan-300 font-bold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  PNG
                </button>
              </div>

              <button
                type="button"
                onClick={handleManualRefreshChart}
                title="Refrescar gráfica matplotlib"
                className="p-2 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${chartLoading ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                disabled={chartError}
                onClick={() => setZoomOpen(true)}
                title="Expandir gráfica a pantalla completa"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-mono text-cyan-300 disabled:opacity-40 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Expandir</span>
              </button>

              <a
                href={activeChartUrl}
                download={`unified_arena_${selectedChart}.${chartFormat}`}
                title="Descargar gráfica"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-mono text-emerald-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Guardar</span>
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#020617] min-h-[280px] flex items-center justify-center overflow-hidden relative p-2 sm:p-3">
            {chartError ? (
              <div className="p-6 text-center space-y-2 max-w-md">
                <div className="inline-flex items-center gap-1.5 text-amber-300 text-sm font-mono font-bold">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Servicio matplotlib no disponible temporalmente (HTTP 503)</span>
                </div>
                <p className="text-[13px] text-slate-300 leading-relaxed">
                  Los gráficos interactivos SVG locales siguen activos abajo, bro.
                </p>
              </div>
            ) : (
              <img
                key={activeChartUrl}
                src={activeChartUrl}
                alt={`Gráfica ${selectedChart}`}
                onClick={() => setZoomOpen(true)}
                onLoad={() => setChartLoading(false)}
                onError={() => {
                  setChartLoading(false);
                  setChartError(true);
                }}
                title="Haz clic para expandir la gráfica"
                className="w-full h-auto object-contain rounded-lg cursor-zoom-in"
              />
            )}
            {!chartError && chartLoading && (
              <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center gap-2 text-xs font-mono text-cyan-300 pointer-events-none">
                <ImageIcon className="w-4 h-4 animate-pulse" />
                <span>Renderizando {chartFormat.toUpperCase()}...</span>
              </div>
            )}
          </div>
        </div>

        {/* Bullet-Journal Inspired Interactive SVG Charts */}
        <div className="lg:col-span-12 rounded-2xl border border-slate-800/90 bg-slate-900/55 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Energía, Horas &amp; Consistencia (Últimas {chartSessions.length || 0} sesiones)
              </h3>
            </div>
          </div>

          {chartSessions.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-6 text-center text-[13px] text-slate-300 space-y-1.5">
              <p className="font-semibold text-slate-100">Sin sesiones registradas aún</p>
              <p className="text-slate-400">Registra tu primer bloque en la pestaña Routine para ver la curva de energía y horas.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Top: Energy (1-5) SVG Line Chart */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-3.5">
                <div className="text-xs font-mono text-amber-300 mb-2 flex items-center justify-between">
                  <span>Energía Diaria (1–5)</span>
                  <span className="text-slate-400">4:00 AM – 10:00 PM</span>
                </div>
                <svg viewBox="0 0 360 88" className="w-full h-24" aria-label="Energy trend chart">
                  {[1, 2, 3, 4, 5].map((lv) => {
                    const y = 72 - ((lv - 1) / 4) * 56;
                    return (
                      <line
                        key={lv}
                        x1="22"
                        y1={y}
                        x2="350"
                        y2={y}
                        stroke="#1e293b"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                    );
                  })}
                  {(() => {
                    const pts = chartSessions
                      .map((s, idx) => {
                        if (s.energy == null) return null;
                        const x =
                          chartSessions.length === 1
                            ? 185
                            : 28 + (idx / (chartSessions.length - 1)) * 316;
                        const y = 72 - ((s.energy - 1) / 4) * 56;
                        return { x, y, val: s.energy, date: s.date };
                      })
                      .filter(Boolean);
                    if (pts.length === 0) return null;
                    const polyline = pts.map((p) => `${p.x},${p.y}`).join(' ');
                    return (
                      <>
                        <polyline
                          fill="none"
                          stroke="#f59e0b"
                          strokeWidth="2.2"
                          points={polyline}
                        />
                        {pts.map((p) => (
                          <circle
                            key={p.date}
                            cx={p.x}
                            cy={p.y}
                            r="3.8"
                            fill="#fbbf24"
                            stroke="#020617"
                            strokeWidth="1.2"
                          >
                            <title>{`${p.date}: Energía ${p.val}/5`}</title>
                          </circle>
                        ))}
                      </>
                    );
                  })()}
                </svg>
              </div>

              {/* Bottom: Study Hours Vertical Bar + Moving Average Overlay */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-3.5">
                <div className="text-xs font-mono text-cyan-300 mb-2 flex items-center justify-between">
                  <span>Horas (Barras) + Media 3d</span>
                </div>
                <svg viewBox="0 0 360 124" className="w-full h-32" aria-label="Study hours bar and trend chart">
                  {(() => {
                    const maxH = Math.max(3, ...chartSessions.map((s) => s.hours));
                    const barW = Math.min(20, 290 / Math.max(1, chartSessions.length) - 4);
                    const stepX = 316 / Math.max(1, chartSessions.length);
                    const linePts = chartSessions.map((_, i) => {
                      const x = 28 + i * stepX + barW / 2;
                      const y = 98 - (ma3Hours[i] / maxH) * 82;
                      return `${x},${y}`;
                    });

                    return (
                      <>
                        <line x1="22" y1="98" x2="350" y2="98" stroke="#334155" strokeWidth="1" />
                        {chartSessions.map((s, i) => {
                          const x = 28 + i * stepX;
                          const h = (s.hours / maxH) * 82;
                          const y = 98 - h;
                          return (
                            <g key={s.date}>
                              <rect
                                x={x}
                                y={y}
                                width={barW}
                                height={Math.max(2, h)}
                                rx="3"
                                fill={s.hours >= 2 ? '#10b981' : '#0ea5e9'}
                                opacity="0.88"
                              >
                                <title>{`${s.date}: ${s.hours.toFixed(1)}h (${s.exercises} ej)`}</title>
                              </rect>
                              <text
                                x={x + barW / 2}
                                y="114"
                                textAnchor="middle"
                                className="fill-slate-300 font-mono text-xs"
                              >
                                {s.date.slice(8, 10)}
                              </text>
                            </g>
                          );
                        })}
                        {linePts.length > 1 && (
                          <polyline
                            fill="none"
                            stroke="#a855f7"
                            strokeWidth="2.2"
                            points={linePts.join(' ')}
                          />
                        )}
                      </>
                    );
                  })()}
                </svg>
              </div>

              {/* Consistency Dot Matrix across logged days */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-3.5 space-y-2.5">
                <div className="text-xs font-mono text-emerald-300 flex items-center justify-between">
                  <span>Consistencia ({chartSessions.length} días)</span>
                  <span className="text-slate-400">7 Hábitos</span>
                </div>
                <div className="space-y-2 overflow-x-auto">
                  {CORE_HABITS.map((habit) => (
                    <div key={`dot-${habit.id}`} className="flex items-center gap-2 min-w-[260px]">
                      <span className="w-36 text-xs text-slate-200 truncate shrink-0">
                        {formatTextTimes12h(habit.label)}
                      </span>
                      <div className="flex-1 flex items-center gap-1.5">
                        {chartSessions.map((cs) => {
                          const dayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][
                            new Date(`${cs.date}T12:00:00Z`).getUTCDay()
                          ];
                          const matched = habit.matchFn(
                            cs.completedBlocks,
                            { studyMinutes: cs.minutes, exercisesCompleted: cs.exercises, energyRating: cs.energy },
                            dayKey
                          );
                          return (
                            <span
                              key={`${habit.id}-${cs.date}`}
                              title={`${cs.date} · ${habit.label}: ${matched ? 'Cumplido' : 'Pendiente'}`}
                              className={`w-3 h-3 rounded-full shrink-0 ${
                                matched ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.5)]' : 'bg-slate-800'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 3 (Ref Image 3): Mon-Sun Weekly Habit & Routine Matrix + Right-Side Track Bars */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/55 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <h3 className="text-[15px] font-bold text-slate-100">
              Matriz Semanal de Hábitos y Rutina 2027 (Lun–Dom)
            </h3>
            {Object.keys(habitOverrides).length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-0.5 rounded-full bg-amber-950/60 border border-amber-500/40 text-amber-200">
                <span>Vista previa local</span>
                <button
                  type="button"
                  onClick={() => setHabitOverrides({})}
                  className="underline hover:text-white cursor-pointer"
                >
                  Restablecer
                </button>
              </span>
            )}
          </div>
          <span className="text-xs font-mono text-slate-300">
            {formatTextTimes12h('Despertar 04:00 · Cafeína <11:30 · Track B 4x/sem')}
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left: Top Daily % Bar Chart + Mon-Sun Checkbox Matrix */}
          <div className="xl:col-span-8 space-y-3 overflow-x-auto">
            {/* Top Daily Completion % Mini-Bars aligned strictly with L M X J V S D */}
            <div className="min-w-[520px] grid grid-cols-12 gap-2 items-end px-3 pt-2">
              <div className="col-span-5 text-xs font-mono uppercase tracking-wider text-slate-300">
                Cumplimiento Diario (%)
              </div>
              <div className="col-span-5 grid grid-cols-7 gap-1 items-end h-16 place-items-center">
                {habitGridData.dailyCompletion.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => onOpenRoutineDay?.(d.key, d.iso)}
                    title={`${d.label} (${d.iso}): ${d.pct}%`}
                    className="flex flex-col items-center justify-end h-full w-full gap-1 cursor-pointer group"
                  >
                    <span className="text-xs font-mono text-slate-300 group-hover:text-emerald-300 tabular-nums">
                      {d.pct}%
                    </span>
                    <div className="w-5 h-10 rounded-t bg-slate-950 border border-slate-800 flex items-end overflow-hidden">
                      <div
                        className="w-full bg-gradient-to-t from-emerald-600 to-cyan-400 transition-all duration-300"
                        style={{ height: `${d.pct}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
              <div className="col-span-2 text-right text-xs font-mono text-cyan-300 tabular-nums">
                Prom.{' '}
                {Math.round(
                  habitGridData.dailyCompletion.reduce((acc, d) => acc + d.pct, 0) / 7
                )}
                %
              </div>
            </div>

            {/* Matrix Rows */}
            <div className="min-w-[520px] rounded-xl border border-slate-800 bg-slate-950/80 divide-y divide-slate-800/70">
              <div className="grid grid-cols-12 gap-2 px-3.5 py-2.5 bg-slate-900/80 text-xs font-mono font-bold text-slate-300">
                <div className="col-span-5">HÁBITO / BLOQUE</div>
                <div className="col-span-5 grid grid-cols-7 text-center">
                  {WEEK_DAYS.map((wd) => (
                    <span key={wd.key}>{wd.short}</span>
                  ))}
                </div>
                <div className="col-span-2 text-right">SEMANA</div>
              </div>

              {habitGridData.rows.map((row) => (
                <div
                  key={row.id}
                  className="grid grid-cols-12 gap-2 px-3.5 py-2.5 items-center text-[13px] hover:bg-slate-900/50 transition"
                >
                  <div className="col-span-5 font-medium text-slate-100 truncate">
                    {formatTextTimes12h(row.label)}
                  </div>
                  <div className="col-span-5 grid grid-cols-7 gap-1 place-items-center">
                    {row.cells.map((cell) => {
                      const cbId = `habit-${row.id}-${cell.key}`;
                      return (
                        <button
                          key={cbId}
                          type="button"
                          aria-label={`${row.label} ${cell.label} (${cell.iso})`}
                          aria-pressed={cell.done}
                          onClick={() => toggleHabitCell(cell.overrideKey, cell.done)}
                          className={`w-6 h-6 rounded-md border flex items-center justify-center transition cursor-pointer ${
                            cell.done
                              ? 'bg-emerald-500/25 border-emerald-400/70 text-emerald-300'
                              : 'bg-slate-900 border-slate-800 text-transparent hover:border-slate-600'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      );
                    })}
                  </div>
                  <div className="col-span-2 text-right font-mono text-xs tabular-nums text-emerald-300">
                    {row.count}/7 ({row.pct}%)
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Horizontal Per-Track Progress Bars (Ref Image 3) */}
          <div className="xl:col-span-4 rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-300 font-bold pb-1.5 border-b border-slate-800">
              <Award className="w-4 h-4" />
              <span>Tracks de Certificación ({trackEntries.length})</span>
            </div>

            {trackEntries.length === 0 ? (
              <div className="text-[13px] text-slate-400 py-6 text-center">
                Cargando tracks de certificación...
              </div>
            ) : (
              <div className="space-y-3">
                {trackEntries.map((tr) => (
                  <div key={tr.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-100 font-medium truncate">{tr.name}</span>
                      <span className="font-mono text-amber-300 tabular-nums shrink-0">
                        {tr.solved}/{tr.total} ({tr.pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-300"
                        style={{ width: `${Math.min(100, tr.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Lightbox Zoom Modal */}
      {zoomOpen && !chartError && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vista ampliada de gráfica Matplotlib"
          onClick={() => setZoomOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm p-4 sm:p-8 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-6xl rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5 shadow-2xl space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-bold text-slate-100">
                  {CHART_TABS.find((c) => c.id === selectedChart)?.label || selectedChart} ({chartFormat.toUpperCase()})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={activeChartUrl}
                  download={`unified_arena_${selectedChart}.${chartFormat}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-emerald-300"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar</span>
                </a>
                <button
                  type="button"
                  onClick={() => setZoomOpen(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cerrar</span>
                </button>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#020617] p-2 sm:p-4 flex items-center justify-center">
              <img
                src={activeChartUrl}
                alt={`Gráfica ampliada ${selectedChart}`}
                className="w-full max-h-[80vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
