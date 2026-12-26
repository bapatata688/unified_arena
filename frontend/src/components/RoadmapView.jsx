import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  ExternalLink,
  Flame,
  Lock,
  Milestone,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Target,
  TrendingUp,
} from 'lucide-react';
import { ARENA_MAP } from '../constants/arenas.js';
import { apiFetch } from '../lib/api.js';

const DAY_ORDER = [
  { key: 'mon', label: 'Lun', full: 'Lunes (Tigo On-site)' },
  { key: 'tue', label: 'Mar', full: 'Martes (Tigo On-site)' },
  { key: 'wed', label: 'Mié', full: 'Miércoles (Tigo + Culto)' },
  { key: 'thu', label: 'Jue', full: 'Jueves (Tigo Remote)' },
  { key: 'fri', label: 'Vie', full: 'Viernes (Tigo 14:00 + Culto)' },
  { key: 'sat', label: 'Sáb', full: 'Sábado (Deep Work + Culto)' },
  { key: 'sun', label: 'Dom', full: 'Domingo (Culto + Review)' },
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
      'Admitido UoPeople Term 3 (inicio 28 Ene 2027). Acelerar materias durante Tigo on-site (04:00 AM wake-up) arriesga el CGPA objetivo (>= 3.80/4.00) para Georgia Tech OMSCS.',
    action:
      'Mantener carga estándar sin aceleración, proteger bloques de 04:15 AM y Sábado 05:30 AM, y sostener >= 7.0h de sueño diario.',
    source: 'Master Profile Doc + UoPeople Plan',
  },
  {
    id: 'gap-fitness-nutrition',
    area: 'Recomposición & Energía (Fitness Tracker)',
    severity: 'Operativo',
    finding:
      'Meta 180 -> 164 lb con 2,145 kcal/día, 175g proteína y 3.5L agua. Salidas de 05:15 AM hacia Salvador del Mundo exigen corte de cafeína a las 11:30 AM y Track A/B.',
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

function computePhaseProgress(phase, telemetrySummary, progressState) {
  const arenaId = phase.arena || phase.arenaId;
  const byArena = telemetrySummary?.byArena;
  let stat = null;
  if (Array.isArray(byArena)) {
    stat = byArena.find((x) => (x.id || x.arena) === arenaId);
  } else if (byArena && typeof byArena === 'object') {
    stat = byArena[arenaId];
  }

  const targetCount = phase.targetCount ?? phase.total ?? stat?.total ?? stat?.totalProblems ?? stat?.totalQuestions ?? 0;
  let completedCount = 0;

  if (stat) {
    if (arenaId === 'system-design' || arenaId === 'gcp-de') {
      completedCount = stat.correctCount ?? stat.answeredCount ?? stat.solved ?? 0;
    } else {
      completedCount = stat.solved ?? stat.solvedCount ?? 0;
    }
  } else if (phase.completedCount != null) {
    completedCount = phase.completedCount;
  } else if (progressState?.quizAttempts && (arenaId === 'system-design' || arenaId === 'gcp-de')) {
    const attempts = Array.isArray(progressState.quizAttempts)
      ? progressState.quizAttempts
      : Object.values(progressState.quizAttempts);
    completedCount = attempts.filter((a) => a.arena === arenaId && a.isCorrect).length;
  }

  const pct =
    targetCount > 0 ? Math.min(100, Number(((completedCount / targetCount) * 100).toFixed(1))) : 0;

  return { completedCount, targetCount, pct };
}

export default function RoadmapView({
  telemetrySummary,
  progressState,
  writeProtected = false,
  ownerUnlocked = false,
  onOpenTelemetry,
  onJumpToArena,
  onExportBitacora,
}) {
  const [subTab, setSubTab] = useState('roadmap'); // 'roadmap' | 'routine' | 'gaps'
  const [roadmap, setRoadmap] = useState(null);
  const [routine, setRoutine] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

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
        description: '0 -> 36 ejercicios SQL (3VL, Anti-joins, Window Functions, CTEs recursivas, Gaps & Islands).',
        milestones: [
          { id: 'hr-sql-basic', title: 'HackerRank SQL (Basic)', threshold: 12, type: 'certification' },
          { id: 'hr-sql-intermediate', title: 'HackerRank SQL (Intermediate)', threshold: 24, type: 'certification' },
          { id: 'hr-sql-advanced', title: 'HackerRank SQL (Advanced)', threshold: 36, type: 'certification' },
          { id: 'capstone-1-sql', title: 'Capstone 1: 30k-Row Credit Risk PostgreSQL EXPLAIN ANALYZE Dossier', threshold: 36, type: 'capstone' },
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
          { id: 'capstone-2-pandas', title: 'Capstone 2: Zero-Loop PyArrow ETL & Memory Downcasting Benchmark', threshold: 24, type: 'capstone' },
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
          { id: 'capstone-3-backend', title: 'Capstone 3: Resilient Cursor-Paginated Ingestion Client + FastAPI Service', threshold: 24, type: 'capstone' },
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
          { id: 'capstone-4-dsa', title: 'Capstone 4: Timed 45-Min Live Coding Mock Suite', threshold: 44, type: 'capstone' },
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
          { id: 'capstone-5-sd', title: 'Capstone 5: Medallion Streaming Platform ADR + Back-of-the-Envelope Capacity Plan', threshold: 40, type: 'capstone' },
        ],
      },
      {
        id: 'phase-6-gcp-pde',
        order: 6,
        arena: 'gcp-de',
        title: 'Phase 6 — GCP ADP -> Professional Data Engineer',
        targetCount: 40,
        unit: 'preguntas',
        description: 'Puente desde GCP Associate Data Practitioner (23e3584a246f4c149f26fea03cebcbbb) hacia GCP Professional Data Engineer + dbt/Databricks/Terraform.',
        milestones: [
          { id: 'cert-gcp-pde', title: 'Google Cloud Professional Data Engineer (PDE)', threshold: 40, type: 'certification' },
          { id: 'cert-dbt-core', title: 'dbt Analytics Engineering Certification (post-FERROSTATS dbt port)', threshold: 40, type: 'recommendation' },
          { id: 'cert-databricks-tf', title: 'Opcionales post-PDE: Databricks DE Associate / Terraform Associate', threshold: 40, type: 'recommendation' },
          { id: 'capstone-6-ferrostats', title: 'Capstone 6: FERROSTATS v2 (dbt Core + BigQuery + Dataproc Serverless + Composer)', threshold: 40, type: 'capstone' },
        ],
      },
    ];
  }, [roadmap]);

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
      // Refresh sessions list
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

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-slate-950 overflow-hidden select-text">
      {/* Sub-navigation Header */}
      <div className="px-5 py-3 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('roadmap')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              subTab === 'roadmap'
                ? 'bg-indigo-600/25 text-indigo-200 border-indigo-500/50'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Milestone className="w-3.5 h-3.5 text-indigo-400" />
            <span>0-to-All Roadmap &amp; Milestones</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('routine')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              subTab === 'routine'
                ? 'bg-emerald-600/25 text-emerald-200 border-emerald-500/50'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            <span>2027 Weekly Plan &amp; Daily Session Tracker</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('gaps')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              subTab === 'gaps'
                ? 'bg-amber-600/25 text-amber-200 border-amber-500/50'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Target className="w-3.5 h-3.5 text-amber-400" />
            <span>Profile Gap Analysis (2027 Audit)</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {isVisitor ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg bg-amber-950/50 border border-amber-700/50 text-amber-300">
              <Lock className="w-3 h-3" />
              <span>Visitor Practice Mode (read-only)</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg bg-emerald-950/50 border border-emerald-700/50 text-emerald-300">
              <ShieldCheck className="w-3 h-3" />
              <span>Owner Mode (Sync Active)</span>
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
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-6xl mx-auto space-y-6">
          {loadError && (
            <div className="rounded-xl bg-rose-950/40 border border-rose-700/60 p-3 text-xs text-rose-200 font-mono">
              {loadError}
            </div>
          )}

          {/* TAB 1: 0-to-All Roadmap & Milestones */}
          {subTab === 'roadmap' && (
            <div className="space-y-6">
              {/* Top Overview Banner */}
              <div className="rounded-xl border border-indigo-500/30 bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-950/40 p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-mono text-indigo-300 uppercase tracking-wider">
                    <TrendingUp className="w-4 h-4" />
                    <span>Ruta 0-to-All • Staff Data Engineer &amp; SWE</span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-100">
                    Progresión Completa: 128 Problemas de Código + 80 Escenarios de Arquitectura &amp; GCP PDE
                  </h2>
                  <p className="text-xs text-slate-400">
                    Cada fase desbloquea certificaciones verificables (HackerRank, GCP PDE) y Technical Capstones de portafolio.
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-right">
                    <div className="text-[10px] text-slate-400 uppercase font-mono">Global Coding</div>
                    <div className="text-base font-bold font-mono text-emerald-400">
                      {telemetrySummary?.solvedCount ?? 0}/{telemetrySummary?.totalCatalogProblems ?? 128}
                    </div>
                  </div>
                  {onOpenTelemetry && (
                    <button
                      type="button"
                      onClick={onOpenTelemetry}
                      className="px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/40 transition cursor-pointer"
                    >
                      Ver Telemetría
                    </button>
                  )}
                </div>
              </div>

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

              {/* 6 Phases Grid */}
              <div className="space-y-4">
                {phases.map((phase, idx) => {
                  const arenaId = phase.arena || phase.arenaId;
                  const arenaMeta = ARENA_MAP[arenaId] || { label: arenaId, badgeClass: 'bg-slate-800 text-slate-300 border-slate-700' };
                  const { completedCount, targetCount, pct } = computePhaseProgress(
                    phase,
                    telemetrySummary,
                    progressState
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
                          <span className="text-xs font-mono font-bold text-emerald-400">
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

                      {/* Progress bar */}
                      <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {/* Embedded Milestones & Capstones */}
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
                                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                                        {m.type || 'milestone'}
                                        {m.threshold != null ? ` • Meta: ${m.threshold}/${targetCount}` : ''}
                                      </div>
                                    </div>
                                  </div>

                                  <select
                                    aria-label={`Estado de ${m.title || mId}`}
                                    value={status}
                                    onChange={(e) => {
                                      const next = e.target.value;
                                      setMilestoneOverrides((prev) => ({ ...prev, [mId]: next }));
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

          {/* TAB 2: 2027 Weekly Plan & Daily Session Tracker */}
          {subTab === 'routine' && (
            <div className="space-y-6">
              {/* Guardrails & Targets Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Wake-Up L-V</div>
                  <div className="font-mono font-bold text-slate-100 mt-0.5">
                    {routine?.rules?.weekdayWakeUp || '04:00'} AM
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Salvador del Mundo</div>
                  <div className="font-mono font-bold text-sky-300 mt-0.5">
                    {routine?.rules?.salvadorDelMundoArrival || '06:00'} AM
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Caffeine Cutoff</div>
                  <div className="font-mono font-bold text-amber-300 mt-0.5">
                    {routine?.rules?.caffeineCutoff || '11:30'} AM
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Sueño Mínimo</div>
                  <div className="font-mono font-bold text-indigo-300 mt-0.5">
                    &ge; {routine?.rules?.minSleepHours ?? 7.0} hrs
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Nutrición / Meta</div>
                  <div className="font-mono font-bold text-emerald-300 mt-0.5">
                    {routine?.rules?.nutritionTargets?.kcal ?? 2145} kcal •{' '}
                    {routine?.rules?.nutritionTargets?.proteinGrams ?? 175}g P
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 text-[11px]">Peso / Career-Ops</div>
                  <div className="font-mono font-bold text-pink-300 mt-0.5">
                    {routine?.rules?.nutritionTargets?.startWeightLb ?? 180}&rarr;
                    {routine?.rules?.nutritionTargets?.targetWeightLb ?? 164} lb • Mes{' '}
                    {routine?.rules?.jobSearchActivationMonth ?? 4}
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
                      <p className="text-xs text-slate-300">{qp.focus}</p>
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
                      <span>Rutina Semanal 2027 (Cero Conflictos)</span>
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
                                  <span className="font-mono text-[11px] font-bold text-slate-300">
                                    {block.start}–{block.end}
                                  </span>
                                  <span
                                    className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${catClass}`}
                                  >
                                    {block.category}
                                  </span>
                                  <span className="text-xs font-semibold text-slate-100">
                                    {block.title}
                                  </span>
                                </div>
                                {block.notes && (
                                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                                    {block.notes}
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
                    <span className="text-[11px] font-mono text-slate-400">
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
                            onClick={() => s.sessionDate && setSessionDate(String(s.sessionDate).slice(0, 10))}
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

          {/* TAB 3: Profile Gap Analysis Summary */}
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
                      <div className="text-[10px] font-mono text-slate-500">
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
