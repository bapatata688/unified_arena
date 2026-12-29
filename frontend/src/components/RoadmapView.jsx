import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Cloud,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Flame,
  GitBranch,
  Lock,
  Milestone,
  Network,
  Pencil,
  Play,
  RefreshCw,
  Save,
  Search,
  Server,
  Sparkles,
  Square,
  Table2,
  Target,
  Video,
  Workflow,
  XCircle,
} from 'lucide-react';
import { ARENAS, ARENA_MAP, getDifficultyBadgeClass } from '../constants/arenas.js';
import { apiFetch, cachedApiJson, formatTextTimes12h, formatTime12h } from '../lib/api.js';
import ProgressDashboard from './ProgressDashboard.jsx';

const ARENA_ICONS = {
  sql: Database,
  pandas: Table2,
  backend: Server,
  dsa: Cpu,
  'system-design': Network,
  'data-eng': Workflow,
  'gcp-de': Cloud,
};

const DAY_ORDER = [
  { key: 'mon', label: 'Lun', full: 'Lunes (Tigo On-site · Microbús directo al gym + Track B #1 75m)' },
  { key: 'tue', label: 'Mar', full: 'Martes (Tigo On-site · Descanso físico / recuperación SNC)' },
  { key: 'wed', label: 'Mié', full: 'Miércoles (Tigo On-site · Descanso físico + Culto 7:00 PM)' },
  { key: 'thu', label: 'Jue', full: 'Jueves (Tigo Remoto · Track B #2 Lower 80m)' },
  { key: 'fri', label: 'Vie', full: 'Viernes (Tigo 8:00 AM–2:00 PM sin almuerzo · Track B #3 80m + Culto 7:00 PM)' },
  { key: 'sat', label: 'Sáb', full: 'Sábado (Deep Work · Track B #4 90m + Culto 6:00 PM)' },
  { key: 'sun', label: 'Dom', full: 'Domingo (Culto 9:00 AM · Descanso total + Review)' },
];

const CATEGORY_BADGES = {
  tigo: 'bg-blue-500/15 text-blue-300 border-blue-500/35',
  uopeople: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
  arena: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  gym: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
  church: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  transit: 'bg-slate-700/40 text-slate-300 border-slate-600/50',
  sleep: 'bg-indigo-950/80 text-indigo-300 border-indigo-700/50',
  lunch: 'bg-teal-500/15 text-teal-300 border-teal-500/35',
  meal: 'bg-teal-500/15 text-teal-300 border-teal-500/35',
  routine: 'bg-slate-800 text-slate-300 border-slate-700',
  career: 'bg-pink-500/15 text-pink-300 border-pink-500/35',
  rest: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
};

const MILESTONE_STATUS_OPTIONS = [
  { value: 'pending', label: 'Pendiente' },
  { value: 'in_progress', label: 'En Progreso' },
  { value: 'completed', label: 'Completado' },
];

const DEFAULT_GAP_ANALYSIS = [
  {
    id: 'gap-sql-hackerrank',
    area: 'SQL & Certificación HackerRank',
    severity: 'Crítico (Gate #1)',
    finding:
      'Bitácora SQL Arena en 11/36 ejercicios reales (test-harness excluido); HackerRank SQL Advanced pendiente como gate inmediato.',
    action:
      'Completar Phase 1 (36/36 SQL Arena) desbloqueando SQL Basic (12), Intermediate (24) y Advanced (36) + Capstone de 30k filas en PostgreSQL.',
    source: 'sql_arena_tracker + bitacora sql arena',
  },
  {
    id: 'gap-pulselake',
    area: 'Stack Distribuido & Orquestación (PulseLake)',
    severity: 'Alto',
    finding:
      'CVs 01-03 respaldan BigQuery/Dataform SQLX/Cloud Run/IBM DataStage, pero roles Mid DE ($2,000-$3,500 USD) exigen dbt Core, PySpark y Apache Airflow en un pipeline independiente verificable.',
    action:
      'Completar Phase 6 (data-eng: 30 Qs) y construir el proyecto aparte PulseLake (dbt Core + PySpark + Apache Airflow + Parquet/DuckDB + CI), manteniendo FERROSTATS v1 intacto.',
    source: '01_CVs_Produccion_Data_Engineering + Master Profile Doc',
  },
  {
    id: 'gap-efset-writing',
    area: 'Inglés Técnico (EF SET Writing 51 -> 70+)',
    severity: 'Medio-Alto',
    finding:
      'EF SET global 66/100 C1 Advanced (Listening 75 C2, Speaking 69 C1, Reading 67 C1), pero Writing 51 (B2 Upper Intermediate) limita ADRs, PRs y ensayos OMSCS.',
    action:
      'Redactar todos los Insights clave, ADRs de System Design y post-mortems en inglés técnico estructurado (STAR + trade-offs).',
    source: 'Master Profile Doc + EF SET Certificate',
  },
  {
    id: 'gap-omscs-cgpa',
    area: 'UoPeople B.S. CS -> Georgia Tech OMSCS',
    severity: 'Estratégico',
    finding:
      'Admitido UoPeople Term 3 (inicio 28 Ene 2027). Acelerar materias durante Tigo on-site (4:00 AM wake-up) arriesga el CGPA objetivo (>= 3.80/4.00) para Georgia Tech OMSCS.',
    action:
      'Mantener carga estándar sin aceleración, proteger bloques de 4:15 AM y Sábado 5:30 AM, y sostener >= 7.0h de sueño diario.',
    source: 'Master Profile Doc + UoPeople Plan',
  },
  {
    id: 'gap-fitness-nutrition',
    area: 'Recomposición & Energía (4×/sem Track B)',
    severity: 'Operativo',
    finding:
      'Meta 180 -> 164 lb con 2,145 kcal/día, 175g proteína y 3.5L agua. Sesiones reales Track B duran 75–90 min (Fitness Tracker: 72m en 2026-12-14); entrenar 7/7 con 5h tránsito genera fatiga de SNC.',
    action:
      'Track B Gym 4×/sem (Lun 75m microbús directo + 15m caminata a casa, Jue 80m, Vie 80m, Sáb 90m) y Mar/Mié/Dom recuperación + meal prep dominical y corte cafeína 11:30 AM.',
    source: 'Fitness Tracker Sheet',
  },
  {
    id: 'gap-career-ops',
    area: 'Career Ops & Portfolio Live (Mes 4)',
    severity: 'Planificado',
    finding:
      'Career Ops pipeline en pausa controlada durante Q1 (salvo referido interno TELUS GCP) para blindar onboarding Tigo + UoPeople.',
    action:
      'Desplegar unified-arena live (Neon + Render + Vercel) como pieza de portafolio y reactivar aplicaciones automatizadas en Mes 4 (Abril 2027).',
    source: 'Career Ops Sheet + bapatata688.github.io/resume/',
  },
];

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DAY_KEYS_UTC = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_OFFSET_FROM_MONDAY = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
const DAY_LABELS_ES = {
  mon: 'Lunes',
  tue: 'Martes',
  wed: 'Miércoles',
  thu: 'Jueves',
  fri: 'Viernes',
  sat: 'Sábado',
  sun: 'Domingo',
};

