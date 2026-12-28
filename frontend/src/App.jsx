import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Circle,
  Code2,
  FileCode2,
  HelpCircle,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import ConsoleOutput from './components/ConsoleOutput.jsx';
import Navbar from './components/Navbar.jsx';
import ProblemDescription from './components/ProblemDescription.jsx';
import SocraticTutor from './components/SocraticTutor.jsx';
import StudyGuide from './components/StudyGuide.jsx';
import { ARENA_MAP, getSqlDialectLabel } from './constants/arenas.js';
import {
  apiFetch,
  cachedApiJson,
  clearArenaWriteKey,
  fetchModuleFlow,
  hasArenaWriteKey,
  invalidateApiCache,
  prefetchApiJson,
  saveModuleProgress,
  setArenaWriteKey,
} from './lib/api.js';

const loadCodeEditor = () => import('./components/CodeEditor.jsx');
const loadRoadmapView = () => import('./components/RoadmapView.jsx');
const loadQuizPanel = () => import('./components/QuizPanel.jsx');
const loadPostExerciseQuizModal = () => import('./components/PostExerciseQuizModal.jsx');
const loadNotebookViewer = () => import('./components/NotebookViewer.jsx');
const loadTelemetryModal = () => import('./components/TelemetryModal.jsx');

const CodeEditor = lazy(loadCodeEditor);
const RoadmapView = lazy(loadRoadmapView);
const QuizPanel = lazy(loadQuizPanel);
const PostExerciseQuizModal = lazy(loadPostExerciseQuizModal);
const NotebookViewer = lazy(loadNotebookViewer);
const TelemetryModal = lazy(loadTelemetryModal);

function EditorSkeleton() {
  return (
    <div className="h-full flex flex-col bg-[#060913] animate-pulse">
      <div className="h-9 px-3 bg-slate-900/85 border-b border-slate-800/90 flex items-center justify-between">
        <div className="h-3.5 w-32 rounded bg-slate-800" />
        <div className="h-6 w-16 rounded bg-slate-800" />
      </div>
      <div className="flex-1 p-5 space-y-3">
        <div className="h-3.5 w-3/5 rounded bg-slate-900" />
        <div className="h-3.5 w-4/5 rounded bg-slate-900" />
        <div className="h-3.5 w-2/5 rounded bg-slate-900" />
        <div className="h-3.5 w-3/4 rounded bg-slate-900" />
      </div>
    </div>
  );
}

function RoadmapSkeleton() {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#060913] p-6 animate-pulse">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="h-24 rounded-2xl bg-slate-900/80 border border-slate-800/80" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-32 rounded-xl bg-slate-900/70 border border-slate-800/80" />
          <div className="h-32 rounded-xl bg-slate-900/70 border border-slate-800/80" />
          <div className="h-32 rounded-xl bg-slate-900/70 border border-slate-800/80" />
        </div>
        <div className="h-64 rounded-2xl bg-slate-900/60 border border-slate-800/80" />
      </div>
    </div>
  );
}

function QuizPanelSkeleton() {
  return (
    <div className="h-full flex flex-col bg-[#060913] animate-pulse">
      <div className="h-10 px-4 bg-slate-900/90 border-b border-slate-800/90 flex items-center justify-between">
        <div className="h-5 w-32 rounded bg-slate-800" />
        <div className="h-5 w-20 rounded bg-slate-800" />
      </div>
      <div className="flex-1 p-6 max-w-3xl w-full mx-auto space-y-4">
        <div className="h-28 rounded-xl bg-slate-900/80 border border-slate-800" />
        <div className="h-6 w-3/4 rounded bg-slate-900" />
        <div className="space-y-2.5">
          <div className="h-12 rounded-xl bg-slate-900/70 border border-slate-800" />
          <div className="h-12 rounded-xl bg-slate-900/70 border border-slate-800" />
          <div className="h-12 rounded-xl bg-slate-900/70 border border-slate-800" />
        </div>
      </div>
    </div>
  );
}

function NotebookSkeleton() {
  return (
    <div className="h-full flex flex-col bg-[#060913]/60 animate-pulse p-5 space-y-4">
      <div className="h-9 rounded-lg bg-slate-900/80 border border-slate-800" />
      <div className="h-36 rounded-xl bg-slate-900/70 border border-slate-800" />
      <div className="h-28 rounded-xl bg-slate-900/70 border border-slate-800" />
    </div>
  );
}

const ACTIVE_ARENA_KEY = 'unified_arena_active_arena';
const ACTIVE_TRACK_KEY = 'unified_arena_active_track';
const TOP_VIEW_KEY = 'unified_arena_top_view';
const LEFT_PANE_PCT_KEY = 'unified_arena_left_pane_pct';
const EDITOR_HEIGHT_PCT_KEY = 'unified_arena_editor_height_pct';
const lastProblemKey = (arena) => `unified_arena_last_problem_${arena}`;
const lastQuizKey = (arena) => `unified_arena_last_quiz_${arena}`;
const draftKey = (problemId) => `unified_arena_draft_${problemId}`;
const notesKey = (problemId) => `unified_arena_notes_${problemId}`;

function getSavedDraft(problemId, arena) {
  const unified = localStorage.getItem(draftKey(problemId));
  if (unified !== null) return unified;
  if (arena === 'sql') return localStorage.getItem(`sql_arena_draft_${problemId}`);
  if (arena === 'dsa') return localStorage.getItem(`dsa_arena_draft_${problemId}`);
  return null;
}

function getSavedProblemNotes(problemId) {
  try {
    const raw = localStorage.getItem(notesKey(problemId));
    if (!raw) return { patternNote: '', insightNote: '' };
    const parsed = JSON.parse(raw);
    return {
      patternNote: parsed?.patternNote || '',
      insightNote: parsed?.insightNote || '',
    };
  } catch {
    return { patternNote: '', insightNote: '' };
  }
}

