import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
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
  Play,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Table2,
  Target,
  TrendingUp,
  Video,
  XCircle,
} from 'lucide-react';
import { ARENAS, ARENA_MAP, getDifficultyBadgeClass } from '../constants/arenas.js';
import { apiFetch } from '../lib/api.js';

const ARENA_ICONS = {
  sql: Database,
  pandas: Table2,
  backend: Server,
  dsa: Cpu,
  'system-design': Network,
  'gcp-de': Cloud,
};

const DAY_ORDER = [
  { key: 'mon', label: 'Lun', full: 'Lunes (Tigo On-site · Salida 4:45 AM)' },
  { key: 'tue', label: 'Mar', full: 'Martes (Tigo On-site · Salida 4:45 AM)' },
  { key: 'wed', label: 'Mié', full: 'Miércoles (Tigo On-site + Culto 7:00 PM)' },
  { key: 'thu', label: 'Jue', full: 'Jueves (Tigo Remoto)' },
  { key: 'fri', label: 'Vie', full: 'Viernes (Tigo 8:00 AM–2:00 PM sin almuerzo + Culto 7:00 PM)' },
  { key: 'sat', label: 'Sáb', full: 'Sábado (Deep Work + Culto 6:00 PM)' },
  { key: 'sun', label: 'Dom', full: 'Domingo (Culto 9:00 AM + Review)' },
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
    id: 'gap-ferrostats-v2',
    area: 'FERROSTATS v2 (Spark / dbt / Composer)',
    severity: 'Alto',
    finding:
      'CVs 01-03 respaldan BigQuery/Dataform/Cloud Run, pero roles Nearshore/FAANG DE exigen dbt Core, PySpark (Dataproc Serverless) y Airflow/Composer en producción.',
    action:
      'Ejecutar Technical Capstone 6 tras completar Phase 6 (GCP PDE): portar Silver/Gold a dbt Core + Dataproc Serverless + Composer DAG con assertions.',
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
    area: 'Recomposición & Energía (Fitness Tracker)',
    severity: 'Operativo',
    finding:
      'Meta 180 -> 164 lb con 2,145 kcal/día, 175g proteína y 3.5L agua. Salidas de 4:45 AM hacia Salvador del Mundo exigen corte de cafeína a las 11:30 AM y Track A/B.',
    action:
      'Track B Gym (Lun/Mar/Jue/Vie/Sáb) + Track A Casa 25 lb (Mié/Dom), meal prep dominical y registro diario de energía en Session Tracker.',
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

function formatTime12h(hhmm) {
  if (hhmm == null) return '';
  const raw = String(hhmm).trim();
  if (!raw) return '';
  const ampmMatch = raw.match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i);
  if (ampmMatch) {
    const h = Number(ampmMatch[1]);
    const m = ampmMatch[2];
    const suffix = ampmMatch[3].toUpperCase();
    return `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${m} ${suffix}`;
  }
  const match = raw.match(/^([01]?\d|2[0-4]):([0-5]\d)$/);
  if (!match) return raw;
  const hours24 = Number(match[1]);
  const minutes = match[2];
  if (hours24 === 24 || hours24 === 0) return `12:${minutes} AM`;
  if (hours24 === 12) return `12:${minutes} PM`;
  if (hours24 > 12) return `${hours24 - 12}:${minutes} PM`;
  return `${hours24}:${minutes} AM`;
}