function parseIsoDateUtc(isoDate) {
  if (!isoDate) return null;
  const clean = String(isoDate).slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

function formatUtcDateIso(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDayKeyFromIsoDate(isoDate) {
  const dt = parseIsoDateUtc(isoDate);
  if (!dt) return 'mon';
  return DAY_KEYS_UTC[dt.getUTCDay()] || 'mon';
}

function shiftIsoDateToDayOfWeek(isoDate, targetDayKey) {
  const dt = parseIsoDateUtc(isoDate) || parseIsoDateUtc(getTodayIsoDate());
  const currentOffset = DAY_OFFSET_FROM_MONDAY[DAY_KEYS_UTC[dt.getUTCDay()]];
  const targetOffset = DAY_OFFSET_FROM_MONDAY[targetDayKey];
  if (currentOffset == null || targetOffset == null) return formatUtcDateIso(dt);
  const shifted = new Date(dt.getTime() + (targetOffset - currentOffset) * 86400000);
  return formatUtcDateIso(shifted);
}

function formatDayLabelFromIso(isoDate) {
  return DAY_LABELS_ES[getDayKeyFromIsoDate(isoDate)] || 'Lunes';
}

function isQuizArenaId(arenaId) {
  return arenaId === 'system-design' || arenaId === 'data-eng' || arenaId === 'gcp-de';
}

function computePhaseProgress(phase, telemetrySummary, progressState, quizAttempts = {}) {
  const arenaId = phase.arena || phase.arenaId;
  const byArena = telemetrySummary?.byArena;
  let stat = null;
  if (Array.isArray(byArena)) {
    stat = byArena.find((x) => (x.id || x.arena) === arenaId);
  } else if (byArena && typeof byArena === 'object') {
    stat = byArena[arenaId];
  }

  const isQuizArena = isQuizArenaId(arenaId);
  const targetCount =
    phase.targetCount ??
    phase.total ??
    stat?.total ??
    stat?.totalProblems ??
    stat?.totalQuestions ??
    0;
  let completedCount = 0;

  if (isQuizArena) {
    // Merge live quizAttempts (strictly quizKind === 'arena') + phase modules + telemetry
    const liveCorrectIds = new Set();
    for (const [qId, att] of Object.entries(quizAttempts || {})) {
      if (att?.quizKind && att.quizKind !== 'arena') continue;
      if (att?.isCorrect && (!att.arena || att.arena === arenaId)) {
        liveCorrectIds.add(qId);
      }
    }
    if (Array.isArray(phase.modules) && phase.modules.length > 0) {
      const moduleItemIds = new Set();
      for (const mod of phase.modules) {
        for (const item of mod.items || []) {
          moduleItemIds.add(item.id);
        }
      }
      let liveMatches = 0;
      for (const id of moduleItemIds) {
        if (liveCorrectIds.has(id)) liveMatches += 1;
      }
      completedCount = Math.max(
        liveMatches,
        stat?.correctCount ?? stat?.solved ?? 0,
        phase.completedCount ?? 0
      );
    } else if (stat) {
      completedCount = Math.max(
        stat.correctCount ?? stat.answeredCount ?? stat.solved ?? 0,
        liveCorrectIds.size
      );
    } else if (progressState?.quizAttempts) {
      const attempts = Array.isArray(progressState.quizAttempts)
        ? progressState.quizAttempts
        : Object.values(progressState.quizAttempts);
      completedCount = attempts.filter(
        (a) => (!a.quizKind || a.quizKind === 'arena') && a.arena === arenaId && a.isCorrect
      ).length;
    } else {
      completedCount = phase.completedCount ?? 0;
    }
  } else if (stat) {
    completedCount = stat.solved ?? stat.solvedCount ?? 0;
  } else if (phase.completedCount != null) {
    completedCount = phase.completedCount;
  }

  const pct =
    targetCount > 0 ? Math.min(100, Number(((completedCount / targetCount) * 100).toFixed(1))) : 0;

  return { completedCount, targetCount, pct };
}

function getItemCompletionStatus(item, arenaId, solvedProblemSet, quizAttemptsMap, progressState) {
  const isQuiz = isQuizArenaId(arenaId) || item.kind === 'quiz';
  if (!isQuiz) {
    const solved = solvedProblemSet.has(item.id) || Boolean(item.completed);
    return { attempted: solved, isCompleted: solved, isWrong: false };
  }

  const liveAttempt = quizAttemptsMap?.[item.id];
  if (liveAttempt !== undefined) {
    const ok = Boolean(liveAttempt.isCorrect);
    return { attempted: true, isCompleted: ok, isWrong: !ok };
  }

  const stateAttempts = progressState?.quizAttempts;
  const stateAttempt = Array.isArray(stateAttempts)
    ? stateAttempts.find((a) => (a.questionId || a.id) === item.id)
    : stateAttempts?.[item.id];
  if (stateAttempt !== undefined) {
    const ok = Boolean(stateAttempt.isCorrect);
    return { attempted: true, isCompleted: ok, isWrong: !ok };
  }

  if (item.attempted) {
    const ok = Boolean(item.lastCorrect ?? item.completed);
    return { attempted: true, isCompleted: ok, isWrong: !ok };
  }

  if (item.completed) {
    return { attempted: true, isCompleted: true, isWrong: false };
  }

  return { attempted: false, isCompleted: false, isWrong: false };
}

function collectGraphHighlight(modules, focusTopicId) {
  if (!focusTopicId || !Array.isArray(modules) || modules.length === 0) {
    return { ancestors: new Set(), descendants: new Set() };
  }

  const byId = new Map(modules.map((m) => [m.topicId, m]));
  const childrenMap = new Map();
  for (const m of modules) {
    for (const prereq of m.prerequisites || []) {
      if (!childrenMap.has(prereq)) childrenMap.set(prereq, []);
      childrenMap.get(prereq).push(m.topicId);
    }
  }

  const ancestors = new Set();
  const upStack = [...(byId.get(focusTopicId)?.prerequisites || [])];
  while (upStack.length > 0) {
    const cur = upStack.pop();
    if (!cur || ancestors.has(cur)) continue;
    ancestors.add(cur);
    const node = byId.get(cur);
    if (node) {
      for (const p of node.prerequisites || []) {
        if (!ancestors.has(p)) upStack.push(p);
      }
    }
  }

  const descendants = new Set();
  const downStack = [...(childrenMap.get(focusTopicId) || [])];
  while (downStack.length > 0) {
    const cur = downStack.pop();
    if (!cur || descendants.has(cur)) continue;
    descendants.add(cur);
    for (const child of childrenMap.get(cur) || []) {
      if (!descendants.has(child)) downStack.push(child);
    }
  }

  return { ancestors, descendants };
}

export default function RoadmapView({
  telemetrySummary,
  progressState,
  quizAttempts = {},
  writeProtected = false,
  ownerUnlocked = false,
  onOpenTelemetry,
  onJumpToArena,
  onLaunchRoadmapItem,
  onExportBitacora,
}) {
  const [subTab, setSubTab] = useState('roadmap'); // 'roadmap' | 'milestones' | 'routine' | 'gaps'
  const [activeRoadmapArena, setActiveRoadmapArena] = useState('sql');

  const [roadmap, setRoadmap] = useState(null);
  const [routine, setRoutine] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [slowColdStart, setSlowColdStart] = useState(false);
  const [loadError, setLoadError] = useState(null);

  // Fallback catalog cache if phase.modules is temporarily absent
  const [fallbackCatalogByArena, setFallbackCatalogByArena] = useState({});

  // Interactive Skill-Tree & Breakdown controls
  const [hoveredModuleId, setHoveredModuleId] = useState(null);
  const [selectedModuleId, setSelectedModuleId] = useState(null);
  const [moduleFilter, setModuleFilter] = useState('all'); // 'all' | 'pending' | 'completed'
  const [moduleSearch, setModuleSearch] = useState('');
  const [expandedModules, setExpandedModules] = useState({});

  // SVG DAG connector measurement & inner scroll container
  const scrollContainerRef = useRef(null);
  const graphContainerRef = useRef(null);
  const nodeRefs = useRef({});
  const moduleCardRefs = useRef({});
  const sessionFormRef = useRef(null);
  const exercisesInputRef = useRef(null);
  const skipHydrateRef = useRef(false);
  const [graphEdges, setGraphEdges] = useState([]);

  // Scroll strictly inside RoadmapView's own overflow-y container so the outer h-screen shell/Navbar NEVER scrolls
  const scrollWithinContainer = useCallback((targetEl, offsetPx = 12) => {
    const container = scrollContainerRef.current;
    if (!container || !targetEl) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    const nextTop = container.scrollTop + (targetRect.top - containerRect.top) - offsetPx;
    container.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
  }, []);

  // Milestone editing state
  const [milestoneOverrides, setMilestoneOverrides] = useState({});
  const [milestoneNotes, setMilestoneNotes] = useState({});
  const [savingMilestoneId, setSavingMilestoneId] = useState(null);
  const [milestoneBanner, setMilestoneBanner] = useState(null);

  // Weekly Routine + Daily Session Tracker state
  const [selectedDay, setSelectedDay] = useState(() => getDayKeyFromIsoDate(getTodayIsoDate()));
  const [sessionDate, setSessionDate] = useState(() => getTodayIsoDate());
  const [completedBlocks, setCompletedBlocks] = useState([]);
  const [studyMinutes, setStudyMinutes] = useState(120);
  const [exercisesCompleted, setExercisesCompleted] = useState(0);
  const [energyRating, setEnergyRating] = useState(4);
  const [sessionNotes, setSessionNotes] = useState('');
  const [editingDate, setEditingDate] = useState(null);
  const [confirmingSave, setConfirmingSave] = useState(false);
  const [savingSession, setSavingSession] = useState(false);
  const [sessionBanner, setSessionBanner] = useState(null);
  const [openVideosByModule, setOpenVideosByModule] = useState({});
  const [openMilestoneEvidence, setOpenMilestoneEvidence] = useState({});
  const [openRoutineMeta, setOpenRoutineMeta] = useState(false);
  const [openGaps, setOpenGaps] = useState({});

  const loadAllData = useCallback(async ({ force = false } = {}) => {
    setLoading(true);
    setLoadError(null);
    setSlowColdStart(false);
    const slowTimer = setTimeout(() => setSlowColdStart(true), 2500);
    try {
      const [rmRes, rtRes, ssRes] = await Promise.allSettled([
        cachedApiJson('/api/roadmap', { ttlMs: 30_000, force }),
        cachedApiJson('/api/routine', { ttlMs: 300_000, force }),
        cachedApiJson('/api/sessions', { ttlMs: 30_000, force }),
      ]);

      if (rmRes.status === 'rejected' && rtRes.status === 'rejected') {
        throw rmRes.reason || rtRes.reason || new Error('Failed to load roadmap data');
      }

      if (rmRes.status === 'fulfilled' && rmRes.value) {
        setRoadmap(rmRes.value);
      }
      if (rtRes.status === 'fulfilled' && rtRes.value) {
        setRoutine(rtRes.value);
      }
      if (ssRes.status === 'fulfilled' && ssRes.value) {
        const ss = ssRes.value;
        const list = Array.isArray(ss) ? ss : ss?.sessions || [];
        setSessions(list);
      }
    } catch (err) {
      setLoadError(`Error cargando datos de Roadmap/Rutina: ${err.message}`);
    } finally {
      clearTimeout(slowTimer);
      setSlowColdStart(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Hydrate milestone state from progressState or roadmap
  useEffect(() => {
    const rawMilestones = progressState?.milestones;
    if (!rawMilestones) return;
    const statusMap = {};
    const noteMap = {};
    if (Array.isArray(rawMilestones)) {
      for (const m of rawMilestones) {
        if (m.milestoneId || m.id) {
          const id = m.milestoneId || m.id;
          if (m.status) statusMap[id] = m.status;
          if (m.evidenceNote != null) noteMap[id] = m.evidenceNote;
        }
      }
    } else if (typeof rawMilestones === 'object') {
      for (const [id, m] of Object.entries(rawMilestones)) {
        if (m?.status) statusMap[id] = m.status;
        if (m?.evidenceNote != null) noteMap[id] = m.evidenceNote;
      }
    }
    setMilestoneOverrides((prev) => ({ ...statusMap, ...prev }));
    setMilestoneNotes((prev) => ({ ...noteMap, ...prev }));
  }, [progressState]);

  const hydrateSessionForDate = useCallback(
    (isoDate, { preserveEditMode = false, sessionsOverride = null } = {}) => {
      const cleanDate = String(isoDate || getTodayIsoDate()).slice(0, 10);
      const list = sessionsOverride || sessions;
      const match = list.find((s) => String(s.sessionDate || s.date || '').startsWith(cleanDate));
      if (match) {
        setCompletedBlocks(Array.isArray(match.completedBlocks) ? match.completedBlocks : []);
        setStudyMinutes(match.studyMinutes ?? 120);
        setExercisesCompleted(match.exercisesCompleted ?? 0);
        setEnergyRating(match.energyRating ?? 4);
        setSessionNotes(match.sessionNotes || '');
      } else {
        setCompletedBlocks([]);
        setStudyMinutes(120);
        setExercisesCompleted(0);
        setEnergyRating(4);
        setSessionNotes('');
      }
      if (!preserveEditMode) {
        setEditingDate(null);
      }
      setConfirmingSave(false);
      return match || null;
    },
    [sessions]
  );

  // Hydrate daily session form only when NOT actively editing (never overwrite manual edits)
  useEffect(() => {
    const dayKey = getDayKeyFromIsoDate(sessionDate);
    setSelectedDay(dayKey);
    if (skipHydrateRef.current) {
      skipHydrateRef.current = false;
      return;
    }
    if (editingDate === sessionDate) {
      return;
    }
    hydrateSessionForDate(sessionDate, { preserveEditMode: false });
  }, [sessionDate, sessions, editingDate, hydrateSessionForDate]);

  const phases = useMemo(() => {
    if (Array.isArray(roadmap?.phases) && roadmap.phases.length > 0) {
      return roadmap.phases;
    }
    return [
      {
        id: 'phase-1-sql',
        order: 1,
        arena: 'sql',
        title: 'Phase 1 — SQL Mastery & Relational Algebra',
        targetCount: 36,
        unit: 'problemas',
        description:
          '0 -> 36 ejercicios SQL (3VL, Anti-joins, Window Functions, CTEs recursivas, Gaps & Islands).',
        milestones: [
          { id: 'hr-sql-basic', title: 'HackerRank SQL (Basic)', threshold: 12, type: 'certification' },
          { id: 'hr-sql-intermediate', title: 'HackerRank SQL (Intermediate)', threshold: 24, type: 'certification' },
          { id: 'hr-sql-advanced', title: 'HackerRank SQL (Advanced)', threshold: 36, type: 'certification' },
          {
            id: 'capstone-1-sql',
            title: 'Capstone 1: 30k-Row Credit Risk PostgreSQL EXPLAIN ANALYZE Dossier',
            threshold: 36,
            type: 'capstone',
          },
        ],
      },
      {
        id: 'phase-2-pandas',
        order: 2,
        arena: 'pandas',
        title: 'Phase 2 — Vectorized Python & Pandas',
        targetCount: 24,
        unit: 'problemas',
        description: '0 -> 24 ejercicios Pandas/PyArrow sin bucles por fila (AST Guard).',
        milestones: [
          { id: 'hr-python-basic', title: 'HackerRank Python (Basic)', threshold: 12, type: 'certification' },
          {
            id: 'capstone-2-pandas',
            title: 'Capstone 2: Zero-Loop PyArrow ETL & Memory Downcasting Benchmark',
            threshold: 24,
            type: 'capstone',
          },
        ],
      },
      {
        id: 'phase-3-backend',
        order: 3,
        arena: 'backend',
        title: 'Phase 3 — Backend, REST APIs & FastAPI',
        targetCount: 24,
        unit: 'problemas',
        description: '0 -> 24 ejercicios REST Client (paginación/backoff) + FastAPI Pydantic ASGI.',
        milestones: [
          { id: 'hr-rest-api', title: 'HackerRank REST API (Intermediate)', threshold: 16, type: 'certification' },
          {
            id: 'capstone-3-backend',
            title: 'Capstone 3: Resilient Cursor-Paginated Ingestion Client + FastAPI Service',
            threshold: 24,
            type: 'capstone',
          },
        ],
      },
      {
        id: 'phase-4-dsa',
        order: 4,
        arena: 'dsa',
        title: 'Phase 4 — DSA & Software Engineering Core',
        targetCount: 44,
        unit: 'problemas',
        description: '0 -> 44 ejercicios Blind 75 / FAANG (Arrays, Graphs, Heaps, Tries, DP).',
        milestones: [
          { id: 'hr-ps-basic', title: 'HackerRank Problem Solving (Basic)', threshold: 15, type: 'certification' },
          { id: 'hr-ps-intermediate', title: 'HackerRank Problem Solving (Intermediate)', threshold: 30, type: 'certification' },
          { id: 'hr-swe', title: 'HackerRank Software Engineer (SWE)', threshold: 44, type: 'certification' },
          {
            id: 'capstone-4-dsa',
            title: 'Capstone 4: Timed 45-Min Live Coding Mock Suite',
            threshold: 44,
            type: 'capstone',
          },
        ],
      },
      {
        id: 'phase-5-sd',
        order: 5,
        arena: 'system-design',
        title: 'Phase 5 — System Design (DE & SWE)',
        targetCount: 40,
        unit: 'preguntas',
        description: '0 -> 40 escenarios de arquitectura, capacidad, lakehouse, streaming y confiabilidad.',
        milestones: [
          {
            id: 'capstone-5-sd',
            title: 'Capstone 5: Medallion Streaming Platform ADR + Back-of-the-Envelope Capacity Plan',
            threshold: 40,
            type: 'capstone',
          },
        ],
      },
      {
        id: 'phase-6-data-eng',
        order: 6,
        arena: 'data-eng',
        title: 'Phase 6 — Data Eng (dbt Core · PySpark · Airflow)',
        targetCount: 30,
        unit: 'preguntas',
        description:
          'Stack open-source cloud-agnostic: dbt Core (modelado, tests, CI), PySpark (Catalyst, skew, lakehouse) y Apache Airflow (DAGs idempotentes, ops).',
        milestones: [
          {
            id: 'cert-dbt-core',
            title: 'dbt Analytics Engineering Certification',
            threshold: 10,
            type: 'certification',
            afterModuleId: 'de-dbt-testing-ci-governance',
          },
          {
            id: 'cert-databricks-tf',
            title: 'Opcionales post-Spark: Databricks DE Associate / Terraform Associate',
            threshold: 30,
            type: 'recommendation',
            afterModuleId: 'de-pyspark-joins-skew-lakehouse',
          },
          {
            id: 'capstone-6-pulselake',
            title: 'Capstone 6: PulseLake (Standalone dbt Core + PySpark + Apache Airflow + Parquet/DuckDB + CI)',
            threshold: 30,
            type: 'capstone',
            afterModuleId: 'de-airflow-production-ops',
          },
        ],
      },
      {
        id: 'phase-7-gcp-pde',
        order: 7,
        arena: 'gcp-de',
        title: 'Phase 7 — GCP ADP -> Professional Data Engineer',
        targetCount: 40,
        unit: 'preguntas',
        description:
          'Puente desde GCP Associate Data Practitioner (23e3584a246f4c149f26fea03cebcbbb) hacia GCP Professional Data Engineer (BigQuery, Pub/Sub, Dataflow, IAM, FinOps).',
        milestones: [
          {
            id: 'cert-gcp-pde',
            title: 'Google Cloud Professional Data Engineer (PDE)',
            threshold: 40,
            type: 'certification',
            afterModuleId: 'gcp-pde-ml-vertex-exam',
          },
          {
            id: 'capstone-7-gcp-pde',
            title: 'Capstone 7: GCP PDE Production Architecture Case Studies & Migration Blueprint',
            threshold: 40,
            type: 'capstone',
            afterModuleId: 'gcp-pde-ml-vertex-exam',
          },
        ],
      },
    ];
  }, [roadmap]);

  const activePhase = useMemo(
    () => phases.find((p) => (p.arena || p.arenaId) === activeRoadmapArena) || phases[0],
    [phases, activeRoadmapArena]
  );

  // Graceful fallback if phase.modules is not yet present in /api/roadmap
  useEffect(() => {
    if (!activePhase) return;
    if (Array.isArray(activePhase.modules) && activePhase.modules.length > 0) return;
    const arenaId = activePhase.arena || activePhase.arenaId;
    if (!arenaId || fallbackCatalogByArena[arenaId]) return;

    const isQuiz = isQuizArenaId(arenaId);
    let cancelled = false;
    (async () => {
      try {
        const [topicsList, rawItems] = await Promise.all([
          cachedApiJson(`/api/topics?arena=${encodeURIComponent(arenaId)}`, { ttlMs: 300_000 }),
          cachedApiJson(
            `/api/${isQuiz ? 'quizzes' : 'problems'}?arena=${encodeURIComponent(arenaId)}`,
            { ttlMs: 300_000 }
          ),
        ]);
        const itemsList = Array.isArray(rawItems) ? rawItems : rawItems?.quizzes || [];

        const synthesized = topicsList.map((t, idx) => {
          const topicItems = itemsList
            .filter((it) => it.topicId === t.id)
            .map((it, itemIdx) => ({
              order: itemIdx + 1,
              id: it.id,
              kind: isQuiz ? 'quiz' : 'problem',
              title: it.title || it.question?.slice(0, 72) || it.id,
              difficulty: it.difficulty || 'Medium',
              summary:
                it.summary ||
                (isQuiz
                  ? `Escenario práctico de ${t.title} enfocado en trade-offs y decisiones de producción.`
                  : `Ejercicio práctico de ${t.title} (${it.difficulty || 'Medium'}).`),
              attempted: it.attempted,
              lastCorrect: it.lastCorrect,
            }));
          return {
            order: t.order ?? idx + 1,
            topicId: t.id,
            title: t.title,
            summary: t.summary || t.subtitle || `Módulo ${idx + 1} de ${arenaId}.`,
            prerequisites: idx === 0 ? [] : [topicsList[idx - 1].id],
            tier: idx,
            youtubeVideos: [],
            items: topicItems,
          };
        });
        if (!cancelled) {
          setFallbackCatalogByArena((prev) => ({ ...prev, [arenaId]: synthesized }));
        }
      } catch {
        // Ignore fallback failure
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activePhase, fallbackCatalogByArena]);

  const activeModules = useMemo(() => {
    const arenaId = activePhase?.arena || activePhase?.arenaId || activeRoadmapArena;
    const raw =
      Array.isArray(activePhase?.modules) && activePhase.modules.length > 0
        ? activePhase.modules
        : fallbackCatalogByArena[arenaId] || [];
    return [...raw].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [activePhase, activeRoadmapArena, fallbackCatalogByArena]);

  const solvedProblemSet = useMemo(
    () => new Set(telemetrySummary?.solvedProblems || []),
    [telemetrySummary]
  );

  // Enrich activeModules with live completion counts & tier grouping
  const enrichedModules = useMemo(() => {
    const arenaId = activePhase?.arena || activePhase?.arenaId || activeRoadmapArena;
    const moduleStats = {};

    const list = activeModules.map((mod) => {
      const items = [...(mod.items || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      let completedCount = 0;
      const enrichedItems = items.map((item) => {
        const st = getItemCompletionStatus(
          item,
          arenaId,
          solvedProblemSet,
          quizAttempts,
          progressState
        );
        if (st.isCompleted) completedCount += 1;
        return { ...item, ...st };
      });
      const totalCount = enrichedItems.length || mod.totalCount || 0;
      const finalCompleted =
        enrichedItems.length > 0 ? completedCount : mod.completedCount ?? 0;
      const pct =
        totalCount > 0 ? Math.min(100, Math.round((finalCompleted / totalCount) * 100)) : 0;
      const state =
        totalCount > 0 && finalCompleted >= totalCount
          ? 'completed'
          : finalCompleted > 0
            ? 'in_progress'
            : 'available';

      moduleStats[mod.topicId] = { completedCount: finalCompleted, totalCount, state };
      return {
        ...mod,
        items: enrichedItems,
        completedCount: finalCompleted,
        totalCount,
        pct,
        state,
      };
    });

    return list.map((mod) => {
      const prereqs = mod.prerequisites || [];
      const prereqsMet = prereqs.every(
        (pid) => moduleStats[pid]?.state === 'completed'
      );
      return {
        ...mod,
        prereqsMet,
      };
    });
  }, [activeModules, activePhase, activeRoadmapArena, solvedProblemSet, quizAttempts, progressState]);

  // Reset selected module & expand first active/incomplete module when switching arenas
  useEffect(() => {
    setHoveredModuleId(null);
    setSelectedModuleId(null);
    setModuleSearch('');
    setModuleFilter('all');
    if (enrichedModules.length > 0) {
      const firstActive =
        enrichedModules.find((m) => m.state !== 'completed') || enrichedModules[0];
      setExpandedModules({ [firstActive.topicId]: true });
    }
  }, [activeRoadmapArena]); // eslint-disable-line react-hooks/exhaustive-deps

  // Group modules by tier for the NeetCode-style skill-tree layout
  const tiers = useMemo(() => {
    const byTier = new Map();
    for (const mod of enrichedModules) {
      const t = mod.tier ?? 0;
      if (!byTier.has(t)) byTier.set(t, []);
      byTier.get(t).push(mod);
    }
    return Array.from(byTier.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([tier, mods]) => ({
        tier,
        modules: mods.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
      }));
  }, [enrichedModules]);

  // Measure node positions to render crisp SVG bezier connectors between prerequisites and dependents
  const recomputeEdges = useCallback(() => {
    const container = graphContainerRef.current;
    if (!container || enrichedModules.length === 0) {
      setGraphEdges([]);
      return;
    }
    const containerRect = container.getBoundingClientRect();
    if (containerRect.width === 0 || containerRect.height === 0) return;

    const nextEdges = [];
    for (const mod of enrichedModules) {
      const toEl = nodeRefs.current[mod.topicId];
      if (!toEl) continue;
      const toRect = toEl.getBoundingClientRect();
      const toX = toRect.left - containerRect.left + toRect.width / 2;
      const toY = toRect.top - containerRect.top;

      for (const prereqId of mod.prerequisites || []) {
        const fromEl = nodeRefs.current[prereqId];
        if (!fromEl) continue;
        const fromRect = fromEl.getBoundingClientRect();
        const fromX = fromRect.left - containerRect.left + fromRect.width / 2;
        const fromY = fromRect.bottom - containerRect.top;
        const dy = Math.max(20, Math.abs(toY - fromY) * 0.55);
        const path = `M ${fromX} ${fromY} C ${fromX} ${fromY + dy}, ${toX} ${toY - dy}, ${toX} ${toY}`;
        nextEdges.push({
          id: `${prereqId}->${mod.topicId}`,
          from: prereqId,
          to: mod.topicId,
          path,
        });
      }
    }
    setGraphEdges(nextEdges);
  }, [enrichedModules]);

  useLayoutEffect(() => {
    if (subTab !== 'roadmap') return;
    const raf = requestAnimationFrame(recomputeEdges);
    const container = graphContainerRef.current;
    let observer = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => recomputeEdges());
      observer.observe(container);
    }
    window.addEventListener('resize', recomputeEdges);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', recomputeEdges);
    };
  }, [recomputeEdges, subTab, tiers]);

  const focusModuleId = hoveredModuleId || selectedModuleId;
  const { ancestors, descendants } = useMemo(
    () => collectGraphHighlight(enrichedModules, focusModuleId),
    [enrichedModules, focusModuleId]
  );

  // Global coding + quiz totals across all 7 arenas
  const globalTotals = useMemo(() => {
    let codingSolved = 0;
    let codingTotal = 0;
    let quizSolved = 0;
    let quizTotal = 0;

    for (const p of phases) {
      const aId = p.arena || p.arenaId;
      const prog = computePhaseProgress(p, telemetrySummary, progressState, quizAttempts);
      if (isQuizArenaId(aId)) {
        quizSolved += prog.completedCount;
        quizTotal += prog.targetCount;
      } else {
        codingSolved += prog.completedCount;
        codingTotal += prog.targetCount;
      }
    }

    if (codingTotal === 0) codingTotal = telemetrySummary?.totalCatalogProblems ?? 128;
    if (quizTotal === 0) quizTotal = 110;
    const totalSolved = codingSolved + quizSolved;
    const totalAll = codingTotal + quizTotal;
    const pct = totalAll > 0 ? Math.min(100, Number(((totalSolved / totalAll) * 100).toFixed(1))) : 0;

    return { codingSolved, codingTotal, quizSolved, quizTotal, totalSolved, totalAll, pct };
  }, [phases, telemetrySummary, progressState, quizAttempts]);

  // Filtered modules for breakdown list
  const filteredModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    return enrichedModules.filter((mod) => {
      if (moduleFilter === 'completed' && mod.state !== 'completed') return false;
      if (moduleFilter === 'pending' && mod.state === 'completed') return false;
      if (!q) return true;
      if (mod.title?.toLowerCase().includes(q) || mod.summary?.toLowerCase().includes(q)) {
        return true;
      }
      return (mod.items || []).some(
        (it) =>
          it.title?.toLowerCase().includes(q) ||
          it.summary?.toLowerCase().includes(q) ||
          it.id?.toLowerCase().includes(q)
      );
    });
  }, [enrichedModules, moduleFilter, moduleSearch]);

  const handleNodeClick = (topicId) => {
    setSelectedModuleId(topicId);
    setExpandedModules((prev) => ({ ...prev, [topicId]: true }));
    setModuleFilter('all');
    setModuleSearch('');
    requestAnimationFrame(() => {
      scrollWithinContainer(moduleCardRefs.current[topicId], 12);
    });
  };

  const handleExpandAll = () => {
    const next = {};
    for (const m of enrichedModules) next[m.topicId] = true;
    setExpandedModules(next);
  };

  const handleCollapseAll = () => {
    setExpandedModules({});
  };

  const launchItem = ({ arena, topicId, itemId, kind, initialLeftTab }) => {
    if (onLaunchRoadmapItem) {
      onLaunchRoadmapItem({ arena, topicId, itemId, kind, initialLeftTab });
    } else if (onJumpToArena) {
      onJumpToArena(arena);
    }
  };

  const gapItems = useMemo(() => {
    const raw = roadmap?.gapAnalysis || routine?.gapAnalysis;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    return DEFAULT_GAP_ANALYSIS;
  }, [roadmap, routine]);

  const topLevelMilestones = useMemo(() => {
    if (!Array.isArray(roadmap?.milestones)) return [];
    return roadmap.milestones;
  }, [roadmap]);

  const getMilestonesForPhase = (phase) => {
    if (Array.isArray(phase.milestones) && phase.milestones.length > 0) {
      return phase.milestones;
    }
    return topLevelMilestones.filter((m) => m.phaseId === phase.id || m.arena === phase.arena);
  };

  const handleSaveMilestone = async (milestoneId, nextStatus, nextNote) => {
    setSavingMilestoneId(milestoneId);
    setMilestoneBanner(null);
    try {
      const res = await apiFetch('/api/roadmap/milestone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          milestoneId,
          status: nextStatus,
          evidenceNote: nextNote ?? '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setMilestoneBanner({
          type: 'warning',
          text: 'Visitor Mode (401): Desbloquea la Owner Key en la barra superior para persistir hitos en Neon DB.',
        });
        return;
      }
      if (!res.ok) {
        setMilestoneBanner({
          type: 'error',
          text: data.error || `No se pudo guardar hito (HTTP ${res.status})`,
        });
        return;
      }
      setMilestoneOverrides((prev) => ({ ...prev, [milestoneId]: nextStatus }));
      setMilestoneBanner({
        type: 'success',
        text: `Hito '${milestoneId}' guardado (${nextStatus}).`,
      });
    } catch (err) {
      setMilestoneBanner({
        type: 'error',
        text: `Error de red al guardar hito: ${err.message}`,
      });
    } finally {
      setSavingMilestoneId(null);
    }
  };

  const daySchedule = useMemo(() => {
    const daysObj = routine?.days || {};
    return Array.isArray(daysObj[selectedDay]) ? daysObj[selectedDay] : [];
  }, [routine, selectedDay]);

  const toggleBlockCompletion = (blockId) => {
    setConfirmingSave(false);
    setCompletedBlocks((prev) =>
      prev.includes(blockId) ? prev.filter((id) => id !== blockId) : [...prev, blockId]
    );
  };

  const handleSelectDayTab = (dayKey) => {
    const nextDate = shiftIsoDateToDayOfWeek(sessionDate, dayKey);
    setSelectedDay(dayKey);
    setSessionDate(nextDate);
    setConfirmingSave(false);
    setSessionBanner(null);
  };

  const handleSessionDateChange = (nextIsoDate) => {
    if (!nextIsoDate) return;
    setSessionDate(nextIsoDate);
    setSelectedDay(getDayKeyFromIsoDate(nextIsoDate));
    setConfirmingSave(false);
    setSessionBanner(null);
  };

  const handleEditSession = (sessionRow) => {
    const cleanDate = String(sessionRow?.sessionDate || sessionRow?.date || '').slice(0, 10);
    if (!cleanDate) return;
    skipHydrateRef.current = true;
    setSessionDate(cleanDate);
    setSelectedDay(getDayKeyFromIsoDate(cleanDate));
    setCompletedBlocks(Array.isArray(sessionRow.completedBlocks) ? sessionRow.completedBlocks : []);
    setStudyMinutes(sessionRow.studyMinutes ?? 120);
    setExercisesCompleted(sessionRow.exercisesCompleted ?? 0);
    setEnergyRating(sessionRow.energyRating ?? 4);
    setSessionNotes(sessionRow.sessionNotes || '');
    setEditingDate(cleanDate);
    setConfirmingSave(false);
    setSessionBanner(null);
    requestAnimationFrame(() => {
      scrollWithinContainer(sessionFormRef.current, 12);
      exercisesInputRef.current?.focus({ preventScroll: true });
    });
  };

  const handleCancelEdit = () => {
    setEditingDate(null);
    setConfirmingSave(false);
    hydrateSessionForDate(sessionDate, { preserveEditMode: false });
  };

  const existingSessionForDate = useMemo(
    () =>
      sessions.find(
        (s) => String(s.sessionDate || s.date || '').slice(0, 10) === String(sessionDate).slice(0, 10)
      ) || null,
    [sessions, sessionDate]
  );

  const handleRequestSaveConfirm = () => {
    setSessionBanner(null);
    setConfirmingSave(true);
  };

  const handleSaveSession = async () => {
    setSavingSession(true);
    setSessionBanner(null);
    const wasEditing = Boolean(editingDate === sessionDate || existingSessionForDate);
    const cleanExercises = Math.max(0, Math.min(500, Number(exercisesCompleted) || 0));
    const cleanMinutes = Math.max(0, Math.min(720, Number(studyMinutes) || 0));
    const cleanEnergy = Math.max(1, Math.min(5, Number(energyRating) || 3));
    try {
      const res = await apiFetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionDate,
          completedBlocks,
          studyMinutes: cleanMinutes,
          exercisesCompleted: cleanExercises,
          energyRating: cleanEnergy,
          sessionNotes: sessionNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setConfirmingSave(false);
        setSessionBanner({
          type: 'warning',
          text: 'Visitor Mode (401): Desbloquea la Owner Key para guardar sesiones diarias en Neon DB.',
        });
        return;
      }
      if (!res.ok) {
        setConfirmingSave(false);
        setSessionBanner({
          type: 'error',
          text: data.error || `Error al guardar sesión (HTTP ${res.status})`,
        });
        return;
      }
      setConfirmingSave(false);
      setEditingDate(null);
      setSessionBanner({
        type: 'success',
        text: `${wasEditing ? 'Sesión actualizada' : 'Sesión guardada'}: ${formatDayLabelFromIso(sessionDate)} ${sessionDate} (${cleanExercises} ej · ${cleanMinutes} min · E:${cleanEnergy}/5).`,
      });
      try {
        const ss = await cachedApiJson('/api/sessions', { ttlMs: 30_000, force: true });
        setSessions(Array.isArray(ss) ? ss : ss?.sessions || []);
      } catch {
        // Ignore background refresh error after save
      }
    } catch (err) {
      setConfirmingSave(false);
      setSessionBanner({
        type: 'error',
        text: `Error de red al guardar sesión: ${err.message}`,
      });
    } finally {
      setSavingSession(false);
    }
  };

  const activeArenaId = activePhase?.arena || activePhase?.arenaId || activeRoadmapArena;
  const activeArenaMeta = ARENA_MAP[activeArenaId] || ARENA_MAP.sql;
  const isActiveQuizArena = activeArenaMeta.kind === 'quiz';
  const activePhaseProgress = activePhase
    ? computePhaseProgress(activePhase, telemetrySummary, progressState, quizAttempts)
    : { completedCount: 0, targetCount: 0, pct: 0 };
  const activePhaseMilestones = activePhase ? getMilestonesForPhase(activePhase) : [];
  const crossArenaMilestones = useMemo(
    () => (Array.isArray(roadmap?.crossArenaMilestones) ? roadmap.crossArenaMilestones : []),
    [roadmap]
  );
  const sequencingStrategy = roadmap?.sequencingStrategy || null;
  const isVisitor = writeProtected && !ownerUnlocked;

  const renderInlineMilestoneCheckpoint = (m, phaseTarget) => {
    const mId = m.id || m.milestoneId;
    const status =
      milestoneOverrides[mId] ||
      m.status ||
      (m.threshold != null && activePhaseProgress.completedCount >= m.threshold
        ? 'in_progress'
        : 'pending');
    const noteVal =
      milestoneNotes[mId] !== undefined ? milestoneNotes[mId] : m.evidenceNote || '';
    const isCompleted = status === 'completed';
    const showEvidence = Boolean(openMilestoneEvidence[mId]) || Boolean(noteVal);

    return (
      <div
        key={`inline-ms-${mId}`}
        className={`px-3.5 py-2.5 border-l-2 ${
          isCompleted
            ? 'border-l-emerald-400 bg-emerald-950/20'
            : 'border-l-amber-400 bg-amber-950/15'
        } space-y-2`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {m.type === 'capstone' ? (
              <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            ) : (
              <Award className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-bold shrink-0">
              {m.type === 'capstone' ? 'Capstone' : 'Milestone'}
            </span>
            <span className="text-[13px] font-semibold text-slate-100 truncate">
              {m.title || m.name}
            </span>
            {m.threshold != null && (
              <span className="text-xs font-mono text-slate-300 tabular-nums shrink-0">
                Meta: {activePhaseProgress.completedCount}/{m.threshold} (de {phaseTarget})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setOpenMilestoneEvidence((prev) => ({
                  ...prev,
                  [mId]: !prev[mId],
                }))
              }
              className="text-xs font-mono px-2 py-1 rounded text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              {showEvidence ? 'Ocultar' : 'Evidencia'}
            </button>
            <label htmlFor={`inline-ms-status-${mId}`} className="sr-only">
              Estado de {m.title || mId}
            </label>
            <select
              id={`inline-ms-status-${mId}`}
              name={`inlineMilestoneStatus-${mId}`}
              aria-label={`Estado de ${m.title || mId}`}
              value={status}
              onChange={(e) => {
                const next = e.target.value;
                setMilestoneOverrides((prev) => ({ ...prev, [mId]: next }));
                handleSaveMilestone(mId, next, noteVal);
              }}
              disabled={savingMilestoneId === mId}
              className="bg-slate-900 border border-slate-700 text-slate-100 text-xs rounded px-2.5 py-1 focus:outline-none focus:border-indigo-500 shrink-0"
            >
              {MILESTONE_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {showEvidence && (
          <div className="flex gap-2 pl-5">
            <label htmlFor={`inline-ms-note-${mId}`} className="sr-only">
              Evidencia para {m.title || mId}
            </label>
            <input
              id={`inline-ms-note-${mId}`}
              name={`inlineMilestoneNote-${mId}`}
              type="text"
              value={noteVal}
              onChange={(e) =>
                setMilestoneNotes((prev) => ({ ...prev, [mId]: e.target.value }))
              }
              placeholder="URL de certificado / evidencia / repo..."
              className="flex-1 bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={savingMilestoneId === mId}
              onClick={() => handleSaveMilestone(mId, status, noteVal)}
              className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs cursor-pointer shrink-0 flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5 text-teal-400" />
              <span>Guardar</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-slate-950 overflow-hidden select-text">
      {/* Integrated Sub-navigation Header */}
      <div className="min-h-11 px-4 py-1.5 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          {[
            { id: 'roadmap', label: 'Skill Tree', Icon: GitBranch, color: 'text-indigo-400' },
            { id: 'dashboard', label: 'Progreso & Gráficas', Icon: BarChart3, color: 'text-cyan-400' },
            { id: 'milestones', label: 'Milestones', Icon: Milestone, color: 'text-sky-400' },
            { id: 'routine', label: 'Routine', Icon: Calendar, color: 'text-emerald-400' },
            { id: 'gaps', label: 'Gaps', Icon: Target, color: 'text-amber-400' },
          ].map(({ id, label, Icon, color }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                subTab === id
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${color}`} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-2 text-xs font-mono tabular-nums text-slate-200">
            <span className="text-emerald-400 font-semibold">
              {globalTotals.totalSolved}/{globalTotals.totalAll}
            </span>
            <div className="w-20 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${globalTotals.pct}%` }}
              />
            </div>
            <span className="text-slate-300">{globalTotals.pct}%</span>
          </div>

          {onOpenTelemetry && (
            <button
              type="button"
              onClick={onOpenTelemetry}
              title="Abrir modal de Telemetría"
              className="hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-mono bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800 transition cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Telemetría</span>
            </button>
          )}

          {onExportBitacora && (
            <button
              type="button"
              onClick={onExportBitacora}
              title="Exportar Bitácora Markdown (.md)"
              className="hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-mono bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-400" />
              <span>Bitácora</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => loadAllData({ force: true })}
            disabled={loading}
            className="w-8 h-8 rounded-md inline-flex items-center justify-center bg-slate-950 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition cursor-pointer"
            title="Recargar datos"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div ref={scrollContainerRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3.5">
        <div className="max-w-6xl mx-auto space-y-4">
          {slowColdStart && loading && (
            <div className="rounded-lg bg-sky-950/40 border border-sky-700/60 px-3.5 py-2 text-xs text-sky-200 font-mono flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>Conectando con el servidor backend (Render cold-start ~30–45s)...</span>
            </div>
          )}

          {loadError && (
            <div className="rounded-lg bg-rose-950/40 border border-rose-700/60 px-3.5 py-2 text-xs text-rose-200 font-mono flex items-center justify-between gap-2">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={loadAllData}
                className="px-2.5 py-1 rounded bg-rose-900/60 hover:bg-rose-800 text-rose-100 border border-rose-600/60 cursor-pointer shrink-0"
              >
                Reintentar
              </button>
            </div>
          )}

          {isVisitor && (subTab === 'milestones' || subTab === 'routine' || subTab === 'roadmap') && (
            <div className="rounded-lg bg-amber-950/35 border border-amber-700/50 px-3.5 py-2.5 text-xs font-mono text-amber-200 flex items-center gap-2 leading-relaxed">
              <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                Visitor Mode (solo lectura): puedes explorar tu roadmap y probar el formulario, pero guardar en Neon DB requiere desbloquear la Owner Key en el menú superior.
              </span>
            </div>
          )}

          {milestoneBanner && (subTab === 'roadmap' || subTab === 'milestones') && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-mono flex items-center justify-between gap-2 ${
                milestoneBanner.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                  : milestoneBanner.type === 'warning'
                    ? 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                    : 'bg-rose-950/40 border-rose-700/60 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{milestoneBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setMilestoneBanner(null)}
                className="text-xs underline opacity-85 hover:opacity-100 cursor-pointer shrink-0"
              >
                Cerrar
              </button>
            </div>
          )}

          {/* TAB 0: Visual Progress & Matplotlib Analytics Dashboard */}
          {subTab === 'dashboard' && (
            <ProgressDashboard
              phases={phases}
              crossArenaMilestones={crossArenaMilestones}
              telemetrySummary={telemetrySummary}
              sessions={sessions}
              sessionDate={sessionDate}
              onJumpToArena={onJumpToArena}
              onOpenRoutineDay={(dayKey, iso) => {
                setSubTab('routine');
                if (iso) setSessionDate(iso);
                if (dayKey) setSelectedDay(dayKey);
              }}
            />
          )}

          {/* TAB 1: NeetCode-Style Skill Roadmap (6 Arenas) */}
          {subTab === 'roadmap' && (
            <div className="space-y-4">
              {/* Single-Row Slim 6-Arena Pill Strip + Continue Action */}
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800/70">
                <div className="flex items-center gap-1.5 overflow-x-auto min-w-0 py-0.5">
                  {ARENAS.map((arena) => {
                    const Icon = ARENA_ICONS[arena.id] || Database;
                    const phaseMatch = phases.find((p) => (p.arena || p.arenaId) === arena.id);
                    const prog = phaseMatch
                      ? computePhaseProgress(phaseMatch, telemetrySummary, progressState, quizAttempts)
                      : { completedCount: 0, targetCount: 0, pct: 0 };
                    const isActive = activeRoadmapArena === arena.id;

                    return (
                      <button
                        key={arena.id}
                        type="button"
                        onClick={() => setActiveRoadmapArena(arena.id)}
                        className={`h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                          isActive
                            ? 'bg-indigo-600/20 border-indigo-500/60 text-indigo-100'
                            : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-indigo-300' : 'text-slate-400'}`} />
                        <span>{arena.shortLabel || arena.label}</span>
                        <span className={`font-mono text-xs tabular-nums ${prog.completedCount > 0 ? 'text-emerald-400' : 'text-slate-400'}`}>
                          {prog.completedCount}/{prog.targetCount}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  aria-label="Continuar siguiente ejercicio"
                  title="Continuar siguiente ejercicio"
                  onClick={() => {
                    const firstMod =
                      enrichedModules.find((m) => m.state !== 'completed') || enrichedModules[0];
                    const firstItem =
                      firstMod?.items?.find((it) => !it.isCompleted) || firstMod?.items?.[0];
                    launchItem({
                      arena: activeArenaId,
                      topicId: firstMod?.topicId,
                      itemId: firstItem?.id,
                      kind: firstItem?.kind || (isActiveQuizArena ? 'quiz' : 'problem'),
                      initialLeftTab: isActiveQuizArena ? null : 'problem',
                    });
                  }}
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer shrink-0"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span className="hidden sm:inline">Continue</span>
                </button>
              </div>

              {/* Compact NeetCode-Style Skill-Tree Graph with Floating Corner Legend */}
              <div className="relative rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
                <div className="hidden sm:flex items-center gap-3 absolute top-2.5 right-3 z-20 px-3 py-1.5 rounded-md bg-slate-950/85 border border-slate-800/90 text-xs font-mono text-slate-300 backdrop-blur-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    Done
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-indigo-400" />
                    Active
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-slate-500" />
                    Open
                  </span>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-200 tabular-nums">
                    {activePhaseProgress.completedCount}/{activePhaseProgress.targetCount} ({activePhaseProgress.pct}%)
                  </span>
                </div>

                {/* Interactive Layered SVG + CSS DAG Skill Tree */}
                <div className="overflow-x-auto bg-[radial-gradient(ellipse_at_top,_rgba(99,102,241,0.06),_transparent_65%)]">
                  {tiers.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 font-mono">
                      Cargando grafo de progresión para {activeArenaMeta.label}...
                    </div>
                  ) : (
                    <div
                      ref={graphContainerRef}
                      className="relative w-full sm:min-w-[680px] px-3 sm:px-5 py-5 sm:py-6 space-y-6 sm:space-y-8"
                    >
                      {/* SVG Connector Layer */}
                      <svg
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <defs>
                          <marker
                            id="arrow-default"
                            viewBox="0 0 10 10"
                            refX="8"
                            refY="5"
                            markerWidth="5"
                            markerHeight="5"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#475569" />
                          </marker>
                          <marker
                            id="arrow-upstream"
                            viewBox="0 0 10 10"
                            refX="8"
                            refY="5"
                            markerWidth="5"
                            markerHeight="5"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#38bdf8" />
                          </marker>
                          <marker
                            id="arrow-downstream"
                            viewBox="0 0 10 10"
                            refX="8"
                            refY="5"
                            markerWidth="5"
                            markerHeight="5"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#34d399" />
                          </marker>
                        </defs>
                        {graphEdges.map((edge) => {
                          const isUpstream =
                            focusModuleId &&
                            (edge.to === focusModuleId || ancestors.has(edge.to)) &&
                            ancestors.has(edge.from);
                          const isDownstream =
                            focusModuleId &&
                            (edge.from === focusModuleId || descendants.has(edge.from)) &&
                            descendants.has(edge.to);

                          let stroke = '#334155';
                          let strokeWidth = 1.75;
                          let opacity = focusModuleId ? 0.25 : 0.75;
                          let markerEnd = 'url(#arrow-default)';

                          if (isUpstream) {
                            stroke = '#38bdf8';
                            strokeWidth = 2.5;
                            opacity = 0.95;
                            markerEnd = 'url(#arrow-upstream)';
                          } else if (isDownstream) {
                            stroke = '#34d399';
                            strokeWidth = 2.5;
                            opacity = 0.95;
                            markerEnd = 'url(#arrow-downstream)';
                          }

                          return (
                            <path
                              key={edge.id}
                              d={edge.path}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={strokeWidth}
                              strokeOpacity={opacity}
                              markerEnd={markerEnd}
                              className="transition-all duration-150"
                            />
                          );
                        })}
                      </svg>

                      {/* Tier Rows (Layer 0 -> Layer K) */}
                      {tiers.map(({ tier, modules: tierMods }) => (
                        <div
                          key={tier}
                          className="relative z-10 flex flex-wrap items-stretch justify-center gap-4 md:gap-6"
                        >
                          {tierMods.map((mod) => {
                            const isFocused = focusModuleId === mod.topicId;
                            const isAncestor = ancestors.has(mod.topicId);
                            const isDescendant = descendants.has(mod.topicId);
                            const isDimmed =
                              Boolean(hoveredModuleId) &&
                              !isFocused &&
                              !isAncestor &&
                              !isDescendant;

                            let nodeBorder =
                              'border-slate-700/90 bg-slate-900/95 hover:border-indigo-400/70';
                            if (mod.state === 'completed') {
                              nodeBorder =
                                'border-emerald-500/70 bg-emerald-950/35 shadow-[0_0_24px_-8px_rgba(16,185,129,0.5)]';
                            } else if (mod.state === 'in_progress') {
                              nodeBorder =
                                'border-indigo-400/80 bg-indigo-950/40 shadow-[0_0_24px_-8px_rgba(99,102,241,0.5)]';
                            } else if (!mod.prereqsMet && (mod.prerequisites || []).length > 0) {
                              nodeBorder =
                                'border-slate-800 bg-slate-900/70 hover:border-slate-600';
                            }

                            const ringClass = isFocused
                              ? 'ring-2 ring-indigo-400 ring-offset-2 ring-offset-slate-950'
                              : isAncestor
                                ? 'ring-1 ring-sky-400/80'
                                : isDescendant
                                  ? 'ring-1 ring-emerald-400/80'
                                  : '';

                            return (
                              <button
                                key={mod.topicId}
                                type="button"
                                ref={(el) => {
                                  if (el) nodeRefs.current[mod.topicId] = el;
                                }}
                                onMouseEnter={() => setHoveredModuleId(mod.topicId)}
                                onMouseLeave={() => setHoveredModuleId(null)}
                                onClick={() => handleNodeClick(mod.topicId)}
                                className={`w-full max-w-[330px] sm:w-[235px] text-left rounded-xl border p-3.5 transition-all duration-150 cursor-pointer flex flex-col justify-between gap-2.5 ${nodeBorder} ${ringClass} ${
                                  isDimmed ? 'opacity-45' : 'opacity-100'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-slate-200 tabular-nums">
                                    {String(mod.order).padStart(2, '0')}
                                  </span>

                                  <div className="flex items-center gap-1.5">
                                    {!mod.prereqsMet &&
                                      mod.state === 'available' &&
                                      (mod.prerequisites || []).length > 0 && (
                                        <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300">
                                          Prereq
                                        </span>
                                      )}
                                    <span
                                      className={`text-xs font-mono font-bold tabular-nums ${
                                        mod.state === 'completed'
                                          ? 'text-emerald-300'
                                          : mod.state === 'in_progress'
                                            ? 'text-indigo-300'
                                            : 'text-slate-300'
                                      }`}
                                    >
                                      {mod.completedCount}/{mod.totalCount}
                                    </span>
                                    {mod.state === 'completed' && (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                    )}
                                  </div>
                                </div>

                                <div className="text-[13px] font-bold text-slate-100 leading-snug line-clamp-2">
                                  {mod.title}
                                </div>

                                <div className="h-1.5 rounded-full bg-slate-950 border border-slate-800/80 overflow-hidden">
                                  <div
                                    className={`h-full transition-all ${
                                      mod.state === 'completed'
                                        ? 'bg-emerald-400'
                                        : 'bg-gradient-to-r from-indigo-500 to-sky-400'
                                    }`}
                                    style={{ width: `${mod.pct}%` }}
                                  />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Module-by-Module & Problem-by-Problem Breakdown (Compact Accordion) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                  <div className="flex items-center gap-1">
                    {[
                      { id: 'all', label: `Todos (${enrichedModules.length})` },
                      {
                        id: 'pending',
                        label: `Pendientes (${enrichedModules.filter((m) => m.state !== 'completed').length})`,
                      },
                      {
                        id: 'completed',
                        label: `Hechos (${enrichedModules.filter((m) => m.state === 'completed').length})`,
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setModuleFilter(f.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                          moduleFilter === f.id
                            ? 'bg-slate-800 text-slate-100'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 flex-1 sm:flex-initial justify-end">
                    <div className="relative flex-1 sm:w-56">
                      <label htmlFor="roadmap-module-search" className="sr-only">
                        Filtrar módulo o ejercicio
                      </label>
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="roadmap-module-search"
                        name="moduleSearch"
                        type="text"
                        value={moduleSearch}
                        onChange={(e) => setModuleSearch(e.target.value)}
                        placeholder="Filtrar módulo..."
                        className="w-full h-8 bg-slate-900 border border-slate-800 rounded-md pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleExpandAll}
                      className="h-8 px-2.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 transition cursor-pointer"
                    >
                      Expandir
                    </button>
                    <button
                      type="button"
                      onClick={handleCollapseAll}
                      className="h-8 px-2.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 transition cursor-pointer"
                    >
                      Colapsar
                    </button>
                  </div>
                </div>

                {filteredModules.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
                    No hay módulos que coincidan con el filtro actual.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/40 divide-y divide-slate-800/80 overflow-hidden">
                    {filteredModules.map((mod) => {
                      const isExpanded = Boolean(expandedModules[mod.topicId]);
                      const isSelected = selectedModuleId === mod.topicId;
                      const showVideos = Boolean(openVideosByModule[mod.topicId]);
                      const firstItem =
                        mod.items?.find((it) => !it.isCompleted) || mod.items?.[0];
                      const videos = Array.isArray(mod.youtubeVideos) ? mod.youtubeVideos : [];
                      const interleavedMilestones = activePhaseMilestones.filter(
                        (m) => m.afterModuleId === mod.topicId
                      );

                      return (
                        <div key={mod.topicId}>
                        <div
                          ref={(el) => {
                            if (el) moduleCardRefs.current[mod.topicId] = el;
                          }}
                          className={`transition ${
                            isSelected ? 'bg-indigo-950/20' : ''
                          }`}
                        >
                          {/* Compact Single-Row Module Header */}
                          <div className="px-4 py-3 flex items-center justify-between gap-2.5 hover:bg-slate-900/60 transition">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedModules((prev) => ({
                                  ...prev,
                                  [mod.topicId]: !prev[mod.topicId],
                                }))
                              }
                              className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer group"
                            >
                              <span
                                className={`w-7 h-7 rounded-md flex items-center justify-center text-xs font-mono font-bold border shrink-0 tabular-nums ${
                                  mod.state === 'completed'
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                    : mod.state === 'in_progress'
                                      ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                                      : 'bg-slate-950 border-slate-800 text-slate-300'
                                }`}
                              >
                                {String(mod.order).padStart(2, '0')}
                              </span>

                              <div className="min-w-0 flex-1 flex items-center gap-2">
                                <span className="text-[13px] sm:text-sm font-semibold text-slate-100 group-hover:text-indigo-200 transition truncate">
                                  {mod.title}
                                </span>
                                {!isExpanded && (
                                  <span className="hidden lg:inline text-xs text-slate-400 truncate flex-1">
                                    — {mod.summary}
                                  </span>
                                )}
                              </div>
                            </button>

                            <div className="flex items-center gap-2 shrink-0">
                              {videos.length > 0 && (
                                <span
                                  className="hidden sm:inline-flex items-center gap-1 text-xs font-mono text-rose-300/90"
                                  title={`${videos.length} videos recomendados`}
                                >
                                  <Video className="w-3.5 h-3.5" />
                                  {videos.length}
                                </span>
                              )}

                              <span
                                className={`text-xs font-mono tabular-nums ${
                                  mod.state === 'completed'
                                    ? 'text-emerald-400 font-semibold'
                                    : mod.state === 'in_progress'
                                      ? 'text-indigo-300 font-semibold'
                                      : 'text-slate-300'
                                }`}
                              >
                                {mod.completedCount}/{mod.totalCount}
                              </span>

                              <button
                                type="button"
                                onClick={() =>
                                  launchItem({
                                    arena: activeArenaId,
                                    topicId: mod.topicId,
                                    itemId: mod.items?.[0]?.id,
                                    kind: isActiveQuizArena ? 'quiz' : 'problem',
                                    initialLeftTab: 'guide',
                                  })
                                }
                                title="Abrir Guía de Estudio"
                                className="h-7 w-7 rounded flex items-center justify-center text-slate-300 hover:text-teal-300 hover:bg-slate-800 transition cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  launchItem({
                                    arena: activeArenaId,
                                    topicId: mod.topicId,
                                    itemId: firstItem?.id,
                                    kind:
                                      firstItem?.kind ||
                                      (isActiveQuizArena ? 'quiz' : 'problem'),
                                    initialLeftTab: isActiveQuizArena ? null : 'problem',
                                  })
                                }
                                title="Empezar / Continuar Módulo"
                                className="h-7 px-2.5 rounded text-xs font-semibold bg-indigo-600/85 hover:bg-indigo-500 text-white inline-flex items-center gap-1 transition cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span className="hidden sm:inline">Play</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedModules((prev) => ({
                                    ...prev,
                                    [mod.topicId]: !prev[mod.topicId],
                                  }))
                                }
                                className="text-slate-400 hover:text-slate-200 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Expanded Module Body: Summary + Collapsible Videos + Ordered Items */}
                          {isExpanded && (
                            <div className="border-t border-slate-800/70 bg-slate-950/60 px-4 py-3.5 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-slate-300 leading-relaxed">
                                <p className="flex-1 min-w-[220px]">{mod.summary}</p>
                                {(mod.prerequisites || []).length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {(mod.prerequisites || []).map((prereqId) => {
                                      const prereqMod = enrichedModules.find(
                                        (m) => m.topicId === prereqId
                                      );
                                      return (
                                        <button
                                          key={prereqId}
                                          type="button"
                                          onClick={() => handleNodeClick(prereqId)}
                                          className="text-xs font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-200 border border-slate-800 hover:border-indigo-500/50 transition cursor-pointer"
                                        >
                                          ← {prereqMod ? `${String(prereqMod.order).padStart(2, '0')}. ${prereqMod.title}` : prereqId}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Collapsible Recommended YouTube Videos */}
                              {videos.length > 0 && (
                                <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenVideosByModule((prev) => ({
                                        ...prev,
                                        [mod.topicId]: !prev[mod.topicId],
                                      }))
                                    }
                                    className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-mono text-rose-300 hover:bg-slate-900 transition cursor-pointer"
                                  >
                                    <span className="inline-flex items-center gap-1.5">
                                      <Video className="w-3.5 h-3.5" />
                                      <span>{videos.length} Videos recomendados (resumen por título)</span>
                                    </span>
                                    {showVideos ? (
                                      <ChevronDown className="w-4 h-4 text-slate-400" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-slate-400" />
                                    )}
                                  </button>

                                  {showVideos && (
                                    <div className="border-t border-slate-800/80 divide-y divide-slate-800/60">
                                      {videos.map((video, vIdx) => (
                                        <a
                                          key={video.url || vIdx}
                                          href={video.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="block px-3.5 py-2.5 hover:bg-slate-900 transition group"
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              <div className="text-[13px] font-semibold text-slate-100 group-hover:text-rose-200 transition truncate">
                                                {video.title}
                                              </div>
                                              <div className="text-xs font-mono text-slate-400 mt-0.5">
                                                {video.channel} · {(video.lang || 'EN').toUpperCase()}
                                              </div>
                                              {video.summary && (
                                                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                                                  {video.summary}
                                                </p>
                                              )}
                                            </div>
                                            <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-rose-300 shrink-0 mt-0.5" />
                                          </div>
                                        </a>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Compact Ordered Problem / Quiz Rows */}
                              <div className="divide-y divide-slate-800/60 rounded-lg border border-slate-800/80 bg-slate-900/40 overflow-hidden">
                                {mod.items.map((item) => (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() =>
                                      launchItem({
                                        arena: activeArenaId,
                                        topicId: mod.topicId,
                                        itemId: item.id,
                                        kind:
                                          item.kind ||
                                          (isActiveQuizArena ? 'quiz' : 'problem'),
                                        initialLeftTab: isActiveQuizArena ? null : 'problem',
                                      })
                                    }
                                    className="w-full text-left px-3.5 py-2.5 hover:bg-slate-800/50 transition flex items-center justify-between gap-2.5 cursor-pointer group"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                      {item.isCompleted ? (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                                      ) : item.isWrong ? (
                                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                                      ) : (
                                        <Circle className="w-4 h-4 text-slate-500 group-hover:text-indigo-400 shrink-0 transition" />
                                      )}

                                      <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                                        {item.order}.
                                      </span>

                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="text-[13px] font-medium text-slate-100 group-hover:text-indigo-200 transition truncate">
                                            {String(item.title || '').replace(/^\d+\.\s*/, '')}
                                          </span>
                                          <span
                                            className={`text-xs px-2 py-0.5 rounded border font-semibold shrink-0 ${getDifficultyBadgeClass(
                                              item.difficulty
                                            )}`}
                                          >
                                            {item.difficulty}
                                          </span>
                                        </div>
                                        {item.summary && (
                                          <p className="text-xs text-slate-400 line-clamp-1 mt-0.5">
                                            {item.summary}
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-indigo-300 group-hover:translate-x-0.5 transition shrink-0" />
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                        {interleavedMilestones.map((ms) =>
                          renderInlineMilestoneCheckpoint(ms, activePhaseProgress.targetCount)
                        )}
                        </div>
                      );
                    })}
                    {activePhaseMilestones
                      .filter(
                        (ms) =>
                          !ms.afterModuleId ||
                          !filteredModules.some((m) => m.topicId === ms.afterModuleId)
                      )
                      .map((ms) =>
                        renderInlineMilestoneCheckpoint(ms, activePhaseProgress.targetCount)
                      )}
                  </div>
                )}

                {/* Cross-Arena Readiness Gates & Sequencing Strategy Card */}
                {(crossArenaMilestones.length > 0 || sequencingStrategy) && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2">
                    {crossArenaMilestones.map((cm) => (
                      <div
                        key={cm.id}
                        className="lg:col-span-5 rounded-xl border border-amber-500/35 bg-amber-950/15 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-bold text-amber-200 flex items-center gap-1.5">
                            <Target className="w-4 h-4 text-amber-400" />
                            <span>{cm.title}</span>
                          </span>
                          <span className="text-xs font-mono font-bold text-amber-300 tabular-nums">
                            {cm.overallPct ?? 0}%
                          </span>
                        </div>
                        <div className="space-y-2">
                          {(cm.requirements || []).map((req, rIdx) => (
                            <div key={`${cm.id}-${req.arena}-${rIdx}`} className="space-y-1">
                              <div className="flex items-center justify-between text-xs font-mono">
                                <span className="text-slate-200 uppercase">
                                  {req.arena}
                                  {Array.isArray(req.topicIds) ? ` (${req.topicIds.join(', ')})` : ''}
                                </span>
                                <span className={req.met ? 'text-emerald-400' : 'text-amber-300'}>
                                  {req.current ?? 0}/{req.threshold}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-900 overflow-hidden">
                                <div
                                  className={`h-full ${req.met ? 'bg-emerald-400' : 'bg-amber-400'}`}
                                  style={{ width: `${req.progressPct ?? 0}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}

                    {sequencingStrategy && (
                      <div
                        className={`${
                          crossArenaMilestones.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
                        } rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2.5`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13px] font-bold text-indigo-200">
                            Estrategia de Secuenciación: {sequencingStrategy.model}
                          </span>
                          <span className="text-xs font-mono text-amber-300">
                            Regla anti-estancamiento 35 min
                          </span>
                        </div>
                        {sequencingStrategy.antiStagnationRule && (
                          <p className="text-xs text-slate-300 leading-relaxed">
                            {sequencingStrategy.antiStagnationRule}
                          </p>
                        )}
                        {Array.isArray(sequencingStrategy.stages) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {sequencingStrategy.stages.map((st) => (
                              <div
                                key={st.stage}
                                className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2 text-xs"
                              >
                                <div className="font-semibold text-slate-100">
                                  {st.stage}. {st.title}
                                </div>
                                <div className="text-xs font-mono text-cyan-300 mt-0.5">
                                  [{(st.arenas || []).join(' + ')}]
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Milestones & Capstones */}
          {subTab === 'milestones' && (
            <div className="space-y-4">
              {crossArenaMilestones.length > 0 && (
                <div className="space-y-3">
                  {crossArenaMilestones.map((cm) => (
                    <div
                      key={cm.id}
                      className="rounded-xl border border-amber-500/35 bg-amber-950/15 p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Target className="w-4 h-4 text-amber-400 shrink-0" />
                          <h3 className="text-[15px] font-bold text-amber-100">{cm.title}</h3>
                          <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
                            Cross-Arena Gate
                          </span>
                        </div>
                        <span className="text-xs font-mono font-bold text-amber-300 tabular-nums">
                          {cm.overallPct ?? 0}% readiness
                        </span>
                      </div>
                      {cm.description && (
                        <p className="text-[13px] text-slate-300 leading-relaxed">{cm.description}</p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {(cm.requirements || []).map((req, rIdx) => (
                          <div
                            key={`${cm.id}-${req.arena}-${rIdx}`}
                            className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-xs font-mono">
                              <span className="text-slate-200 uppercase font-bold">
                                {req.arena}
                                {Array.isArray(req.topicIds) ? ` (${req.topicIds.join(', ')})` : ''}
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

              <div className="space-y-4">
                {phases.map((phase, idx) => {
                  const arenaId = phase.arena || phase.arenaId;
                  const arenaMeta = ARENA_MAP[arenaId] || {
                    label: arenaId,
                    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
                  };
                  const { completedCount, targetCount, pct } = computePhaseProgress(
                    phase,
                    telemetrySummary,
                    progressState,
                    quizAttempts
                  );
                  const phaseMilestones = getMilestonesForPhase(phase);

                  return (
                    <div
                      key={phase.id || idx}
                      className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-xs font-mono px-2.5 py-0.5 rounded border font-semibold ${arenaMeta.badgeClass}`}
                            >
                              {arenaMeta.label}
                            </span>
                            <h3 className="text-[15px] font-bold text-slate-100">{phase.title}</h3>
                          </div>
                          {phase.description && (
                            <p className="text-[13px] text-slate-300 leading-relaxed">{phase.description}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-[13px] font-mono font-bold text-emerald-400 tabular-nums">
                            {completedCount}/{targetCount} ({pct}%)
                          </span>
                          {onJumpToArena && arenaId && (
                            <button
                              type="button"
                              onClick={() => onJumpToArena(arenaId)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition cursor-pointer"
                            >
                              <span>Practicar</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {phaseMilestones.length > 0 && (
                        <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800/80 bg-slate-950/60 overflow-hidden">
                          {phaseMilestones.map((m) => {
                            const mId = m.id || m.milestoneId;
                            const status =
                              milestoneOverrides[mId] ||
                              m.status ||
                              (m.threshold != null && completedCount >= m.threshold
                                ? 'in_progress'
                                : 'pending');
                            const noteVal =
                              milestoneNotes[mId] !== undefined
                                ? milestoneNotes[mId]
                                : m.evidenceNote || '';
                            const isCompleted = status === 'completed';
                            const showEvidence =
                              Boolean(openMilestoneEvidence[mId]) || Boolean(noteVal);

                            return (
                              <div
                                key={mId}
                                className={`px-3.5 py-2.5 space-y-2 ${
                                  isCompleted ? 'bg-emerald-950/15' : ''
                                }`}
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="flex items-start sm:items-center gap-2 min-w-0">
                                    {m.type === 'capstone' ? (
                                      <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
                                    ) : (
                                      <Award className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                                    )}
                                    <div className="min-w-0 break-words leading-snug">
                                      <span className="text-[13px] font-medium text-slate-100">
                                        {m.title || m.name}
                                      </span>
                                      {m.threshold != null && (
                                        <span className="ml-2 text-xs font-mono text-slate-400 tabular-nums">
                                          {m.threshold}/{targetCount}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-end gap-2 shrink-0 self-end sm:self-auto">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenMilestoneEvidence((prev) => ({
                                          ...prev,
                                          [mId]: !prev[mId],
                                        }))
                                      }
                                      className="text-xs font-mono px-2 py-1 rounded text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                                    >
                                      {showEvidence ? 'Ocultar' : 'Evidencia'}
                                    </button>
                                    <label htmlFor={`tab-ms-status-${mId}`} className="sr-only">
                                      Estado de {m.title || mId}
                                    </label>
                                    <select
                                      id={`tab-ms-status-${mId}`}
                                      name={`tabMilestoneStatus-${mId}`}
                                      aria-label={`Estado de ${m.title || mId}`}
                                      value={status}
                                      onChange={(e) => {
                                        const next = e.target.value;
                                        setMilestoneOverrides((prev) => ({
                                          ...prev,
                                          [mId]: next,
                                        }));
                                        handleSaveMilestone(mId, next, noteVal);
                                      }}
                                      disabled={savingMilestoneId === mId}
                                      className="bg-slate-900 border border-slate-700 text-slate-100 text-xs rounded px-2.5 py-1 focus:outline-none focus:border-indigo-500 shrink-0"
                                    >
                                      {MILESTONE_STATUS_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>

                                {showEvidence && (
                                  <div className="flex gap-2 pl-6">
                                    <label htmlFor={`tab-ms-note-${mId}`} className="sr-only">
                                      Evidencia de {m.title || mId}
                                    </label>
                                    <input
                                      id={`tab-ms-note-${mId}`}
                                      name={`tabMilestoneNote-${mId}`}
                                      type="text"
                                      value={noteVal}
                                      onChange={(e) =>
                                        setMilestoneNotes((prev) => ({
                                          ...prev,
                                          [mId]: e.target.value,
                                        }))
                                      }
                                      placeholder="URL de certificado / evidencia / repo..."
                                      className="flex-1 bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                                    />
                                    <button
                                      type="button"
                                      disabled={savingMilestoneId === mId}
                                      onClick={() => handleSaveMilestone(mId, status, noteVal)}
                                      className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs cursor-pointer shrink-0 flex items-center gap-1.5"
                                    >
                                      <Save className="w-3.5 h-3.5 text-teal-400" />
                                      <span>Guardar</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: 2027 Routine & Daily Session Tracker (12-hour AM/PM everywhere) */}
          {subTab === 'routine' && (
            <div className="space-y-4">
              {/* Compact Single-Line Guardrails Strip */}
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-200">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>Wake <strong className="text-slate-100">{formatTime12h(routine?.rules?.weekdayWakeUp || '04:00')}</strong></span>
                  <span className="text-slate-700">·</span>
                  <span>SdM <strong className="text-sky-300">{formatTime12h(routine?.rules?.salvadorDelMundoArrival || '06:00')}</strong></span>
                  <span className="text-slate-700">·</span>
                  <span>Cafeína &lt;<strong className="text-amber-300">{formatTime12h(routine?.rules?.caffeineCutoff || '11:30')}</strong></span>
                  <span className="text-slate-700">·</span>
                  <span>Sueño <strong className="text-indigo-300">&ge;{routine?.rules?.minSleepHours ?? 7.0}h</strong></span>
                  <span className="text-slate-700">·</span>
                  <span><strong className="text-emerald-300">{routine?.rules?.nutritionTargets?.kcal ?? 2145} kcal</strong> · {routine?.rules?.nutritionTargets?.proteinGrams ?? 175}g P</span>
                  <span className="text-slate-700">·</span>
                  <span>{routine?.rules?.nutritionTargets?.startWeightLb ?? 180}&rarr;{routine?.rules?.nutritionTargets?.targetWeightLb ?? 164} lb</span>
                </div>

                <button
                  type="button"
                  onClick={() => setOpenRoutineMeta((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-300 hover:text-amber-200 transition cursor-pointer shrink-0"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Alertas &amp; Q1–Q4</span>
                  {openRoutineMeta ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {/* Collapsible Logistical Alerts & Quarterly Phases */}
              {openRoutineMeta && (
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-200 leading-relaxed">
                    <div className="rounded-lg bg-slate-950/75 border border-slate-800 p-3">
                      <div className="font-mono font-bold text-sky-300 mb-1">
                        Gym 4×/sem Track B (Realista 75–90m)
                      </div>
                      <strong>Lun 6:45–8:00 PM (75m):</strong> el microbús te deja frente al gym + <strong>15m caminata a casa</strong>. <strong>Jue 5:15–6:35 PM (80m)</strong> · <strong>Vie 4:35–5:55 PM (80m)</strong> · <strong>Sáb 11:00 AM–12:30 PM (90m)</strong>. Mar/Mié/Dom = recuperación SNC.
                    </div>
                    <div className="rounded-lg bg-slate-950/75 border border-amber-700/50 p-3">
                      <div className="font-mono font-bold text-amber-300 mb-1">
                        Alerta Miércoles (Culto 7:00 PM)
                      </div>
                      Retorno estimado <strong>5:00 PM – 7:00 PM</strong> llega justo al inicio del Culto (<strong>7:00 PM – 8:15 PM</strong>). Ir directo a la iglesia y mantener miércoles como descanso físico total.
                    </div>
                    <div className="rounded-lg bg-slate-950/75 border border-slate-800 p-3">
                      <div className="font-mono font-bold text-emerald-300 mb-1">
                        Viernes Continuo (Sin Almuerzo)
                      </div>
                      Turno continuo <strong>8:00 AM – 2:00 PM</strong> · Retorno <strong>2:00 PM – 3:45 PM</strong> · Primera comida 3:45 PM – 4:20 PM · Gym Upper #2 <strong>4:35 PM – 5:55 PM (80m)</strong> · Culto <strong>7:00 PM – 8:15 PM</strong>.
                    </div>
                  </div>

                  {Array.isArray(routine?.quarterlyPhases) && routine.quarterlyPhases.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {routine.quarterlyPhases.map((qp) => (
                        <div
                          key={qp.id}
                          className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-bold text-slate-100">{qp.months}</span>
                            <span
                              className={`text-xs font-mono px-2 py-0.5 rounded border ${
                                qp.careerOpsActive
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : 'bg-slate-800 text-slate-300 border-slate-700'
                              }`}
                            >
                              {qp.careerOpsActive ? 'Career-Ops ACTIVO' : 'En Pausa'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">{formatTextTimes12h(qp.focus)}</p>
                          {qp.exception && (
                            <p className="text-xs font-mono text-amber-300">
                              Excepción: {qp.exception}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Split Layout: Weekly Schedule (Left) + Daily Session Tracker (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* 7-Day Conflict-Free Schedule */}
                <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden flex flex-col">
                  <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[13px] font-bold text-slate-100">
                      <Clock className="w-4 h-4 text-sky-400" />
                      <span>Rutina Semanal 2027 (Formato 12h AM/PM)</span>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {DAY_ORDER.map((d) => (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => handleSelectDayTab(d.key)}
                          title={`Ir a ${d.label} (${shiftIsoDateToDayOfWeek(sessionDate, d.key)})`}
                          className={`px-2.5 py-1 rounded text-xs font-mono font-semibold border transition cursor-pointer ${
                            selectedDay === d.key
                              ? 'bg-sky-600/25 text-sky-200 border-sky-500/50'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:text-white'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 space-y-2.5 max-h-[540px] overflow-y-auto">
                    <div className="text-[13px] font-semibold text-sky-300 mb-2">
                      {DAY_ORDER.find((d) => d.key === selectedDay)?.full}
                    </div>

                    {daySchedule.length === 0 ? (
                      <div className="text-[13px] text-slate-400 py-8 text-center">
                        Cargando bloques horarios de {selectedDay.toUpperCase()}...
                      </div>
                    ) : (
                      daySchedule.map((block) => {
                        const catClass =
                          CATEGORY_BADGES[block.category] || CATEGORY_BADGES.routine;
                        const isChecked = completedBlocks.includes(block.id);

                        return (
                          <div
                            key={block.id}
                            onClick={() => toggleBlockCompletion(block.id)}
                            className={`rounded-lg border p-3 flex items-start justify-between gap-3 transition cursor-pointer ${
                              isChecked
                                ? 'border-emerald-500/40 bg-emerald-950/20'
                                : 'border-slate-800 bg-slate-950/80 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div className="mt-0.5 shrink-0 text-emerald-400">
                                {isChecked ? (
                                  <CheckSquare className="w-4 h-4" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-500" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-slate-200 tabular-nums">
                                    {formatTime12h(block.start)} – {formatTime12h(block.end)}
                                  </span>
                                  <span
                                    className={`text-xs font-mono uppercase px-2 py-0.5 rounded border ${catClass}`}
                                  >
                                    {block.category}
                                  </span>
                                  <span className="text-[13px] font-semibold text-slate-100">
                                    {formatTextTimes12h(
                                      String(block.title || '').replace(/\s*\(\d{1,2}:\d{2}(?:\s*[AP]M)?\s*[–-]\s*\d{1,2}:\d{2}(?:\s*[AP]M)?\)\s*$/i, '')
                                    )}
                                  </span>
                                </div>
                                {block.notes && (
                                  <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                                    {formatTextTimes12h(block.notes)}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Daily Session Tracker */}
                <div
                  ref={sessionFormRef}
                  className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2 text-[13px] font-bold text-slate-100">
                      <Flame className="w-4 h-4 text-orange-400" />
                      <span>
                        {editingDate
                          ? `Editar Sesión (${editingDate})`
                          : 'Daily Session Tracker'}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-slate-300 tabular-nums">
                      {completedBlocks.length}/{daySchedule.length} bloques
                    </span>
                  </div>

                  {editingDate && (
                    <div className="rounded-lg border border-sky-500/50 bg-sky-950/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="font-mono text-sky-200 flex items-center gap-1.5">
                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Editar Sesión (<strong>{editingDate}</strong> · {formatDayLabelFromIso(editingDate)})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleCancelEdit}
                        className="text-xs font-mono text-slate-200 hover:text-white underline cursor-pointer shrink-0"
                      >
                        Cancelar edición
                      </button>
                    </div>
                  )}

                  <div className="space-y-3 text-xs">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="session-tracker-date"
                          className="block text-xs font-semibold text-slate-300"
                        >
                          Fecha de Sesión (vinculada a Lun–Dom)
                        </label>
                        <span className="text-xs font-mono font-semibold text-sky-300">
                          {formatDayLabelFromIso(sessionDate)}
                          {existingSessionForDate && !editingDate ? ' · guardada' : ''}
                        </span>
                      </div>
                      <input
                        id="session-tracker-date"
                        name="sessionDate"
                        type="date"
                        value={sessionDate}
                        onChange={(e) => handleSessionDateChange(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-[13px] text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="session-tracker-exercises"
                          className="block text-xs font-semibold text-slate-300 mb-1"
                        >
                          Ejercicios realizados
                        </label>
                        <input
                          ref={exercisesInputRef}
                          id="session-tracker-exercises"
                          name="exercisesCompleted"
                          type="number"
                          min={0}
                          max={500}
                          value={exercisesCompleted}
                          onChange={(e) => {
                            setExercisesCompleted(e.target.value);
                            setConfirmingSave(false);
                          }}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-[13px] text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="session-tracker-minutes"
                          className="block text-xs font-semibold text-slate-300 mb-1"
                        >
                          Minutos de Estudio
                        </label>
                        <input
                          id="session-tracker-minutes"
                          name="studyMinutes"
                          type="number"
                          min={0}
                          max={720}
                          value={studyMinutes}
                          onChange={(e) => {
                            setStudyMinutes(e.target.value);
                            setConfirmingSave(false);
                          }}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-[13px] text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    <div>
                      <span
                        id="session-energy-label"
                        className="block text-xs font-semibold text-slate-300 mb-1"
                      >
                        Energía (1–5)
                      </span>
                      <div
                        role="group"
                        aria-labelledby="session-energy-label"
                        className="flex items-center gap-1.5"
                      >
                        {[1, 2, 3, 4, 5].map((val) => (
                          <button
                            key={val}
                            type="button"
                            aria-pressed={Number(energyRating) === val}
                            onClick={() => {
                              setEnergyRating(val);
                              setConfirmingSave(false);
                            }}
                            className={`flex-1 py-2 rounded-lg font-mono text-[13px] font-bold border transition cursor-pointer ${
                              Number(energyRating) === val
                                ? 'bg-emerald-600/30 border-emerald-500 text-emerald-200'
                                : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                            }`}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="session-tracker-notes"
                        className="block text-xs font-semibold text-slate-300 mb-1"
                      >
                        Notas de Sesión / Bitácora Diaria
                      </label>
                      <textarea
                        id="session-tracker-notes"
                        name="sessionNotes"
                        rows={3}
                        value={sessionNotes}
                        onChange={(e) => {
                          setSessionNotes(e.target.value);
                          setConfirmingSave(false);
                        }}
                        placeholder="Ej. Completé 3 SQL Window Functions en almuerzo + 45m UoPeople..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-[13px] text-slate-100 focus:outline-none focus:border-emerald-500 resize-y"
                      />
                    </div>

                    {!confirmingSave ? (
                      <button
                        type="button"
                        onClick={handleRequestSaveConfirm}
                        disabled={savingSession}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition disabled:opacity-50 cursor-pointer"
                      >
                        <Save className="w-4 h-4" />
                        <span>
                          {savingSession
                            ? 'Guardando...'
                            : editingDate || existingSessionForDate
                              ? 'Actualizar Sesión'
                              : 'Guardar Sesión Diaria'}
                        </span>
                      </button>
                    ) : (
                      <div className="rounded-lg border border-amber-500/60 bg-amber-950/35 p-3 space-y-2.5">
                        <div className="text-xs font-mono text-amber-200 leading-relaxed">
                          <div className="font-bold text-amber-300 mb-1">
                            {editingDate || existingSessionForDate
                              ? '¿Confirmar actualización de sesión?'
                              : '¿Confirmar registro de sesión?'}
                          </div>
                          <div>
                            <strong>{formatDayLabelFromIso(sessionDate)} {sessionDate}</strong> ·{' '}
                            {Math.max(0, Math.min(500, Number(exercisesCompleted) || 0))} ej ·{' '}
                            {Math.max(0, Math.min(720, Number(studyMinutes) || 0))} min ·{' '}
                            {completedBlocks.length}/{daySchedule.length} bloques · E:{energyRating}/5
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSaveSession}
                            disabled={savingSession}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{savingSession ? 'Guardando...' : 'Confirmar'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingSave(false)}
                            disabled={savingSession}
                            className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 transition disabled:opacity-50 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {sessionBanner && (
                      <div
                        className={`rounded-lg border p-3 text-xs font-mono ${
                          sessionBanner.type === 'success'
                            ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                            : sessionBanner.type === 'warning'
                              ? 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                              : 'bg-rose-950/40 border-rose-700/60 text-rose-200'
                        }`}
                      >
                        {sessionBanner.text}
                      </div>
                    )}
                  </div>

                  {/* Recent Sessions History */}
                  <div className="pt-3 border-t border-slate-800 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Sesiones Recientes ({sessions.length})
                    </div>
                    {sessions.length === 0 ? (
                      <div className="text-xs text-slate-400 italic">
                        Aún no hay sesiones guardadas. Marca bloques en la rutina y guarda tu día.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {sessions.slice(0, 7).map((s, i) => {
                          const sDate = String(s.sessionDate || '').slice(0, 10);
                          const isBeingEdited = editingDate === sDate;
                          return (
                            <div
                              key={sDate || i}
                              className={`p-2.5 rounded-lg bg-slate-950 border flex items-center justify-between gap-2 text-xs ${
                                isBeingEdited
                                  ? 'border-sky-500/60 bg-sky-950/20'
                                  : 'border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-bold text-slate-100">
                                  {sDate}{' '}
                                  <span className="text-slate-400 font-normal">
                                    ({formatDayLabelFromIso(sDate)})
                                  </span>
                                </div>
                                {s.sessionNotes && (
                                  <div className="text-slate-300 truncate">{s.sessionNotes}</div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 font-mono shrink-0">
                                <span className="text-sky-300">{s.exercisesCompleted ?? 0} ej</span>
                                <span className="text-emerald-400">{s.studyMinutes ?? 0}m</span>
                                <span className="text-amber-300">E:{s.energyRating ?? '-'}/5</span>
                                <button
                                  type="button"
                                  onClick={() => handleEditSession(s)}
                                  title={`Editar sesión ${sDate}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 border border-slate-700 hover:border-sky-500/60 text-slate-200 hover:text-sky-200 transition cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Editar</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Profile Gap Analysis (Compact Expandable Rows) */}
          {subTab === 'gaps' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-2 text-[15px] font-bold text-slate-100">
                  <Target className="w-4 h-4 text-amber-400" />
                  <span>Auditoría de Brechas 2027 ({gapItems.length})</span>
                </div>
                <span className="hidden sm:inline text-xs font-mono text-slate-400">
                  CVs 01–03 · OntoTab · Fitness · Career Ops
                </span>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/50 divide-y divide-slate-800/70 overflow-hidden">
                {gapItems.map((gap, idx) => {
                  const gKey = gap.id || idx;
                  const isOpen = Boolean(openGaps[gKey]);

                  return (
                    <div key={gKey}>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenGaps((prev) => ({ ...prev, [gKey]: !prev[gKey] }))
                        }
                        className="w-full px-4 py-3 flex items-start sm:items-center justify-between gap-3 text-left hover:bg-slate-900/80 transition cursor-pointer"
                      >
                        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0 mt-1.5 sm:mt-0" />
                          <span className="text-[13px] font-semibold text-slate-100 min-w-0 break-words leading-snug">
                            {gap.area || gap.title}
                          </span>
                          <span className="hidden md:inline text-xs text-slate-400 truncate">
                            — {formatTextTimes12h(gap.finding || gap.gap)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            {gap.severity || gap.priority || 'Prioritario'}
                          </span>
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="px-4 pb-3.5 pt-2 space-y-2 text-[13px] bg-slate-950/50 border-t border-slate-800/60">
                          <p className="text-slate-200 leading-relaxed">
                            <span className="font-semibold text-rose-300">Hallazgo: </span>
                            {formatTextTimes12h(gap.finding || gap.gap)}
                          </p>
                          <p className="text-slate-100 leading-relaxed flex items-start gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            <span>
                              <span className="font-semibold text-emerald-300">Acción: </span>
                              {formatTextTimes12h(gap.action || gap.recommendation)}
                            </span>
                          </p>
                          {gap.source && (
                            <div className="text-xs font-mono text-slate-400">
                              Fuente: {gap.source}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