function setSavedProblemNotes(problemId, notes) {
  try {
    localStorage.setItem(
      notesKey(problemId),
      JSON.stringify({
        patternNote: notes.patternNote || '',
        insightNote: notes.insightNote || '',
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function normalizeQuizAttemptsFromState(rawAttempts, requiredKind = 'arena') {
  const map = {};
  if (!rawAttempts) return map;
  if (Array.isArray(rawAttempts)) {
    for (const item of rawAttempts) {
      const itemKind = item?.quizKind || 'arena';
      if (requiredKind && itemKind !== requiredKind) continue;
      const qId = item.questionId || item.id;
      if (qId) {
        map[qId] = {
          isCorrect: Boolean(item.isCorrect),
          selectedOptionIds: item.selectedOptionIds || [],
          notes: item.notes || '',
          arena: item.arena,
          quizKind: itemKind,
          parentId: item.parentId || '',
        };
      }
    }
    return map;
  }
  if (typeof rawAttempts === 'object') {
    for (const [qId, item] of Object.entries(rawAttempts)) {
      const itemKind = item?.quizKind || 'arena';
      if (requiredKind && itemKind !== requiredKind) continue;
      map[qId] = {
        isCorrect: Boolean(item?.isCorrect),
        selectedOptionIds: item?.selectedOptionIds || [],
        notes: item?.notes || '',
        arena: item?.arena,
        quizKind: itemKind,
        parentId: item?.parentId || '',
      };
    }
  }
  return map;
}

function normalizeProblemNotesFromState(state) {
  const out = {};
  const ingest = (id, item) => {
    if (!id || !item) return;
    out[id] = {
      lastCode: item.lastCode ?? item.last_code ?? item.code ?? null,
      patternNote: item.patternNote ?? item.pattern_note ?? '',
      insightNote: item.insightNote ?? item.insight_note ?? '',
    };
  };

  if (Array.isArray(state?.problems)) {
    for (const item of state.problems) {
      ingest(item.problemId || item.id, item);
    }
  } else if (state?.problems && typeof state.problems === 'object') {
    for (const [id, item] of Object.entries(state.problems)) {
      ingest(id, item);
    }
  }

  if (state?.drafts && typeof state.drafts === 'object') {
    for (const [id, codeVal] of Object.entries(state.drafts)) {
      out[id] = {
        ...(out[id] || { patternNote: '', insightNote: '' }),
        lastCode: typeof codeVal === 'string' ? codeVal : codeVal?.code ?? null,
      };
    }
  }

  if (state?.notes && typeof state.notes === 'object') {
    for (const [id, noteVal] of Object.entries(state.notes)) {
      out[id] = {
        ...(out[id] || { lastCode: null }),
        patternNote: noteVal?.patternNote ?? noteVal?.pattern_note ?? out[id]?.patternNote ?? '',
        insightNote: noteVal?.insightNote ?? noteVal?.insight_note ?? out[id]?.insightNote ?? '',
      };
    }
  }

  return out;
}

export default function App() {
  const [topView, setTopView] = useState(
    () => localStorage.getItem(TOP_VIEW_KEY) || 'arena'
  );
  const [activeArena, setActiveArena] = useState(
    () => localStorage.getItem(ACTIVE_ARENA_KEY) || 'sql'
  );
  const [selectedTrack, setSelectedTrack] = useState(
    () => localStorage.getItem(ACTIVE_TRACK_KEY) || 'all'
  );

  const [sqlDialect, setSqlDialect] = useState('mysql');
  const [writeProtected, setWriteProtected] = useState(false);
  const [ownerUnlocked, setOwnerUnlocked] = useState(() => hasArenaWriteKey());
  const [lastWritePersisted, setLastWritePersisted] = useState(true);

  const [tracks, setTracks] = useState([]);
  const [allTopics, setAllTopics] = useState([]);
  const [topics, setTopics] = useState([]);
  const [problems, setProblems] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [quizAttempts, setQuizAttempts] = useState({});
  const [videoQuizAttempts, setVideoQuizAttempts] = useState({});
  const [postExerciseQuizAttempts, setPostExerciseQuizAttempts] = useState({});
  const [roadmapVideosByTopic, setRoadmapVideosByTopic] = useState({});

  const [currentTopic, setCurrentTopic] = useState(null);
  const [currentProblem, setCurrentProblem] = useState(null);
  const [currentQuiz, setCurrentQuiz] = useState(null);
  const [moduleFlow, setModuleFlow] = useState(null);
  const [loadingModuleFlow, setLoadingModuleFlow] = useState(false);
  const [savingReading, setSavingReading] = useState(false);
  const [savingVideo, setSavingVideo] = useState(false);

  const [backendConnecting, setBackendConnecting] = useState(true);
  const [slowColdStart, setSlowColdStart] = useState(false);
  const [startupError, setStartupError] = useState(null);
  const [visitorNotice, setVisitorNotice] = useState(null);

  const [leftTab, setLeftTab] = useState('problem'); // 'problem' | 'guide' | 'notebooks'
  const [guideScrollTarget, setGuideScrollTarget] = useState(null); // { section: 'theory'|'video', nonce: number }
  const [mobilePane, setMobilePane] = useState('primary'); // 'primary' | 'secondary' (< lg)
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  const [leftPanePct, setLeftPanePct] = useState(() => {
    const saved = Number(localStorage.getItem(LEFT_PANE_PCT_KEY));
    return Number.isFinite(saved) && saved >= 25 && saved <= 75 ? saved : 50;
  });
  const [editorHeightPct, setEditorHeightPct] = useState(() => {
    const saved = Number(localStorage.getItem(EDITOR_HEIGHT_PCT_KEY));
    return Number.isFinite(saved) && saved >= 25 && saved <= 80 ? saved : 60;
  });
  const [draggingSplit, setDraggingSplit] = useState(null); // null | 'horizontal' | 'vertical'
  const mainSplitRef = useRef(null);
  const rightPaneSplitRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!draggingSplit) return undefined;
    const handlePointerMove = (e) => {
      if (draggingSplit === 'horizontal' && mainSplitRef.current) {
        const rect = mainSplitRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          const pct = ((e.clientX - rect.left) / rect.width) * 100;
          const clamped = Math.round(Math.max(25, Math.min(75, pct)) * 10) / 10;
          setLeftPanePct(clamped);
          localStorage.setItem(LEFT_PANE_PCT_KEY, String(clamped));
        }
      } else if (draggingSplit === 'vertical' && rightPaneSplitRef.current) {
        const rect = rightPaneSplitRef.current.getBoundingClientRect();
        if (rect.height > 0) {
          const pct = ((e.clientY - rect.top) / rect.height) * 100;
          const clamped = Math.round(Math.max(25, Math.min(80, pct)) * 10) / 10;
          setEditorHeightPct(clamped);
          localStorage.setItem(EDITOR_HEIGHT_PCT_KEY, String(clamped));
        }
      }
    };
    const handlePointerUp = () => setDraggingSplit(null);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [draggingSplit]);

  const handleHorizontalKeyResize = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home') return;
    e.preventDefault();
    const next =
      e.key === 'Home'
        ? 50
        : Math.max(25, Math.min(75, leftPanePct + (e.key === 'ArrowRight' ? 2 : -2)));
    setLeftPanePct(next);
    localStorage.setItem(LEFT_PANE_PCT_KEY, String(next));
  };

  const handleVerticalKeyResize = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'Home') return;
    e.preventDefault();
    const next =
      e.key === 'Home'
        ? 60
        : Math.max(25, Math.min(80, editorHeightPct + (e.key === 'ArrowDown' ? 2 : -2)));
    setEditorHeightPct(next);
    localStorage.setItem(EDITOR_HEIGHT_PCT_KEY, String(next));
  };

  const [code, setCode] = useState('');
  const [patternNote, setPatternNote] = useState('');
  const [insightNote, setInsightNote] = useState('');
  const [noteSyncState, setNoteSyncState] = useState('idle'); // 'idle' | 'dirty' | 'saving' | 'saved'

  const [executing, setExecuting] = useState(false);
  const [result, setResult] = useState(null);
  const [lastAction, setLastAction] = useState(null);
  const [telemetrySummary, setTelemetrySummary] = useState(null);
  const [progressState, setProgressState] = useState(null);
  const [showTelemetryModal, setShowTelemetryModal] = useState(false);

  const topicsRef = useRef(topics);
  topicsRef.current = topics;
  const serverProblemStateRef = useRef({});
  const dirtyMapRef = useRef(new Map());
  const catalogRequestIdRef = useRef(0);

  const refreshTelemetry = useCallback(async (force = false) => {
    try {
      const data = await cachedApiJson('/api/telemetry', { ttlMs: 30_000, force });
      if (data) {
        setTelemetrySummary(data);
      }
    } catch {
      // Ignore transient startup errors
    }
  }, []);

  const syncDirtyProblems = useCallback(async (onlyProblemId = null) => {
    const entries = Array.from(dirtyMapRef.current.entries()).filter(
      ([pId]) => !onlyProblemId || pId === onlyProblemId
    );
    if (entries.length === 0) return;

    setNoteSyncState('saving');
    let allSucceeded = true;

    for (const [pId, payload] of entries) {
      try {
        const res = await apiFetch('/api/progress/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            problemId: pId,
            code: payload.code,
            lastCode: payload.code,
            patternNote: payload.patternNote,
            insightNote: payload.insightNote,
          }),
        });
        if (res.status === 401) {
          setLastWritePersisted(false);
          setVisitorNotice(
            'Modo Visitante: desbloquea la Owner Key para guardar notas y código en el servidor (borrador guardado localmente).'
          );
          allSucceeded = false;
          continue;
        }
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data.persisted === false) {
            setLastWritePersisted(false);
          } else {
            setLastWritePersisted(true);
            dirtyMapRef.current.delete(pId);
          }
        } else {
          allSucceeded = false;
        }
      } catch {
        allSucceeded = false;
      }
    }

    setNoteSyncState(
      dirtyMapRef.current.size === 0 && allSucceeded ? 'saved' : 'dirty'
    );
  }, []);

  // Periodic 30s auto-sync for dirty code drafts & notes
  useEffect(() => {
    const interval = setInterval(() => {
      if (dirtyMapRef.current.size > 0) {
        syncDirtyProblems();
      }
    }, 30_000);
    return () => clearInterval(interval);
  }, [syncDirtyProblems]);

  const loadProblem = useCallback(async (problemId, availableTopics = topicsRef.current) => {
    if (!problemId) {
      setCurrentProblem(null);
      setCode('');
      setPatternNote('');
      setInsightNote('');
      setResult(null);
      return;
    }
    try {
      const detail = await cachedApiJson(
        `/api/problems/${encodeURIComponent(problemId)}`,
        { ttlMs: 300_000 }
      );
      if (!detail) return;
      setCurrentProblem(detail);
      const probArena = detail.arena || 'sql';
      localStorage.setItem(lastProblemKey(probArena), detail.id);

      const serverEntry = serverProblemStateRef.current[detail.id];
      const savedDraft = getSavedDraft(detail.id, probArena);
      const initialCode =
        savedDraft !== null
          ? savedDraft
          : serverEntry?.lastCode != null
            ? serverEntry.lastCode
            : detail.starterCode || '';
      setCode(initialCode);

      const localNotes = getSavedProblemNotes(detail.id);
      setPatternNote(localNotes.patternNote || serverEntry?.patternNote || '');
      setInsightNote(localNotes.insightNote || serverEntry?.insightNote || '');
      setNoteSyncState(dirtyMapRef.current.has(detail.id) ? 'dirty' : 'idle');

      setResult(null);
      setLastAction(null);

      if (detail.topicId && Array.isArray(availableTopics)) {
        const matchTopic = availableTopics.find((t) => t.id === detail.topicId);
        if (matchTopic) setCurrentTopic(matchTopic);
      }
    } catch (err) {
      console.error('Failed to load problem:', err);
    }
  }, []);

  const loadArenaCatalog = useCallback(
    async (arena, track = 'all', options = {}) => {
      const {
        skipAutoSelect = false,
        targetTopicId = null,
        targetItemId = null,
      } = options;
      const requestId = ++catalogRequestIdRef.current;

      try {
        const meta = ARENA_MAP[arena] || ARENA_MAP.sql;
        const isQuiz = meta.kind === 'quiz';

        const topicParams = new URLSearchParams();
        const itemParams = new URLSearchParams();
        if (arena) {
          topicParams.set('arena', arena);
          itemParams.set('arena', arena);
        }
        if (track && track !== 'all') {
          topicParams.set('track', track);
          itemParams.set('track', track);
        }

        if (isQuiz) {
          const [rawTopics, rawQuizzes] = await Promise.all([
            cachedApiJson(`/api/topics?${topicParams.toString()}`, { ttlMs: 300_000 }).catch(
              () => []
            ),
            cachedApiJson(`/api/quizzes?${itemParams.toString()}`, { ttlMs: 30_000 }).catch(
              () => []
            ),
          ]);
          if (requestId !== catalogRequestIdRef.current) return null;

          const nextTopics = Array.isArray(rawTopics) ? rawTopics : [];
          const nextQuizzes = Array.isArray(rawQuizzes)
            ? rawQuizzes
            : rawQuizzes?.quizzes || [];

          setTopics(nextTopics);
          setQuizzes(nextQuizzes);
          setProblems([]);
          setCurrentProblem(null);

          if (nextQuizzes.length > 0) {
            const savedLastQuizId = skipAutoSelect
              ? null
              : localStorage.getItem(lastQuizKey(arena));
            const targetQuiz =
              (targetItemId && nextQuizzes.find((q) => q.id === targetItemId)) ||
              (targetTopicId && nextQuizzes.find((q) => q.topicId === targetTopicId)) ||
              (savedLastQuizId && nextQuizzes.find((q) => q.id === savedLastQuizId)) ||
              nextQuizzes[0];
            const matchTopic =
              (targetTopicId && nextTopics.find((t) => t.id === targetTopicId)) ||
              nextTopics.find((t) => t.id === targetQuiz.topicId) ||
              nextTopics[0] ||
              null;
            setCurrentTopic(matchTopic);
            setCurrentQuiz(targetQuiz);
            localStorage.setItem(lastQuizKey(arena), targetQuiz.id);
            return { items: nextQuizzes, topics: nextTopics, selectedItem: targetQuiz };
          }

          setCurrentTopic(
            (targetTopicId && nextTopics.find((t) => t.id === targetTopicId)) ||
              nextTopics[0] ||
              null
          );
          setCurrentQuiz(null);
          return { items: [], topics: nextTopics, selectedItem: null };
        }

        const [rawTopics, rawProblems] = await Promise.all([
          cachedApiJson(`/api/topics?${topicParams.toString()}`, { ttlMs: 300_000 }).catch(
            () => []
          ),
          cachedApiJson(`/api/problems?${itemParams.toString()}`, { ttlMs: 300_000 }).catch(
            () => []
          ),
        ]);
        if (requestId !== catalogRequestIdRef.current) return null;

        const nextTopics = Array.isArray(rawTopics) ? rawTopics : [];
        const nextProblems = Array.isArray(rawProblems) ? rawProblems : [];

        setTopics(nextTopics);
        setProblems(nextProblems);
        setQuizzes([]);
        setCurrentQuiz(null);

        if (nextProblems.length > 0) {
          const savedLastId = skipAutoSelect
            ? null
            : localStorage.getItem(lastProblemKey(arena));
          const targetProblem =
            (targetItemId && nextProblems.find((p) => p.id === targetItemId)) ||
            (targetTopicId && nextProblems.find((p) => p.topicId === targetTopicId)) ||
            (savedLastId && nextProblems.find((p) => p.id === savedLastId)) ||
            nextProblems[0];
          const matchTopic =
            (targetTopicId && nextTopics.find((t) => t.id === targetTopicId)) ||
            nextTopics.find((t) => t.id === targetProblem.topicId) ||
            nextTopics[0] ||
            null;
          setCurrentTopic(matchTopic);
          await loadProblem(targetProblem.id, nextTopics);
          return { items: nextProblems, topics: nextTopics, selectedItem: targetProblem };
        }

        setCurrentTopic(
          (targetTopicId && nextTopics.find((t) => t.id === targetTopicId)) ||
            nextTopics[0] ||
            null
        );
        setCurrentProblem(null);
        setCode('');
        setResult(null);
        return { items: [], topics: nextTopics, selectedItem: null };
      } catch (err) {
        console.error('Failed to load catalog:', err);
        return null;
      }
    },
    [loadProblem]
  );

  const runStartupLoad = useCallback(() => {
    setBackendConnecting(true);
    setStartupError(null);
    setSlowColdStart(false);
    const slowTimer = setTimeout(() => setSlowColdStart(true), 2500);

    const healthPromise = apiFetch('/api/health')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!data) return;
        if (data.sqlDialect) setSqlDialect(data.sqlDialect);
        if (data.writeProtected !== undefined) {
          setWriteProtected(Boolean(data.writeProtected));
        }
      });

    cachedApiJson('/api/arenas', { ttlMs: 300_000 })
      .then((list) => {
        if (!Array.isArray(list)) return;
        const sqlArena = list.find((a) => a.id === 'sql');
        if (sqlArena?.sqlDialect) setSqlDialect(sqlArena.sqlDialect);
      })
      .catch(() => {});

    cachedApiJson('/api/tracks', { ttlMs: 300_000 })
      .then((data) => {
        if (Array.isArray(data)) setTracks(data);
      })
      .catch(() => {});

    cachedApiJson('/api/topics', { ttlMs: 300_000 })
      .then((data) => {
        if (Array.isArray(data)) setAllTopics(data);
      })
      .catch(() => {});

    cachedApiJson('/api/roadmap', { ttlMs: 30_000 })
      .then((rm) => {
        if (!rm || !Array.isArray(rm.phases)) return;
        const videoIndex = {};
        for (const ph of rm.phases) {
          const pArena = ph.arena || ph.arenaId;
          for (const mod of ph.modules || []) {
            if (pArena && mod.topicId && Array.isArray(mod.youtubeVideos)) {
              videoIndex[`${pArena}:${mod.topicId}`] = mod.youtubeVideos;
            }
          }
        }
        setRoadmapVideosByTopic(videoIndex);
      })
      .catch(() => {});

    cachedApiJson('/api/progress/state', { ttlMs: 30_000 })
      .then((state) => {
        if (!state) return;
        setProgressState(state);
        if (state.writeProtected !== undefined) {
          setWriteProtected(Boolean(state.writeProtected));
        }
        if (state.accessMode === 'visitor') {
          setLastWritePersisted(false);
        }
        const normalizedProblems = normalizeProblemNotesFromState(state);
        serverProblemStateRef.current = normalizedProblems;
        const attemptsMap = normalizeQuizAttemptsFromState(state.quizAttempts, 'arena');
        const videoMap = normalizeQuizAttemptsFromState(state.videoQuizAttempts, 'video');
        const postMap = normalizeQuizAttemptsFromState(
          state.postExerciseQuizAttempts,
          'post_exercise'
        );
        setQuizAttempts((prev) => ({ ...attemptsMap, ...prev }));
        setVideoQuizAttempts((prev) => ({ ...videoMap, ...prev }));
        setPostExerciseQuizAttempts((prev) => ({ ...postMap, ...prev }));
      })
      .catch(() => {});

    const catalogPromise = loadArenaCatalog(activeArena, selectedTrack);
    refreshTelemetry();

    Promise.all([healthPromise, catalogPromise])
      .catch((err) => {
        setStartupError(
          `No se pudo conectar con el servidor backend (${err?.message || 'Timeout / Red'}).`
        );
      })
      .finally(() => {
        clearTimeout(slowTimer);
        setSlowColdStart(false);
        setBackendConnecting(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initial startup: health, arenas, tracks, topics, roadmap videos, progress/state, telemetry
  useEffect(() => {
    runStartupLoad();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Idle prefetching: warm /api/roadmap & /api/routine once startup settles
  useEffect(() => {
    if (backendConnecting) return undefined;
    const runIdlePrefetch = () => {
      prefetchApiJson('/api/roadmap', { ttlMs: 30_000 });
      prefetchApiJson('/api/routine', { ttlMs: 300_000 });
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(runIdlePrefetch, { timeout: 2500 });
      return () => window.cancelIdleCallback?.(idleId);
    }
    const timer = setTimeout(runIdlePrefetch, 1200);
    return () => clearTimeout(timer);
  }, [backendConnecting]);

  // Idle prefetching: next problem in the current module/arena
  useEffect(() => {
    if (!currentProblem || problems.length === 0) return undefined;
    const moduleProblems = currentProblem.topicId
      ? problems.filter((p) => p.topicId === currentProblem.topicId)
      : problems;
    const idx = moduleProblems.findIndex((p) => p.id === currentProblem.id);
    const nextProblem =
      idx >= 0 && idx + 1 < moduleProblems.length
        ? moduleProblems[idx + 1]
        : null;
    if (!nextProblem) return undefined;

    const prefetchNext = () => {
      prefetchApiJson(`/api/problems/${encodeURIComponent(nextProblem.id)}`, {
        ttlMs: 300_000,
      });
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(prefetchNext, { timeout: 2500 });
      return () => window.cancelIdleCallback?.(idleId);
    }
    const timer = setTimeout(prefetchNext, 1000);
    return () => clearTimeout(timer);
  }, [currentProblem, problems]);

  // Fetch 3-Step Module Flow whenever activeArena + currentTopic changes
  useEffect(() => {
    if (
      !activeArena ||
      !currentTopic?.id ||
      (currentTopic.arena && currentTopic.arena !== activeArena) ||
      !topics.some((t) => t.id === currentTopic.id)
    ) {
      setModuleFlow(null);
      return;
    }
    let cancelled = false;
    setLoadingModuleFlow(true);
    fetchModuleFlow(activeArena, currentTopic.id)
      .then((flow) => {
        if (!cancelled) setModuleFlow(flow);
      })
      .catch(() => {
        if (!cancelled) setModuleFlow(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingModuleFlow(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeArena, currentTopic?.id, currentTopic?.arena, topics]);

  const handleSelectTopView = (nextView) => {
    setTopView(nextView);
    localStorage.setItem(TOP_VIEW_KEY, nextView);
  };

  const handleSelectArena = async (nextArena) => {
    if (nextArena === activeArena && topView === 'arena') return;
    if (nextArena !== activeArena) {
      setCurrentTopic(null);
      setModuleFlow(null);
    }
    setActiveArena(nextArena);
    localStorage.setItem(ACTIVE_ARENA_KEY, nextArena);
    if (nextArena !== 'dsa' && leftTab === 'notebooks') {
      setLeftTab('problem');
    }
    const meta = ARENA_MAP[nextArena] || ARENA_MAP.sql;
    setMobilePane(meta.kind === 'quiz' ? 'secondary' : 'primary');

    const res = await loadArenaCatalog(nextArena, selectedTrack);
    if (res && res.items.length === 0 && selectedTrack !== 'all') {
      setSelectedTrack('all');
      localStorage.setItem(ACTIVE_TRACK_KEY, 'all');
      await loadArenaCatalog(nextArena, 'all');
    }
  };

  const handleJumpToArenaFromRoadmap = async (arenaId) => {
    handleSelectTopView('arena');
    await handleSelectArena(arenaId);
  };

  const handleLaunchRoadmapItem = useCallback(
    async ({ arena, topicId = null, itemId = null, kind = null, initialLeftTab = null } = {}) => {
      const targetArena = arena || 'sql';
      const meta = ARENA_MAP[targetArena] || ARENA_MAP.sql;
      const isQuiz = meta.kind === 'quiz' || kind === 'quiz';

      setTopView('arena');
      localStorage.setItem(TOP_VIEW_KEY, 'arena');
      if (targetArena !== activeArena) {
        setCurrentTopic(null);
        setModuleFlow(null);
      }
      setActiveArena(targetArena);
      localStorage.setItem(ACTIVE_ARENA_KEY, targetArena);

      if (isQuiz) {
        setLeftTab(initialLeftTab || 'guide');
        setMobilePane(initialLeftTab === 'guide' ? 'primary' : 'secondary');
      } else {
        const safeLeftTab =
          initialLeftTab === 'notebooks' && targetArena !== 'dsa'
            ? 'problem'
            : initialLeftTab || 'problem';
        setLeftTab(safeLeftTab);
        setMobilePane('primary');
      }

      if (itemId) {
        localStorage.setItem(
          isQuiz ? lastQuizKey(targetArena) : lastProblemKey(targetArena),
          itemId
        );
      }

      const catalogRes = await loadArenaCatalog(targetArena, selectedTrack, {
        skipAutoSelect: true,
        targetTopicId: topicId,
        targetItemId: itemId,
      });

      const foundTarget = catalogRes
        ? itemId
          ? catalogRes.items.some((x) => x.id === itemId)
          : topicId
            ? catalogRes.topics.some((t) => t.id === topicId) && catalogRes.items.length > 0
            : catalogRes.items.length > 0
        : false;

      if (!foundTarget && selectedTrack !== 'all') {
        setSelectedTrack('all');
        localStorage.setItem(ACTIVE_TRACK_KEY, 'all');
        await loadArenaCatalog(targetArena, 'all', {
          skipAutoSelect: true,
          targetTopicId: topicId,
          targetItemId: itemId,
        });
      }
    },
    [activeArena, loadArenaCatalog, selectedTrack]
  );

  const handleSelectTrack = async (nextTrack) => {
    setSelectedTrack(nextTrack);
    localStorage.setItem(ACTIVE_TRACK_KEY, nextTrack);

    if (nextTrack === 'all') {
      await loadArenaCatalog(activeArena, 'all');
      return;
    }

    try {
      const qs = `track=${encodeURIComponent(nextTrack)}`;
      const [rawTopics, rawProblems, rawQuizzes] = await Promise.all([
        cachedApiJson(`/api/topics?${qs}`, { ttlMs: 300_000 }).catch(() => []),
        cachedApiJson(`/api/problems?${qs}`, { ttlMs: 300_000 }).catch(() => []),
        cachedApiJson(`/api/quizzes?${qs}`, { ttlMs: 30_000 }).catch(() => []),
      ]);
      const trackTopics = Array.isArray(rawTopics) ? rawTopics : [];
      const trackProblems = Array.isArray(rawProblems) ? rawProblems : [];
      const trackQuizzes = Array.isArray(rawQuizzes)
        ? rawQuizzes
        : rawQuizzes?.quizzes || [];

      const allItems = [...trackProblems, ...trackQuizzes];
      if (allItems.length === 0) {
        setTopics([]);
        setProblems([]);
        setQuizzes([]);
        setCurrentTopic(null);
        setCurrentProblem(null);
        setCurrentQuiz(null);
        setCode('');
        return;
      }

      const currentArenaItems = allItems.filter((item) => item.arena === activeArena);
      const targetArena =
        currentArenaItems.length > 0 ? activeArena : allItems[0].arena;

      if (targetArena !== activeArena) {
        setActiveArena(targetArena);
        localStorage.setItem(ACTIVE_ARENA_KEY, targetArena);
        if (targetArena !== 'dsa' && leftTab === 'notebooks') {
          setLeftTab('problem');
        }
      }

      const targetMeta = ARENA_MAP[targetArena] || ARENA_MAP.sql;
      const scopedTopics = trackTopics.filter((t) => !t.arena || t.arena === targetArena);

      if (targetMeta.kind === 'quiz') {
        const scopedQuizzes = trackQuizzes.filter((q) => q.arena === targetArena);
        setTopics(scopedTopics);
        setQuizzes(scopedQuizzes);
        setProblems([]);
        setCurrentProblem(null);
        const firstQuiz = scopedQuizzes[0];
        if (firstQuiz) {
          const matchTopic =
            scopedTopics.find((t) => t.id === firstQuiz.topicId) || scopedTopics[0] || null;
          setCurrentTopic(matchTopic);
          setCurrentQuiz(firstQuiz);
        }
      } else {
        const scopedProblems = trackProblems.filter((p) => p.arena === targetArena);
        setTopics(scopedTopics);
        setProblems(scopedProblems);
        setQuizzes([]);
        setCurrentQuiz(null);
        const firstProb = scopedProblems[0];
        if (firstProb) {
          const matchTopic =
            scopedTopics.find((t) => t.id === firstProb.topicId) || scopedTopics[0] || null;
          setCurrentTopic(matchTopic);
          await loadProblem(firstProb.id, scopedTopics);
        }
      }
    } catch (err) {
      console.error('Failed to filter by certification track:', err);
    }
  };

  const handleSelectTopic = (topic) => {
    setCurrentTopic(topic);
    const meta = ARENA_MAP[activeArena] || ARENA_MAP.sql;
    if (meta.kind === 'quiz') {
      const firstQuiz = quizzes.find((q) => q.topicId === topic.id);
      if (firstQuiz) {
        setCurrentQuiz(firstQuiz);
        localStorage.setItem(lastQuizKey(activeArena), firstQuiz.id);
      }
    } else {
      const firstOfTopic = problems.find((p) => p.topicId === topic.id);
      if (firstOfTopic) {
        loadProblem(firstOfTopic.id);
      }
    }
  };

  const handleSelectProblem = (problemSummary) => {
    loadProblem(problemSummary.id);
  };

  const handleSelectQuiz = (quizSummary) => {
    setCurrentQuiz(quizSummary);
    localStorage.setItem(lastQuizKey(activeArena), quizSummary.id);
    if (quizSummary.topicId) {
      const matchTopic = topics.find((t) => t.id === quizSummary.topicId);
      if (matchTopic) setCurrentTopic(matchTopic);
    }
  };

  const markProblemDirty = (problemId, nextCode, nextPattern, nextInsight) => {
    dirtyMapRef.current.set(problemId, {
      code: nextCode,
      patternNote: nextPattern,
      insightNote: nextInsight,
    });
    setNoteSyncState('dirty');
  };

  const handleCodeChange = (newCode) => {
    setCode(newCode);
    if (currentProblem) {
      localStorage.setItem(draftKey(currentProblem.id), newCode);
      markProblemDirty(currentProblem.id, newCode, patternNote, insightNote);
    }
  };

  const handlePatternNoteChange = (nextPattern) => {
    setPatternNote(nextPattern);
    if (currentProblem) {
      setSavedProblemNotes(currentProblem.id, {
        patternNote: nextPattern,
        insightNote,
      });
      markProblemDirty(currentProblem.id, code, nextPattern, insightNote);
    }
  };

  const handleInsightNoteChange = (nextInsight) => {
    setInsightNote(nextInsight);
    if (currentProblem) {
      setSavedProblemNotes(currentProblem.id, {
        patternNote,
        insightNote: nextInsight,
      });
      markProblemDirty(currentProblem.id, code, patternNote, nextInsight);
    }
  };

  const handleReset = () => {
    if (!currentProblem) return;
    localStorage.removeItem(draftKey(currentProblem.id));
    const starter = currentProblem.starterCode || '';
    setCode(starter);
    setResult(null);
    setLastAction(null);
    markProblemDirty(currentProblem.id, starter, patternNote, insightNote);
  };

  const handleLoadNotebookCode = (cellCode) => {
    setCode(cellCode);
    if (currentProblem) {
      localStorage.setItem(draftKey(currentProblem.id), cellCode);
      markProblemDirty(currentProblem.id, cellCode, patternNote, insightNote);
    }
  };

  const executeEndpoint = useCallback(
    async (endpoint, actionLabel) => {
      if (!currentProblem || !code.trim() || executing) return;
      setExecuting(true);
      setLastAction(actionLabel);
      setMobilePane('secondary');
      try {
        const payload = {
          problemId: currentProblem.id,
          code,
          ...(activeArena === 'sql' ? { query: code } : {}),
        };
        const res = await apiFetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        setResult(data);
        if (res.status === 401 || data.persisted === false || data.accessMode === 'visitor') {
          setLastWritePersisted(false);
          if (actionLabel === 'Submit') {
            setVisitorNotice(
              'Visitor Mode: tu envío fue evaluado en vivo pero no guardado en Neon DB. Abre el menú ⋯ para ingresar tu ARENA_WRITE_KEY.'
            );
          }
        } else if (actionLabel === 'Submit') {
          setLastWritePersisted(true);
        }
        if (actionLabel === 'Submit') {
          refreshTelemetry();
          if (data.status === 'ACCEPTED') {
            markProblemDirty(currentProblem.id, code, patternNote, insightNote);
            syncDirtyProblems(currentProblem.id);
          }
        }
      } catch (err) {
        setResult({
          status: activeArena === 'sql' ? 'SYNTAX_ERROR' : 'RUNTIME_ERROR',
          error: `Network/API Error: ${err.message}`,
          executionTimeMs: 0,
        });
      } finally {
        setExecuting(false);
      }
    },
    [
      currentProblem,
      code,
      executing,
      activeArena,
      refreshTelemetry,
      patternNote,
      insightNote,
      syncDirtyProblems,
    ]
  );

  const handleRun = useCallback(() => executeEndpoint('/api/run', 'Run'), [executeEndpoint]);
  const handleSubmit = useCallback(
    () => executeEndpoint('/api/submit', 'Submit'),
    [executeEndpoint]
  );

  const handleVisitorBlocked = useCallback((sourceLabel = '') => {
    setLastWritePersisted(false);
    setVisitorNotice(
      `Visitor Mode (401${sourceLabel ? ` · ${sourceLabel}` : ''}): tu avance se evaluó localmente pero no se persistió en Neon DB. Abre el menú ⋯ arriba a la derecha para desbloquear tu Owner Key.`
    );
  }, []);

  const handleQuizSubmitted = (questionId, attemptInfo) => {
    setQuizAttempts((prev) => ({
      ...prev,
      [questionId]: attemptInfo,
    }));
    if (attemptInfo.persisted === false) {
      handleVisitorBlocked('quiz');
    }
    refreshTelemetry();
  };

  const handleToggleReadingCompleted = async (nextVal) => {
    if (!activeArena || !currentTopic?.id || savingReading) return;
    setSavingReading(true);
    try {
      const res = await saveModuleProgress({
        arena: activeArena,
        topicId: currentTopic.id,
        readingCompleted: nextVal,
      });
      if (!res.ok || res.persisted === false) {
        if (res.status === 401 || res.persisted === false) {
          handleVisitorBlocked('lectura');
        }
        return;
      }
      setModuleFlow((prev) => ({
        ...(prev || { arena: activeArena, topicId: currentTopic.id }),
        readingCompleted: Boolean(res.progress?.readingCompleted ?? nextVal),
      }));
      invalidateApiCache('/api/modules');
      invalidateApiCache('/api/roadmap');
      refreshTelemetry(true);
    } catch (err) {
      console.error('Failed to save reading progress:', err);
    } finally {
      setSavingReading(false);
    }
  };

  const handleToggleVideoCompleted = async (nextVal) => {
    if (!activeArena || !currentTopic?.id || savingVideo) return;
    setSavingVideo(true);
    try {
      const res = await saveModuleProgress({
        arena: activeArena,
        topicId: currentTopic.id,
        videoCompleted: nextVal,
      });
      if (!res.ok || res.persisted === false) {
        if (res.status === 401 || res.persisted === false) {
          handleVisitorBlocked('video');
        }
        return;
      }
      setModuleFlow((prev) => ({
        ...(prev || { arena: activeArena, topicId: currentTopic.id }),
        videoCompleted: Boolean(res.progress?.videoCompleted ?? nextVal),
      }));
      invalidateApiCache('/api/modules');
      invalidateApiCache('/api/roadmap');
      refreshTelemetry(true);
    } catch (err) {
      console.error('Failed to save video progress:', err);
    } finally {
      setSavingVideo(false);
    }
  };

  const handleVideoQuizSubmitted = (questionId, attemptInfo) => {
    setVideoQuizAttempts((prev) => ({
      ...prev,
      [questionId]: attemptInfo,
    }));
    if (attemptInfo.isCorrect) {
      setModuleFlow((prev) => {
        if (!prev) return prev;
        const existing = Array.isArray(prev.videoQuizPassedIds) ? prev.videoQuizPassedIds : [];
        return existing.includes(questionId)
          ? prev
          : { ...prev, videoQuizPassedIds: [...existing, questionId] };
      });
    }
    if (attemptInfo.persisted === false) {
      handleVisitorBlocked('mini-quiz video');
    }
    refreshTelemetry();
  };

  const handlePostExerciseSubmitted = (questionId, attemptInfo) => {
    setPostExerciseQuizAttempts((prev) => ({
      ...prev,
      [questionId]: attemptInfo,
    }));
    if (attemptInfo.isCorrect) {
      setModuleFlow((prev) => {
        if (!prev) return prev;
        const existing = Array.isArray(prev.postQuizPassedIds) ? prev.postQuizPassedIds : [];
        return existing.includes(questionId)
          ? prev
          : { ...prev, postQuizPassedIds: [...existing, questionId] };
      });
    }
    if (attemptInfo.persisted === false) {
      handleVisitorBlocked('consolidación');
    }
    refreshTelemetry();
  };

  const handleSaveOwnerKey = (key) => {
    setArenaWriteKey(key);
    invalidateApiCache();
    setOwnerUnlocked(true);
    setLastWritePersisted(true);
    setVisitorNotice(null);
    refreshTelemetry(true);
  };

  const handleClearOwnerKey = () => {
    clearArenaWriteKey();
    invalidateApiCache();
    setOwnerUnlocked(false);
    refreshTelemetry(true);
  };

  const handleExportBitacora = async () => {
    try {
      const res = await apiFetch('/api/export/bitacora?format=md');
      if (!res.ok) {
        setVisitorNotice(
          `No se pudo exportar la bitácora (HTTP ${res.status}). Verifica la conexión con el servidor.`
        );
        return;
      }
      const md = await res.text();
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bitacora_unified_arena_${new Date().toISOString().slice(0, 10)}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setVisitorNotice(`Error de red al exportar bitácora: ${err.message}`);
    }
  };

  const arenaMeta = ARENA_MAP[activeArena] || ARENA_MAP.sql;
  const isQuizArena = arenaMeta.kind === 'quiz';
  const dialectLabel = getSqlDialectLabel(sqlDialect);

  const isSolved = Boolean(
    currentProblem && telemetrySummary?.solvedProblems?.includes(currentProblem.id)
  );
  const isVisitorReadOnly = (writeProtected && !ownerUnlocked) || !lastWritePersisted;

  const enrichedTopic = useMemo(() => {
    if (!currentTopic) return null;
    const roadmapVideos = roadmapVideosByTopic[`${activeArena}:${currentTopic.id}`];
    if (Array.isArray(currentTopic.youtubeVideos) && currentTopic.youtubeVideos.length > 0) {
      return currentTopic;
    }
    return {
      ...currentTopic,
      youtubeVideos: Array.isArray(roadmapVideos) ? roadmapVideos : [],
    };
  }, [currentTopic, roadmapVideosByTopic, activeArena]);

  const moduleStepSummary = useMemo(() => {
    const readingDone = Boolean(moduleFlow?.readingCompleted);
    const videoQuizzes = Array.isArray(moduleFlow?.videoMiniQuizzes)
      ? moduleFlow.videoMiniQuizzes
      : [];
    const videoQuizDoneCount = videoQuizzes.filter((q) => {
      const live = videoQuizAttempts[q.id];
      return live !== undefined ? Boolean(live.isCorrect) : Boolean(q.lastCorrect);
    }).length;
    const videoDone =
      Boolean(moduleFlow?.videoCompleted) &&
      (videoQuizzes.length === 0 || videoQuizDoneCount >= videoQuizzes.length);

    const topicItems = isQuizArena
      ? quizzes.filter((q) => !currentTopic?.id || q.topicId === currentTopic.id)
      : problems.filter((p) => !currentTopic?.id || p.topicId === currentTopic.id);
    const solvedSet = new Set(telemetrySummary?.solvedProblems || []);
    const itemsDoneCount = topicItems.filter((it) => {
      if (isQuizArena) {
        const att = quizAttempts[it.id];
        return att !== undefined ? Boolean(att.isCorrect) : Boolean(it.lastCorrect);
      }
      return solvedSet.has(it.id);
    }).length;

    return {
      readingDone,
      videoWatched: Boolean(moduleFlow?.videoCompleted),
      videoQuizDoneCount,
      videoQuizTotal: videoQuizzes.length,
      videoDone,
      itemsDoneCount,
      itemsTotal: topicItems.length,
    };
  }, [
    moduleFlow,
    videoQuizAttempts,
    isQuizArena,
    quizzes,
    problems,
    currentTopic?.id,
    telemetrySummary?.solvedProblems,
    quizAttempts,
  ]);

  const activeItemId = isQuizArena ? currentQuiz?.id : currentProblem?.id;
  const currentPostExerciseQuiz =
    (activeItemId && moduleFlow?.postExerciseQuizzes?.[activeItemId]) || null;
  const currentPostExerciseAttempt = currentPostExerciseQuiz
    ? postExerciseQuizAttempts[currentPostExerciseQuiz.id] || null
    : null;

  const handleNavbarPreload = useCallback(
    (e) => {
      const btn = e.target?.closest?.('button, [role="tab"]');
      if (!btn) return;
      const label = (btn.textContent || '').trim();
      if (label.includes('Roadmap')) {
        loadRoadmapView();
        prefetchApiJson('/api/roadmap', { ttlMs: 30_000 });
        prefetchApiJson('/api/routine', { ttlMs: 300_000 });
      } else if (label.includes('Arena')) {
        if (isQuizArena) loadQuizPanel();
        else loadCodeEditor();
      }
    },
    [isQuizArena]
  );

  return (
    <div className="flex flex-col h-dvh lg:h-screen w-full bg-slate-950 text-slate-100 overflow-clip font-sans">
      <div
        className="contents"
        onMouseOverCapture={handleNavbarPreload}
        onFocusCapture={handleNavbarPreload}
      >
        <Navbar
          topView={topView}
          onSelectTopView={handleSelectTopView}
          activeArena={activeArena}
          onSelectArena={handleSelectArena}
          tracks={tracks}
          selectedTrack={selectedTrack}
          onSelectTrack={handleSelectTrack}
          topics={topics}
          problems={problems}
          quizzes={quizzes}
          quizAttempts={quizAttempts}
          currentTopic={currentTopic}
          currentProblem={currentProblem}
          currentQuiz={currentQuiz}
          onSelectTopic={handleSelectTopic}
          onSelectProblem={handleSelectProblem}
          onSelectQuiz={handleSelectQuiz}
          telemetrySummary={telemetrySummary}
          onOpenTelemetry={() => setShowTelemetryModal(true)}
          onExportBitacora={handleExportBitacora}
          onRun={handleRun}
          onSubmit={handleSubmit}
          loading={executing}
          sqlDialect={sqlDialect}
          writeProtected={writeProtected}
          ownerUnlocked={ownerUnlocked}
          onSaveOwnerKey={handleSaveOwnerKey}
          onClearOwnerKey={handleClearOwnerKey}
        />
      </div>

      {/* Render Cold-Start (~45s) & Startup Retry Banners */}
      {backendConnecting && slowColdStart && (
        <div className="px-4 py-1.5 bg-sky-950/70 border-b border-sky-700/60 text-xs font-mono text-sky-200 flex items-center justify-center gap-2 shrink-0">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-300 shrink-0" />
          <span>Conectando con el servidor backend (Render cold-start ~30–45s)...</span>
        </div>
      )}

      {startupError && (
        <div className="px-4 py-2 bg-rose-950/75 border-b border-rose-700/60 text-xs font-mono text-rose-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{startupError}</span>
          </div>
          <button
            type="button"
            onClick={runStartupLoad}
            className="px-2.5 py-1 rounded bg-rose-800/80 hover:bg-rose-700 text-white font-semibold cursor-pointer shrink-0"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Non-blocking Visitor Mode (401 / persisted: false) Banner */}
      {visitorNotice && (
        <div className="px-4 py-1.5 bg-amber-950/70 border-b border-amber-700/60 text-xs font-mono text-amber-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">{visitorNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setVisitorNotice(null)}
            aria-label="Cerrar aviso de Visitor Mode"
            className="p-0.5 text-amber-300 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {topView === 'roadmap' ? (
        <Suspense fallback={<RoadmapSkeleton />}>
          <RoadmapView
            telemetrySummary={telemetrySummary}
            progressState={progressState}
            quizAttempts={quizAttempts}
            writeProtected={writeProtected}
            ownerUnlocked={ownerUnlocked}
            onOpenTelemetry={() => setShowTelemetryModal(true)}
            onJumpToArena={handleJumpToArenaFromRoadmap}
            onLaunchRoadmapItem={handleLaunchRoadmapItem}
            onExportBitacora={handleExportBitacora}
          />
        </Suspense>
      ) : (
        <>
          {/* 3-Step Module Progress Strip (Non-Blocking Soft Guidance) */}
          {currentTopic && (
            <div className="px-3.5 py-1.5 bg-slate-900/75 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!isQuizArena) setLeftTab('guide');
                    setMobilePane('primary');
                    setGuideScrollTarget({ section: 'theory', nonce: Date.now() });
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono border transition cursor-pointer ${
                    moduleStepSummary.readingDone
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-indigo-500/50'
                  }`}
                >
                  {moduleStepSummary.readingDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Circle className="w-3 h-3 text-slate-500" />
                  )}
                  <span>1. Teoría</span>
                </button>

                <span className="text-slate-600">·</span>

                <button
                  type="button"
                  onClick={() => {
                    if (!isQuizArena) setLeftTab('guide');
                    setMobilePane('primary');
                    setGuideScrollTarget({ section: 'video', nonce: Date.now() });
                  }}
                  title="Ir al reproductor de video y Mini-Quiz del módulo"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono border transition cursor-pointer ${
                    moduleStepSummary.videoDone
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : moduleStepSummary.videoWatched
                        ? 'bg-sky-500/15 border-sky-400/50 text-sky-200 hover:border-sky-400'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-rose-500/50'
                  }`}
                >
                  {moduleStepSummary.videoDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  ) : moduleStepSummary.videoWatched ? (
                    <CheckCircle2 className="w-3 h-3 text-sky-400" />
                  ) : (
                    <Circle className="w-3 h-3 text-slate-500" />
                  )}
                  <span>
                    {moduleStepSummary.videoWatched
                      ? '2. Video ✓ · Mini-Quiz'
                      : '2. Video & Mini-Quiz'}
                    {moduleStepSummary.videoQuizTotal > 0
                      ? ` (${moduleStepSummary.videoQuizDoneCount}/${moduleStepSummary.videoQuizTotal})`
                      : ''}
                  </span>
                </button>

                <span className="text-slate-600">·</span>

                <button
                  type="button"
                  onClick={() => {
                    if (!isQuizArena) {
                      setLeftTab('problem');
                      setMobilePane('primary');
                    } else {
                      setMobilePane('secondary');
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono border transition cursor-pointer ${
                    moduleStepSummary.itemsTotal > 0 &&
                    moduleStepSummary.itemsDoneCount >= moduleStepSummary.itemsTotal
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-teal-500/50'
                  }`}
                >
                  <span>
                    3. Ejercicios &amp; Consolidación {moduleStepSummary.itemsDoneCount}/
                    {moduleStepSummary.itemsTotal}
                  </span>
                </button>
              </div>

              {(!moduleStepSummary.readingDone || !moduleStepSummary.videoWatched) && (
                <span className="hidden xl:inline text-xs font-mono text-slate-400">
                  Guía sugerida: revisa Teoría + Video cuando quieras reforzar la base, bro.
                </span>
              )}
            </div>
          )}

          {/* Mobile / Tablet (< lg) Ergonomic Pane Switcher */}
          <div className="lg:hidden px-3 h-9 bg-slate-900/95 border-b border-slate-800 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobilePane('primary')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                mobilePane === 'primary'
                  ? 'bg-indigo-600/25 text-indigo-200 border-indigo-500/50'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              {isQuizArena ? (
                <>
                  <BookOpen className="w-3.5 h-3.5 text-teal-400" />
                  <span>Guía de Estudio</span>
                </>
              ) : (
                <>
                  <FileCode2 className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Enunciado / Guía</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('secondary')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                mobilePane === 'secondary'
                  ? 'bg-emerald-600/25 text-emerald-200 border-emerald-500/50'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              {isQuizArena ? (
                <>
                  <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Quiz</span>
                </>
              ) : (
                <>
                  <Code2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Editor &amp; Consola</span>
                  {result && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        result.status === 'ACCEPTED' ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                  )}
                </>
              )}
            </button>
          </div>

          {draggingSplit && (
            <div
              className={`fixed inset-0 z-50 ${
                draggingSplit === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'
              }`}
            />
          )}

          {isQuizArena ? (
            /* Interactive Quiz & Study Guide Split Layout (Resizable on Desktop) */
            <main
              ref={mainSplitRef}
              className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
            >
              <section
                style={isDesktop ? { width: `${leftPanePct}%` } : undefined}
                className={`${
                  mobilePane === 'primary' ? 'flex' : 'hidden'
                } lg:flex w-full flex-1 lg:flex-none lg:h-full min-h-0 min-w-0 flex-col bg-slate-900/30`}
              >
                <div className="h-9 px-3.5 bg-slate-900/80 border-b border-slate-800 flex items-center justify-between select-none shrink-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200 truncate">
                    <BookOpen className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                    <span className="truncate">{currentTopic?.title || arenaMeta.label}</span>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden select-text">
                  <StudyGuide
                    arena={activeArena}
                    topic={enrichedTopic}
                    moduleFlow={moduleFlow}
                    loadingFlow={loadingModuleFlow}
                    savingReading={savingReading}
                    savingVideo={savingVideo}
                    onToggleReadingCompleted={handleToggleReadingCompleted}
                    onToggleVideoCompleted={handleToggleVideoCompleted}
                    onVideoQuizSubmitted={handleVideoQuizSubmitted}
                    videoQuizAttempts={videoQuizAttempts}
                    writeProtected={writeProtected}
                    ownerUnlocked={ownerUnlocked}
                    onVisitorBlocked={handleVisitorBlocked}
                    scrollTarget={guideScrollTarget}
                  />
                </div>
              </section>

              <div
                role="separator"
                tabIndex={0}
                aria-label="Redimensionar paneles izquierdo y derecho"
                aria-orientation="vertical"
                aria-valuemin={25}
                aria-valuemax={75}
                aria-valuenow={Math.round(leftPanePct)}
                title="Arrastra para extender o comprimir · Doble clic para 50/50"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setDraggingSplit('horizontal');
                }}
                onDoubleClick={() => {
                  setLeftPanePct(50);
                  localStorage.setItem(LEFT_PANE_PCT_KEY, '50');
                }}
                onKeyDown={handleHorizontalKeyResize}
                className={`hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center group transition-colors select-none ${
                  draggingSplit === 'horizontal'
                    ? 'bg-indigo-500/70'
                    : 'bg-slate-800/80 hover:bg-indigo-500/45'
                }`}
              >
                <div
                  className={`w-0.5 h-10 rounded-full transition-colors ${
                    draggingSplit === 'horizontal'
                      ? 'bg-indigo-200'
                      : 'bg-slate-600 group-hover:bg-indigo-300'
                  }`}
                />
              </div>

              <section
                className={`${
                  mobilePane === 'secondary' ? 'flex' : 'hidden'
                } lg:flex w-full flex-1 lg:h-full min-h-0 min-w-0 flex-col overflow-hidden`}
              >
                <Suspense fallback={<QuizPanelSkeleton />}>
                  <QuizPanel
                    arena={activeArena}
                    questions={quizzes}
                    currentQuestion={currentQuiz}
                    onSelectQuestion={handleSelectQuiz}
                    quizAttempts={quizAttempts}
                    onQuizSubmitted={handleQuizSubmitted}
                    postExerciseQuiz={currentPostExerciseQuiz}
                    postExerciseAttempt={currentPostExerciseAttempt}
                    onPostExerciseSubmitted={handlePostExerciseSubmitted}
                    onVisitorBlocked={handleVisitorBlocked}
                    writeProtected={writeProtected}
                    ownerUnlocked={ownerUnlocked}
                  />
                </Suspense>
              </section>
            </main>
          ) : (
            /* Coding Arena Split Layout (Resizable Left/Right & Editor/Console on Desktop) */
            <main
              ref={mainSplitRef}
              className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
            >
              {/* Left Pane: Problem / Study Guide / Blind 75 Notebooks + Socratic Tutor */}
              <section
                style={isDesktop ? { width: `${leftPanePct}%` } : undefined}
                className={`${
                  mobilePane === 'primary' ? 'flex' : 'hidden'
                } lg:flex w-full flex-1 lg:flex-none lg:h-full min-h-0 min-w-0 flex-col bg-slate-900/30`}
              >
                {/* Workspace Tabs */}
                <div className="h-9 px-3 bg-slate-900/80 border-b border-slate-800 flex items-center select-none shrink-0">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setLeftTab('problem')}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                        leftTab === 'problem'
                          ? 'bg-slate-800 text-slate-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Problem</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setLeftTab('guide')}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                        leftTab === 'guide'
                          ? 'bg-slate-800 text-slate-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 text-teal-400" />
                      <span>Guide</span>
                    </button>

                    {activeArena === 'dsa' && (
                      <button
                        type="button"
                        onClick={() => setLeftTab('notebooks')}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                          leftTab === 'notebooks'
                            ? 'bg-slate-800 text-emerald-300'
                            : 'text-slate-400 hover:text-emerald-300'
                        }`}
                      >
                        <BookMarked className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Notebooks</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Tab Content */}
                <div className="flex-1 min-h-0 overflow-hidden select-text">
                  {leftTab === 'problem' && (
                    <ProblemDescription
                      problem={currentProblem}
                      isSolved={isSolved}
                      sqlDialect={sqlDialect}
                      patternNote={patternNote}
                      insightNote={insightNote}
                      onPatternNoteChange={handlePatternNoteChange}
                      onInsightNoteChange={handleInsightNoteChange}
                      onSaveNotesNow={() => {
                        if (currentProblem) {
                          markProblemDirty(currentProblem.id, code, patternNote, insightNote);
                          syncDirtyProblems(currentProblem.id);
                        }
                      }}
                      noteSyncState={noteSyncState}
                      isVisitorReadOnly={isVisitorReadOnly}
                    />
                  )}
                  {leftTab === 'guide' && (
                    <StudyGuide
                      arena={activeArena}
                      topic={enrichedTopic}
                      moduleFlow={moduleFlow}
                      loadingFlow={loadingModuleFlow}
                      savingReading={savingReading}
                      savingVideo={savingVideo}
                      onToggleReadingCompleted={handleToggleReadingCompleted}
                      onToggleVideoCompleted={handleToggleVideoCompleted}
                      onVideoQuizSubmitted={handleVideoQuizSubmitted}
                      videoQuizAttempts={videoQuizAttempts}
                      writeProtected={writeProtected}
                      ownerUnlocked={ownerUnlocked}
                      onVisitorBlocked={handleVisitorBlocked}
                      scrollTarget={guideScrollTarget}
                    />
                  )}
                  {leftTab === 'notebooks' && activeArena === 'dsa' && (
                    <Suspense fallback={<NotebookSkeleton />}>
                      <NotebookViewer onLoadCode={handleLoadNotebookCode} />
                    </Suspense>
                  )}
                </div>

                {/* Socratic Tutor Drawer */}
                <SocraticTutor problemId={currentProblem?.id} arena={activeArena} />
              </section>

              <div
                role="separator"
                tabIndex={0}
                aria-label="Redimensionar paneles izquierdo y derecho"
                aria-orientation="vertical"
                aria-valuemin={25}
                aria-valuemax={75}
                aria-valuenow={Math.round(leftPanePct)}
                title="Arrastra para extender o comprimir · Doble clic para 50/50"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setDraggingSplit('horizontal');
                }}
                onDoubleClick={() => {
                  setLeftPanePct(50);
                  localStorage.setItem(LEFT_PANE_PCT_KEY, '50');
                }}
                onKeyDown={handleHorizontalKeyResize}
                className={`hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center group transition-colors select-none ${
                  draggingSplit === 'horizontal'
                    ? 'bg-indigo-500/70'
                    : 'bg-slate-800/80 hover:bg-indigo-500/45'
                }`}
              >
                <div
                  className={`w-0.5 h-10 rounded-full transition-colors ${
                    draggingSplit === 'horizontal'
                      ? 'bg-indigo-200'
                      : 'bg-slate-600 group-hover:bg-indigo-300'
                  }`}
                />
              </div>

              {/* Right Pane: Monaco Code Editor + Unified Console Output */}
              <section
                ref={rightPaneSplitRef}
                className={`${
                  mobilePane === 'secondary' ? 'flex' : 'hidden'
                } lg:flex w-full flex-1 lg:h-full min-h-0 min-w-0 flex-col overflow-hidden`}
              >
                <div
                  style={{ height: `${editorHeightPct}%` }}
                  className="min-h-0 shrink-0"
                >
                  <Suspense fallback={<EditorSkeleton />}>
                    <CodeEditor
                      code={code}
                      language={arenaMeta.language}
                      filename={arenaMeta.filename}
                      arenaLabel={arenaMeta.label}
                      runtimeLabel={activeArena === 'sql' ? dialectLabel : 'Python 3.12'}
                      onChange={handleCodeChange}
                      onReset={handleReset}
                      onRun={handleRun}
                      onSubmit={handleSubmit}
                    />
                  </Suspense>
                </div>

                <div
                  role="separator"
                  tabIndex={0}
                  aria-label="Redimensionar editor y consola"
                  aria-orientation="horizontal"
                  aria-valuemin={25}
                  aria-valuemax={80}
                  aria-valuenow={Math.round(editorHeightPct)}
                  title="Arrastra para redimensionar editor/consola · Doble clic para 60/40"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setDraggingSplit('vertical');
                  }}
                  onDoubleClick={() => {
                    setEditorHeightPct(60);
                    localStorage.setItem(EDITOR_HEIGHT_PCT_KEY, '60');
                  }}
                  onKeyDown={handleVerticalKeyResize}
                  className={`h-1.5 shrink-0 cursor-row-resize flex items-center justify-center group transition-colors select-none ${
                    draggingSplit === 'vertical'
                      ? 'bg-indigo-500/70'
                      : 'bg-slate-800/80 hover:bg-indigo-500/45'
                  }`}
                >
                  <div
                    className={`h-0.5 w-10 rounded-full transition-colors ${
                      draggingSplit === 'vertical'
                        ? 'bg-indigo-200'
                        : 'bg-slate-600 group-hover:bg-indigo-300'
                    }`}
                  />
                </div>

                <div className="flex-1 min-h-0 bg-slate-950 select-text flex flex-col overflow-y-auto">
                  <div
                    className={
                      result?.status === 'ACCEPTED' && currentPostExerciseQuiz
                        ? 'shrink-0 min-h-[160px]'
                        : 'flex-1 min-h-0'
                    }
                  >
                    <ConsoleOutput
                      result={result}
                      loading={executing}
                      arena={activeArena}
                      lastAction={lastAction}
                      sqlDialect={sqlDialect}
                    />
                  </div>
                  {result?.status === 'ACCEPTED' && currentPostExerciseQuiz && (
                    <div className="shrink-0">
                      <Suspense fallback={null}>
                        <PostExerciseQuizModal
                          quiz={currentPostExerciseQuiz}
                          arena={activeArena}
                          topicId={currentProblem?.topicId || currentTopic?.id || ''}
                          parentId={currentProblem?.id || ''}
                          mode="console"
                          attemptInfo={currentPostExerciseAttempt}
                          onSubmitted={handlePostExerciseSubmitted}
                          writeProtected={writeProtected}
                          ownerUnlocked={ownerUnlocked}
                          onVisitorBlocked={handleVisitorBlocked}
                        />
                      </Suspense>
                    </div>
                  )}
                </div>
              </section>
            </main>
          )}
        </>
      )}

      {showTelemetryModal && (
        <Suspense fallback={null}>
          <TelemetryModal
            isOpen={showTelemetryModal}
            onClose={() => setShowTelemetryModal(false)}
            telemetry={telemetrySummary}
            topics={allTopics.length > 0 ? allTopics : topics}
            writeProtected={writeProtected}
            ownerUnlocked={ownerUnlocked}
            sqlDialect={sqlDialect}
          />
        </Suspense>
      )}
    </div>
  );
}