function formatTextTimes12h(text) {
  if (!text) return '';
  return String(text).replace(
    /\b([01]?\d|2[0-4]):([0-5]\d)(?:\s*(AM|PM))?\b/gi,
    (full, hStr, mStr, existingSuffix) => {
      if (existingSuffix) {
        return `${Number(hStr)}:${mStr} ${existingSuffix.toUpperCase()}`;
      }
      return formatTime12h(`${hStr.padStart(2, '0')}:${mStr}`);
    }
  );
}

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDayKeyFromIsoDate(isoDate) {
  if (!isoDate) return 'mon';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return 'mon';
  const dt = new Date(y, m - 1, d);
  const map = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[dt.getDay()] || 'mon';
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

  const isQuizArena = arenaId === 'system-design' || arenaId === 'gcp-de';
  const targetCount =
    phase.targetCount ??
    phase.total ??
    stat?.total ??
    stat?.totalProblems ??
    stat?.totalQuestions ??
    0;
  let completedCount = 0;

  if (isQuizArena) {
    // Merge live quizAttempts + phase modules + telemetry
    const liveCorrectIds = new Set();
    for (const [qId, att] of Object.entries(quizAttempts || {})) {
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
      completedCount = attempts.filter((a) => a.arena === arenaId && a.isCorrect).length;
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
  const isQuiz = arenaId === 'system-design' || arenaId === 'gcp-de' || item.kind === 'quiz';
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
  const [loadError, setLoadError] = useState(null);

  // Fallback catalog cache if phase.modules is temporarily absent
  const [fallbackCatalogByArena, setFallbackCatalogByArena] = useState({});

  // Interactive Skill-Tree & Breakdown controls
  const [hoveredModuleId, setHoveredModuleId] = useState(null);
  const [selectedModuleId, setSelectedModuleId] = useState(null);
  const [moduleFilter, setModuleFilter] = useState('all'); // 'all' | 'pending' | 'completed'
  const [moduleSearch, setModuleSearch] = useState('');
  const [expandedModules, setExpandedModules] = useState({});

  // SVG DAG connector measurement
  const graphContainerRef = useRef(null);
  const nodeRefs = useRef({});
  const moduleCardRefs = useRef({});
  const [graphEdges, setGraphEdges] = useState([]);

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
  const [energyRating, setEnergyRating] = useState(4);
  const [sessionNotes, setSessionNotes] = useState('');
  const [savingSession, setSavingSession] = useState(false);
  const [sessionBanner, setSessionBanner] = useState(null);

  const loadAllData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [roadmapRes, routineRes, sessionsRes] = await Promise.all([
        apiFetch('/api/roadmap'),
        apiFetch('/api/routine'),
        apiFetch('/api/sessions'),
      ]);

      if (roadmapRes.ok) {
        const rm = await roadmapRes.json();
        setRoadmap(rm);
      }
      if (routineRes.ok) {
        const rt = await routineRes.json();
        setRoutine(rt);
      }
      if (sessionsRes.ok) {
        const ss = await sessionsRes.json();
        const list = Array.isArray(ss) ? ss : ss?.sessions || [];
        setSessions(list);
      }
    } catch (err) {
      setLoadError(`Error cargando datos de Roadmap/Rutina: ${err.message}`);
    } finally {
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

  // Hydrate daily session form when date changes
  useEffect(() => {
    const dayKey = getDayKeyFromIsoDate(sessionDate);
    setSelectedDay(dayKey);
    const match = sessions.find((s) => String(s.sessionDate || s.date || '').startsWith(sessionDate));
    if (match) {
      setCompletedBlocks(Array.isArray(match.completedBlocks) ? match.completedBlocks : []);
      setStudyMinutes(match.studyMinutes ?? 120);
      setEnergyRating(match.energyRating ?? 4);
      setSessionNotes(match.sessionNotes || '');
    } else {
      setCompletedBlocks([]);
      setStudyMinutes(120);
      setEnergyRating(4);
      setSessionNotes('');
    }
  }, [sessionDate, sessions]);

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
        id: 'phase-6-gcp-pde',
        order: 6,
        arena: 'gcp-de',
        title: 'Phase 6 — GCP ADP -> Professional Data Engineer',
        targetCount: 40,
        unit: 'preguntas',
        description:
          'Puente desde GCP Associate Data Practitioner (23e3584a246f4c149f26fea03cebcbbb) hacia GCP Professional Data Engineer + dbt/Databricks/Terraform.',
        milestones: [
          { id: 'cert-gcp-pde', title: 'Google Cloud Professional Data Engineer (PDE)', threshold: 40, type: 'certification' },
          {
            id: 'cert-dbt-core',
            title: 'dbt Analytics Engineering Certification (post-FERROSTATS dbt port)',
            threshold: 40,
            type: 'recommendation',
          },
          {
            id: 'cert-databricks-tf',
            title: 'Opcionales post-PDE: Databricks DE Associate / Terraform Associate',
            threshold: 40,
            type: 'recommendation',
          },
          {
            id: 'capstone-6-ferrostats',
            title: 'Capstone 6: FERROSTATS v2 (dbt Core + BigQuery + Dataproc Serverless + Composer)',
            threshold: 40,
            type: 'capstone',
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

    const isQuiz = arenaId === 'system-design' || arenaId === 'gcp-de';
    let cancelled = false;
    (async () => {
      try {
        const [topicsRes, itemsRes] = await Promise.all([
          apiFetch(`/api/topics?arena=${encodeURIComponent(arenaId)}`),
          apiFetch(`/api/${isQuiz ? 'quizzes' : 'problems'}?arena=${encodeURIComponent(arenaId)}`),
        ]);
        const topicsList = topicsRes.ok ? await topicsRes.json() : [];
        const rawItems = itemsRes.ok ? await itemsRes.json() : [];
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

  // Global coding + quiz totals across all 6 arenas
  const globalTotals = useMemo(() => {
    let codingSolved = 0;
    let codingTotal = 0;
    let quizSolved = 0;
    let quizTotal = 0;

    for (const p of phases) {
      const aId = p.arena || p.arenaId;
      const prog = computePhaseProgress(p, telemetrySummary, progressState, quizAttempts);
      if (aId === 'system-design' || aId === 'gcp-de') {
        quizSolved += prog.completedCount;
        quizTotal += prog.targetCount;
      } else {
        codingSolved += prog.completedCount;
        codingTotal += prog.targetCount;
      }
    }

    if (codingTotal === 0) codingTotal = telemetrySummary?.totalCatalogProblems ?? 128;
    if (quizTotal === 0) quizTotal = 80;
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
      moduleCardRefs.current[topicId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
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
    setCompletedBlocks((prev) =>
      prev.includes(blockId) ? prev.filter((id) => id !== blockId) : [...prev, blockId]
    );
  };

  const handleSaveSession = async () => {
    setSavingSession(true);
    setSessionBanner(null);
    try {
      const res = await apiFetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionDate,
          completedBlocks,
          studyMinutes: Number(studyMinutes) || 0,
          energyRating: Number(energyRating) || 3,
          sessionNotes: sessionNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setSessionBanner({
          type: 'warning',
          text: 'Visitor Mode (401): Desbloquea la Owner Key para guardar sesiones diarias en Neon DB.',
        });
        return;
      }
      if (!res.ok) {
        setSessionBanner({
          type: 'error',
          text: data.error || `Error al guardar sesión (HTTP ${res.status})`,
        });
        return;
      }
      setSessionBanner({
        type: 'success',
        text: `Sesión ${sessionDate} guardada (${studyMinutes} min, energía ${energyRating}/5).`,
      });
      const listRes = await apiFetch('/api/sessions');
      if (listRes.ok) {
        const ss = await listRes.json();
        setSessions(Array.isArray(ss) ? ss : ss?.sessions || []);
      }
    } catch (err) {
      setSessionBanner({
        type: 'error',
        text: `Error de red al guardar sesión: ${err.message}`,
      });
    } finally {
      setSavingSession(false);
    }
  };

  const isVisitor = writeProtected && !ownerUnlocked;
  const activeArenaId = activePhase?.arena || activePhase?.arenaId || activeRoadmapArena;
  const activeArenaMeta = ARENA_MAP[activeArenaId] || ARENA_MAP.sql;
  const isActiveQuizArena = activeArenaMeta.kind === 'quiz';
  const activePhaseProgress = activePhase
    ? computePhaseProgress(activePhase, telemetrySummary, progressState, quizAttempts)
    : { completedCount: 0, targetCount: 0, pct: 0 };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-slate-950 overflow-hidden select-text">
      {/* Integrated Sub-navigation Header */}
      <div className="px-4 sm:px-6 py-2.5 bg-slate-900/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('roadmap')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              subTab === 'roadmap'
                ? 'bg-indigo-600/25 text-indigo-100 border-indigo-500/60 shadow-sm'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-indigo-400" />
            <span>Skill Roadmap (6 Arenas)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('milestones')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              subTab === 'milestones'
                ? 'bg-sky-600/25 text-sky-100 border-sky-500/60 shadow-sm'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <Milestone className="w-3.5 h-3.5 text-sky-400" />
            <span>Milestones &amp; Capstones (17)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('routine')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              subTab === 'routine'
                ? 'bg-emerald-600/25 text-emerald-100 border-emerald-500/60 shadow-sm'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            <span>2027 Routine &amp; Tracker</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('gaps')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              subTab === 'gaps'
                ? 'bg-amber-600/25 text-amber-100 border-amber-500/60 shadow-sm'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <Target className="w-3.5 h-3.5 text-amber-400" />
            <span>Gap Analysis (2027 Audit)</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {isVisitor ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg bg-amber-950/50 border border-amber-700/50 text-amber-300">
              <Lock className="w-3 h-3" />
              <span className="hidden sm:inline">Visitor Mode (read-only)</span>
              <span className="sm:hidden">Visitor</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg bg-emerald-950/50 border border-emerald-700/50 text-emerald-300">
              <ShieldCheck className="w-3 h-3" />
              <span className="hidden sm:inline">Owner Sync Active</span>
              <span className="sm:hidden">Owner</span>
            </span>
          )}

          {onExportBitacora && (
            <button
              type="button"
              onClick={onExportBitacora}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-400" />
              <span>Bitácora .md</span>
            </button>
          )}

          <button
            type="button"
            onClick={loadAllData}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition cursor-pointer"
            title="Recargar datos"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-6">
        <div className="max-w-6xl mx-auto space-y-6">
          {loadError && (
            <div className="rounded-xl bg-rose-950/40 border border-rose-700/60 p-3 text-xs text-rose-200 font-mono">
              {loadError}
            </div>
          )}

          {/* Global 0-to-All Progression Hero Strip (shown on Skill Roadmap & Milestones tabs) */}
          {(subTab === 'roadmap' || subTab === 'milestones') && (
            <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-900/95 to-indigo-950/40 p-5 shadow-xl shadow-black/30 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-indigo-300 uppercase tracking-wider">
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>Ruta Pedagógica 0-to-All • Staff Data Engineer &amp; SWE</span>
                  </div>
                  <h1 className="text-lg sm:text-xl font-extrabold text-slate-100 tracking-tight">
                    Árbol de Habilidades, Módulos Ordenados y Certificaciones 2027
                  </h1>
                  <p className="text-xs text-slate-400 max-w-2xl">
                    Sigue el grafo de prerrequisitos desde fundamentos hasta maestría. Cada módulo incluye resumen conceptual, videos curados y lanzamiento directo al problema o escenario exacto.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-800 text-right tabular-nums">
                    <div className="text-[10px] text-slate-400 uppercase font-mono">Coding</div>
                    <div className="text-sm font-bold font-mono text-indigo-300">
                      {globalTotals.codingSolved}/{globalTotals.codingTotal}
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-800 text-right tabular-nums">
                    <div className="text-[10px] text-slate-400 uppercase font-mono">Quizzes</div>
                    <div className="text-sm font-bold font-mono text-cyan-300">
                      {globalTotals.quizSolved}/{globalTotals.quizTotal}
                    </div>
                  </div>
                  <div className="px-3.5 py-2 rounded-xl bg-slate-950/90 border border-emerald-500/30 text-right tabular-nums">
                    <div className="text-[10px] text-emerald-300/80 uppercase font-mono">Total 0-to-All</div>
                    <div className="text-sm font-bold font-mono text-emerald-400">
                      {globalTotals.totalSolved}/{globalTotals.totalAll} ({globalTotals.pct}%)
                    </div>
                  </div>

                  {onOpenTelemetry && (
                    <button
                      type="button"
                      onClick={onOpenTelemetry}
                      className="px-3 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/40 transition cursor-pointer"
                    >
                      Telemetría
                    </button>
                  )}
                </div>
              </div>

              <div className="h-2 rounded-full bg-slate-950 border border-slate-800/90 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-400 transition-all duration-300"
                  style={{ width: `${globalTotals.pct}%` }}
                />
              </div>
            </div>
          )}

          {/* TAB 1: NeetCode-Style Skill Roadmap (6 Arenas) */}
          {subTab === 'roadmap' && (
            <div className="space-y-6">
              {/* 6-Arena Switcher Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {ARENAS.map((arena) => {
                  const Icon = ARENA_ICONS[arena.id] || Database;
                  const phaseMatch = phases.find((p) => (p.arena || p.arenaId) === arena.id);
                  const prog = phaseMatch
                    ? computePhaseProgress(phaseMatch, telemetrySummary, progressState, quizAttempts)
                    : { completedCount: 0, targetCount: 0, pct: 0 };
                  const moduleCount = Array.isArray(phaseMatch?.modules)
                    ? phaseMatch.modules.length
                    : arena.id === 'sql' || arena.id === 'dsa'
                      ? 12
                      : 8;
                  const isActive = activeRoadmapArena === arena.id;

                  return (
                    <button
                      key={arena.id}
                      type="button"
                      onClick={() => setActiveRoadmapArena(arena.id)}
                      className={`text-left rounded-xl border p-3 transition cursor-pointer flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'bg-slate-900 border-indigo-500/70 ring-1 ring-indigo-500/30 shadow-lg shadow-indigo-950/30'
                          : 'bg-slate-900/50 border-slate-800 hover:border-slate-700 hover:bg-slate-900/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-indigo-400' : 'text-slate-400'
                            }`}
                          />
                          <span className="text-xs font-bold text-slate-100 truncate">
                            {arena.label}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {moduleCount}m
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                          <span className={isActive ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                            {prog.completedCount}/{prog.targetCount}
                          </span>
                          <span className="text-slate-500">{prog.pct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-950 overflow-hidden border border-slate-800/80">
                          <div
                            className={`h-full transition-all ${
                              prog.pct >= 100
                                ? 'bg-emerald-400'
                                : isActive
                                  ? 'bg-gradient-to-r from-indigo-500 to-sky-400'
                                  : 'bg-slate-600'
                            }`}
                            style={{ width: `${prog.pct}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Arena Banner + NeetCode-Style Skill-Tree Graph */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-800/90 bg-slate-900/90 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[11px] font-mono px-2 py-0.5 rounded border font-semibold ${activeArenaMeta.badgeClass}`}
                      >
                        {activeArenaMeta.label}
                      </span>
                      <h2 className="text-base font-bold text-slate-100">
                        {activePhase?.title || activeArenaMeta.fullTitle}
                      </h2>
                    </div>
                    {activePhase?.description && (
                      <p className="text-xs text-slate-400">{activePhase.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xs font-bold text-emerald-400">
                        {activePhaseProgress.completedCount}/{activePhaseProgress.targetCount} ({activePhaseProgress.pct}%)
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {enrichedModules.length} módulos ordenados
                      </div>
                    </div>

                    <button
                      type="button"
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
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/40 transition cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Continuar Ruta</span>
                    </button>
                  </div>
                </div>

                {/* Legend + Interactive Hint */}
                <div className="px-5 py-2.5 bg-slate-950/60 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                      <span>Completado</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-indigo-400" />
                      <span>En Progreso</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
                      <span>Disponible (sin bloqueo)</span>
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    Hover: resalta cadena de prerrequisitos · Clic: enfoca el módulo abajo
                  </span>
                </div>

                {/* Interactive Layered SVG + CSS DAG Skill Tree */}
                <div className="overflow-x-auto bg-[radial-gradient(ellipse_at_top,_rgba(99,102,241,0.08),_transparent_65%)]">
                  {tiers.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500 font-mono">
                      Cargando grafo de progresión para {activeArenaMeta.label}...
                    </div>
                  ) : (
                    <div
                      ref={graphContainerRef}
                      className="relative min-w-[680px] px-6 py-7 space-y-10"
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
                                className={`w-[205px] sm:w-[225px] text-left rounded-xl border p-3 transition-all duration-150 cursor-pointer flex flex-col justify-between gap-2 ${nodeBorder} ${ringClass} ${
                                  isDimmed ? 'opacity-45' : 'opacity-100'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-slate-300 tabular-nums">
                                    {String(mod.order).padStart(2, '0')}
                                  </span>

                                  <div className="flex items-center gap-1.5">
                                    {!mod.prereqsMet &&
                                      mod.state === 'available' &&
                                      (mod.prerequisites || []).length > 0 && (
                                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-400">
                                          Prereq
                                        </span>
                                      )}
                                    <span
                                      className={`text-[11px] font-mono font-bold tabular-nums ${
                                        mod.state === 'completed'
                                          ? 'text-emerald-300'
                                          : mod.state === 'in_progress'
                                            ? 'text-indigo-300'
                                            : 'text-slate-400'
                                      }`}
                                    >
                                      {mod.completedCount}/{mod.totalCount}
                                    </span>
                                    {mod.state === 'completed' && (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                    )}
                                  </div>
                                </div>

                                <div className="text-xs font-bold text-slate-100 leading-snug line-clamp-2">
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

              {/* Module-by-Module & Problem-by-Problem / Topic-by-Topic Breakdown */}
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'all', label: `Todos (${enrichedModules.length})` },
                      {
                        id: 'pending',
                        label: `Pendientes (${enrichedModules.filter((m) => m.state !== 'completed').length})`,
                      },
                      {
                        id: 'completed',
                        label: `Completados (${enrichedModules.filter((m) => m.state === 'completed').length})`,
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setModuleFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                          moduleFilter === f.id
                            ? 'bg-indigo-600/25 text-indigo-100 border-indigo-500/50'
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
                    <div className="relative flex-1 sm:w-64">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={moduleSearch}
                        onChange={(e) => setModuleSearch(e.target.value)}
                        placeholder="Filtrar módulo, problema o resumen..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleExpandAll}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
                    >
                      Expandir Todo
                    </button>
                    <button
                      type="button"
                      onClick={handleCollapseAll}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
                    >
                      Colapsar Todo
                    </button>
                  </div>
                </div>

                {filteredModules.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-8 text-center text-xs text-slate-400">
                    No hay módulos que coincidan con el filtro actual.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredModules.map((mod) => {
                      const isExpanded = Boolean(expandedModules[mod.topicId]);
                      const isSelected = selectedModuleId === mod.topicId;
                      const firstItem =
                        mod.items?.find((it) => !it.isCompleted) || mod.items?.[0];
                      const videos = Array.isArray(mod.youtubeVideos) ? mod.youtubeVideos : [];

                      return (
                        <div
                          key={mod.topicId}
                          ref={(el) => {
                            if (el) moduleCardRefs.current[mod.topicId] = el;
                          }}
                          className={`rounded-2xl border transition overflow-hidden ${
                            isSelected
                              ? 'border-indigo-500/70 bg-slate-900/85 ring-1 ring-indigo-500/30'
                              : mod.state === 'completed'
                                ? 'border-emerald-500/35 bg-slate-900/60'
                                : 'border-slate-800 bg-slate-900/60'
                          }`}
                        >
                          {/* Module Header */}
                          <div className="p-4 sm:p-5 space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedModules((prev) => ({
                                    ...prev,
                                    [mod.topicId]: !prev[mod.topicId],
                                  }))
                                }
                                className="flex items-start gap-3 text-left flex-1 min-w-[220px] cursor-pointer group"
                              >
                                <span
                                  className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-mono font-bold border shrink-0 mt-0.5 tabular-nums ${
                                    mod.state === 'completed'
                                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                                      : mod.state === 'in_progress'
                                        ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-300'
                                        : 'bg-slate-950 border-slate-700 text-slate-300'
                                  }`}
                                >
                                  {String(mod.order).padStart(2, '0')}
                                </span>

                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-sm sm:text-base font-bold text-slate-100 group-hover:text-indigo-200 transition">
                                      {mod.title}
                                    </h3>
                                    <span
                                      className={`text-[11px] font-mono px-2 py-0.5 rounded-full border tabular-nums ${
                                        mod.state === 'completed'
                                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                          : mod.state === 'in_progress'
                                            ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40'
                                            : 'bg-slate-950 text-slate-400 border-slate-800'
                                      }`}
                                    >
                                      {mod.completedCount}/{mod.totalCount}
                                    </span>
                                    {isExpanded ? (
                                      <ChevronDown className="w-4 h-4 text-slate-400" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-slate-400" />
                                    )}
                                  </div>

                                  {/* Concise Module Summary */}
                                  <p className="text-xs text-slate-300 leading-relaxed">
                                    {mod.summary}
                                  </p>
                                </div>
                              </button>

                              {/* Module Action Buttons */}
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-teal-200 border border-slate-700 transition cursor-pointer"
                                >
                                  <BookOpen className="w-3.5 h-3.5 text-teal-400" />
                                  <span>Guía de Estudio</span>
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
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                  <span>
                                    {mod.completedCount > 0 && mod.state !== 'completed'
                                      ? 'Continuar Módulo'
                                      : 'Empezar Módulo'}
                                  </span>
                                </button>
                              </div>
                            </div>

                            {/* Prerequisites & Progress Bar */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {(mod.prerequisites || []).length === 0 ? (
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/50 text-emerald-300 border border-emerald-800/50">
                                    Módulo Inicial (Sin prerrequisitos)
                                  </span>
                                ) : (
                                  (mod.prerequisites || []).map((prereqId) => {
                                    const prereqMod = enrichedModules.find(
                                      (m) => m.topicId === prereqId
                                    );
                                    const prereqDone = prereqMod?.state === 'completed';
                                    return (
                                      <button
                                        key={prereqId}
                                        type="button"
                                        onClick={() => handleNodeClick(prereqId)}
                                        className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded border transition cursor-pointer ${
                                          prereqDone
                                            ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/50'
                                            : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-sky-500/60'
                                        }`}
                                      >
                                        <span>
                                          Prereq: {prereqMod ? `${String(prereqMod.order).padStart(2, '0')}. ${prereqMod.title}` : prereqId}
                                        </span>
                                      </button>
                                    );
                                  })
                                )}
                              </div>

                              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                {mod.pct}% completado
                              </span>
                            </div>

                            <div className="h-1.5 rounded-full bg-slate-950 border border-slate-800/90 overflow-hidden">
                              <div
                                className={`h-full transition-all ${
                                  mod.state === 'completed'
                                    ? 'bg-emerald-400'
                                    : 'bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-400'
                                }`}
                                style={{ width: `${mod.pct}%` }}
                              />
                            </div>
                          </div>

                          {/* Expanded Module Body: YouTube Cards + Ordered Items */}
                          {isExpanded && (
                            <div className="border-t border-slate-800/90 bg-slate-950/55 p-4 sm:p-5 space-y-5">
                              {/* 1-2 Recommended YouTube Video Cards */}
                              {videos.length > 0 && (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-rose-300 font-semibold">
                                    <Video className="w-3.5 h-3.5" />
                                    <span>Videos Recomendados para este Módulo</span>
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                    {videos.map((video, vIdx) => (
                                      <a
                                        key={video.url || vIdx}
                                        href={video.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="group rounded-xl border border-slate-800 bg-slate-900/90 hover:border-rose-500/50 hover:bg-slate-900 p-3 transition flex flex-col justify-between gap-2"
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="flex items-start gap-2.5 min-w-0">
                                            <div className="w-7 h-7 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center justify-center shrink-0 mt-0.5">
                                              <Play className="w-3.5 h-3.5 text-rose-400 fill-rose-400" />
                                            </div>
                                            <div className="min-w-0">
                                              <div className="text-xs font-bold text-slate-100 group-hover:text-rose-200 transition leading-snug line-clamp-2">
                                                {video.title}
                                              </div>
                                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                {video.channel && (
                                                  <span className="text-[10px] font-mono text-slate-400">
                                                    {video.channel}
                                                  </span>
                                                )}
                                                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-sky-300 uppercase">
                                                  {video.lang || 'EN'}
                                                </span>
                                              </div>
                                            </div>
                                          </div>
                                          <ExternalLink className="w-3.5 h-3.5 text-slate-500 group-hover:text-rose-300 shrink-0 mt-0.5" />
                                        </div>
                                        {video.summary && (
                                          <p className="text-[11px] text-slate-300 leading-relaxed border-t border-slate-800/80 pt-2">
                                            {video.summary}
                                          </p>
                                        )}
                                      </a>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Ordered Problem / Quiz Items List */}
                              <div className="space-y-2">
                                <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-slate-400">
                                  <span>
                                    {isActiveQuizArena
                                      ? `Escenarios de Quiz en Orden (${mod.items.length})`
                                      : `Problemas en Orden Progresivo (${mod.items.length})`}
                                  </span>
                                  <span>Clic para abrir en el workspace</span>
                                </div>

                                <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
                                  {mod.items.map((item) => {
                                    return (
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
                                        className="w-full text-left px-3.5 py-3 hover:bg-slate-800/60 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer group"
                                      >
                                        <div className="flex items-start gap-3 min-w-0 flex-1">
                                          <div className="mt-0.5 shrink-0">
                                            {item.isCompleted ? (
                                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                            ) : item.isWrong ? (
                                              <XCircle className="w-4 h-4 text-rose-400" />
                                            ) : (
                                              <Circle className="w-4 h-4 text-slate-600 group-hover:text-indigo-400 transition" />
                                            )}
                                          </div>

                                          <div className="min-w-0 space-y-0.5 flex-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                                                #{item.order}
                                              </span>
                                              <span className="text-xs sm:text-[13px] font-semibold text-slate-100 group-hover:text-indigo-200 transition">
                                                {item.title}
                                              </span>
                                              <span
                                                className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${getDifficultyBadgeClass(
                                                  item.difficulty
                                                )}`}
                                              >
                                                {item.difficulty}
                                              </span>
                                            </div>
                                            {item.summary && (
                                              <p className="text-[11px] text-slate-400 leading-relaxed">
                                                {item.summary}
                                              </p>
                                            )}
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-indigo-300 opacity-85 group-hover:opacity-100 shrink-0 pl-7 sm:pl-0">
                                          <span>
                                            {isActiveQuizArena ? 'Responder' : 'Resolver'}
                                          </span>
                                          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Milestones & Capstones (17) */}
          {subTab === 'milestones' && (
            <div className="space-y-4">
              {milestoneBanner && (
                <div
                  className={`rounded-lg border px-3.5 py-2.5 text-xs font-mono flex items-center gap-2 ${
                    milestoneBanner.type === 'success'
                      ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                      : milestoneBanner.type === 'warning'
                        ? 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                        : 'bg-rose-950/40 border-rose-700/60 text-rose-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{milestoneBanner.text}</span>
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
                              className={`text-[11px] font-mono px-2 py-0.5 rounded border font-semibold ${arenaMeta.badgeClass}`}
                            >
                              {arenaMeta.label}
                            </span>
                            <h3 className="text-sm font-bold text-slate-100">{phase.title}</h3>
                          </div>
                          {phase.description && (
                            <p className="text-xs text-slate-400">{phase.description}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-xs font-mono font-bold text-emerald-400 tabular-nums">
                            {completedCount}/{targetCount} ({pct}%)
                          </span>
                          {onJumpToArena && arenaId && (
                            <button
                              type="button"
                              onClick={() => onJumpToArena(arenaId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
                            >
                              <span>Practicar</span>
                              <ExternalLink className="w-3 h-3" />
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
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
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

                            return (
                              <div
                                key={mId}
                                className={`rounded-lg border p-3 space-y-2 ${
                                  isCompleted
                                    ? 'border-emerald-500/40 bg-emerald-950/20'
                                    : 'border-slate-800 bg-slate-950/80'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    {m.type === 'capstone' ? (
                                      <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                                    ) : (
                                      <Award className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                                    )}
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold text-slate-200 leading-snug">
                                        {m.title || m.name}
                                      </div>
                                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                        {m.type || 'milestone'}
                                        {m.threshold != null
                                          ? ` • Meta: ${m.threshold}/${targetCount}`
                                          : ''}
                                      </div>
                                    </div>
                                  </div>

                                  <select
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
                                    className="bg-slate-900 border border-slate-700 text-slate-200 text-[11px] rounded px-2 py-1 focus:outline-none focus:border-indigo-500 shrink-0"
                                  >
                                    {MILESTONE_STATUS_OPTIONS.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex gap-1.5">
                                  <input
                                    type="text"
                                    value={noteVal}
                                    onChange={(e) =>
                                      setMilestoneNotes((prev) => ({
                                        ...prev,
                                        [mId]: e.target.value,
                                      }))
                                    }
                                    placeholder="URL de certificado / evidencia / repo..."
                                    className="flex-1 bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500"
                                  />
                                  <button
                                    type="button"
                                    disabled={savingMilestoneId === mId}
                                    onClick={() => handleSaveMilestone(mId, status, noteVal)}
                                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] cursor-pointer shrink-0 flex items-center gap-1"
                                  >
                                    <Save className="w-3 h-3 text-teal-400" />
                                    <span>Guardar</span>
                                  </button>
                                </div>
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
            <div className="space-y-6">
              {/* Guardrails & Targets Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Wake-Up L-V</div>
                  <div className="font-mono font-bold text-slate-100 mt-0.5 tabular-nums">
                    {formatTime12h(routine?.rules?.weekdayWakeUp || '04:00')}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Salvador del Mundo</div>
                  <div className="font-mono font-bold text-sky-300 mt-0.5 tabular-nums">
                    {formatTime12h(routine?.rules?.salvadorDelMundoArrival || '06:00')}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Caffeine Cutoff</div>
                  <div className="font-mono font-bold text-amber-300 mt-0.5 tabular-nums">
                    {formatTime12h(routine?.rules?.caffeineCutoff || '11:30')}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Sueño Mínimo</div>
                  <div className="font-mono font-bold text-indigo-300 mt-0.5 tabular-nums">
                    &ge; {routine?.rules?.minSleepHours ?? 7.0} hrs
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Nutrición / Meta</div>
                  <div className="font-mono font-bold text-emerald-300 mt-0.5 tabular-nums">
                    {routine?.rules?.nutritionTargets?.kcal ?? 2145} kcal •{' '}
                    {routine?.rules?.nutritionTargets?.proteinGrams ?? 175}g P
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Peso / Career-Ops</div>
                  <div className="font-mono font-bold text-pink-300 mt-0.5 tabular-nums">
                    {routine?.rules?.nutritionTargets?.startWeightLb ?? 180}&rarr;
                    {routine?.rules?.nutritionTargets?.targetWeightLb ?? 164} lb • Mes{' '}
                    {routine?.rules?.jobSearchActivationMonth ?? 4}
                  </div>
                </div>
              </div>

              {/* Logistical & Realistic Commute Alerts */}
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Alertas Logísticas &amp; Tráfico Realista (Tigo On-Site: Lun, Mar, Mié, Vie)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] text-slate-200 leading-relaxed">
                  <div className="rounded-lg bg-slate-950/75 border border-slate-800 p-2.5">
                    <div className="font-mono font-bold text-sky-300 mb-0.5">
                      Ida Mañana (Lun/Mar/Mié/Vie)
                    </div>
                    Despertar 4:00 AM · Salida Soyapango <strong>4:45 AM</strong> &rarr; Plaza Salvador del Mundo <strong>6:00 AM</strong> (1 h 15 min) · Bus corporativo <strong>6:00 AM – 8:00 AM</strong> (~2 h, desayuno en ruta + repaso).
                  </div>
                  <div className="rounded-lg bg-slate-950/75 border border-amber-700/50 p-2.5">
                    <div className="font-mono font-bold text-amber-300 mb-0.5">
                      Alerta Miércoles (Culto 7:00 PM)
                    </div>
                    Retorno estimado <strong>5:00 PM – 7:00 PM</strong> llega justo al inicio del Culto (<strong>7:00 PM – 8:15 PM</strong>). Ir directo a la iglesia y dejar el miércoles como descanso / Track A corto opcional.
                  </div>
                  <div className="rounded-lg bg-slate-950/75 border border-slate-800 p-2.5">
                    <div className="font-mono font-bold text-emerald-300 mb-0.5">
                      Viernes Continuo (Sin Almuerzo)
                    </div>
                    Turno continuo <strong>8:00 AM – 2:00 PM</strong> · Retorno <strong>2:00 PM – 4:00 PM</strong> · Primera comida 4:00 PM – 4:30 PM · Gym Track B 4:30 PM – 5:45 PM · Culto <strong>7:00 PM – 8:15 PM</strong>.
                  </div>
                </div>
              </div>

              {/* Quarterly Phases */}
              {Array.isArray(routine?.quarterlyPhases) && routine.quarterlyPhases.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {routine.quarterlyPhases.map((qp) => (
                    <div
                      key={qp.id}
                      className={`rounded-xl border p-4 space-y-1.5 ${
                        qp.careerOpsActive
                          ? 'border-pink-500/40 bg-pink-950/15'
                          : 'border-slate-800 bg-slate-900/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-100">{qp.months}</span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                            qp.careerOpsActive
                              ? 'bg-pink-500/20 text-pink-300 border-pink-500/40'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          {qp.careerOpsActive ? 'Career-Ops ACTIVO' : 'Career-Ops En Pausa'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300">{formatTextTimes12h(qp.focus)}</p>
                      {qp.exception && (
                        <p className="text-[11px] font-mono text-amber-300">
                          Excepción: {qp.exception}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Split Layout: Weekly Schedule (Left) + Daily Session Tracker (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* 7-Day Conflict-Free Schedule */}
                <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden flex flex-col">
                  <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                      <Clock className="w-4 h-4 text-sky-400" />
                      <span>Rutina Semanal 2027 (Formato 12h AM/PM)</span>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {DAY_ORDER.map((d) => (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => setSelectedDay(d.key)}
                          className={`px-2.5 py-1 rounded text-xs font-mono font-semibold border transition cursor-pointer ${
                            selectedDay === d.key
                              ? 'bg-sky-600/25 text-sky-200 border-sky-500/50'
                              : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 space-y-2 max-h-[540px] overflow-y-auto">
                    <div className="text-xs font-semibold text-sky-300 mb-2">
                      {DAY_ORDER.find((d) => d.key === selectedDay)?.full}
                    </div>

                    {daySchedule.length === 0 ? (
                      <div className="text-xs text-slate-500 py-8 text-center">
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
                            className={`rounded-lg border p-2.5 flex items-start justify-between gap-3 transition cursor-pointer ${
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
                                  <Square className="w-4 h-4 text-slate-600" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-[11px] font-bold text-slate-200 tabular-nums">
                                    {formatTime12h(block.start)} – {formatTime12h(block.end)}
                                  </span>
                                  <span
                                    className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${catClass}`}
                                  >
                                    {block.category}
                                  </span>
                                  <span className="text-xs font-semibold text-slate-100">
                                    {formatTextTimes12h(block.title)}
                                  </span>
                                </div>
                                {block.notes && (
                                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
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
                <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                      <Flame className="w-4 h-4 text-orange-400" />
                      <span>Daily Session Tracker</span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {completedBlocks.length}/{daySchedule.length} bloques
                    </span>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Fecha de Sesión
                      </label>
                      <input
                        type="date"
                        value={sessionDate}
                        onChange={(e) => setSessionDate(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                          Minutos de Estudio
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={720}
                          value={studyMinutes}
                          onChange={(e) => setStudyMinutes(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                          Energía (1–5)
                        </label>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((val) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setEnergyRating(val)}
                              className={`flex-1 py-2 rounded-lg font-mono font-bold border transition cursor-pointer ${
                                Number(energyRating) === val
                                  ? 'bg-emerald-600/30 border-emerald-500 text-emerald-200'
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {val}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Notas de Sesión / Bitácora Diaria
                      </label>
                      <textarea
                        rows={3}
                        value={sessionNotes}
                        onChange={(e) => setSessionNotes(e.target.value)}
                        placeholder="Ej. Completé 3 SQL Window Functions en almuerzo + 45m UoPeople..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 resize-y"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveSession}
                      disabled={savingSession}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      <span>{savingSession ? 'Guardando...' : 'Guardar Sesión Diaria'}</span>
                    </button>

                    {sessionBanner && (
                      <div
                        className={`rounded-lg border p-2.5 text-[11px] font-mono ${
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
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Sesiones Recientes ({sessions.length})
                    </div>
                    {sessions.length === 0 ? (
                      <div className="text-[11px] text-slate-500 italic">
                        Aún no hay sesiones guardadas. Marca bloques en la rutina y guarda tu día.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {sessions.slice(0, 7).map((s, i) => (
                          <div
                            key={s.sessionDate || i}
                            onClick={() =>
                              s.sessionDate && setSessionDate(String(s.sessionDate).slice(0, 10))
                            }
                            className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-slate-200">
                                {String(s.sessionDate || '').slice(0, 10)}
                              </div>
                              {s.sessionNotes && (
                                <div className="text-slate-400 truncate">{s.sessionNotes}</div>
                              )}
                            </div>
                            <div className="flex items-center gap-2 font-mono shrink-0">
                              <span className="text-emerald-400">{s.studyMinutes ?? 0}m</span>
                              <span className="text-amber-300">E:{s.energyRating ?? '-'}/5</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Profile Gap Analysis Summary */}
          {subTab === 'gaps' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-500/30 bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/30 p-5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-300">
                  <Target className="w-4 h-4" />
                  <span>Auditoría de Perfil 2027 (Drive / Sheets / Master CV)</span>
                </div>
                <h2 className="text-lg font-bold text-slate-100">
                  Análisis de Brechas &amp; Plan de Cierre
                </h2>
                <p className="text-xs text-slate-400">
                  Hallazgos auditados de CVs 01–03, OntoTab, Fitness Tracker, Career Ops, sql_arena_tracker y Master Profile Doc (sin escritura automática a Drive/Sheets).
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {gapItems.map((gap, idx) => (
                  <div
                    key={gap.id || idx}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-100">
                        {gap.area || gap.title}
                      </h3>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                        {gap.severity || gap.priority || 'Prioritario'}
                      </span>
                    </div>

                    <div className="text-xs text-slate-300 leading-relaxed">
                      <span className="font-semibold text-rose-300">Hallazgo: </span>
                      {gap.finding || gap.gap}
                    </div>

                    <div className="text-xs text-slate-200 leading-relaxed bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold text-emerald-300">Acción: </span>
                        {gap.action || gap.recommendation}
                      </div>
                    </div>

                    {gap.source && (
                      <div className="text-[10px] font-mono text-slate-400">
                        Fuente: {gap.source}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
