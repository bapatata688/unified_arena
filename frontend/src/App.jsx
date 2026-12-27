import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import CodeEditor from './components/CodeEditor.jsx';
import ConsoleOutput from './components/ConsoleOutput.jsx';
import Navbar from './components/Navbar.jsx';
import NotebookViewer from './components/NotebookViewer.jsx';
import PostExerciseQuizModal from './components/PostExerciseQuizModal.jsx';
import ProblemDescription from './components/ProblemDescription.jsx';
import QuizPanel from './components/QuizPanel.jsx';
import RoadmapView from './components/RoadmapView.jsx';
import SocraticTutor from './components/SocraticTutor.jsx';
import StudyGuide from './components/StudyGuide.jsx';
import TelemetryModal from './components/TelemetryModal.jsx';
import { ARENA_MAP, getSqlDialectLabel } from './constants/arenas.js';
import {
  apiFetch,
  clearArenaWriteKey,
  fetchModuleFlow,
  hasArenaWriteKey,
  saveModuleProgress,
  setArenaWriteKey,
} from './lib/api.js';

const ACTIVE_ARENA_KEY = 'unified_arena_active_arena';
const ACTIVE_TRACK_KEY = 'unified_arena_active_track';
const TOP_VIEW_KEY = 'unified_arena_top_view';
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
  const [mobilePane, setMobilePane] = useState('primary'); // 'primary' | 'secondary' (< lg)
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

  const refreshTelemetry = useCallback(async () => {
    try {
      const res = await apiFetch('/api/telemetry');
      if (res.ok) {
        setTelemetrySummary(await res.json());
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
      const res = await apiFetch(`/api/problems/${encodeURIComponent(problemId)}`);
      if (!res.ok) return;
      const detail = await res.json();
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
          const [topicsRes, quizzesRes] = await Promise.all([
            apiFetch(`/api/topics?${topicParams.toString()}`),
            apiFetch(`/api/quizzes?${itemParams.toString()}`),
          ]);
          if (requestId !== catalogRequestIdRef.current) return null;

          const nextTopics = topicsRes.ok ? await topicsRes.json() : [];
          const rawQuizzes = quizzesRes.ok ? await quizzesRes.json() : [];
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

        const [topicsRes, problemsRes] = await Promise.all([
          apiFetch(`/api/topics?${topicParams.toString()}`),
          apiFetch(`/api/problems?${itemParams.toString()}`),
        ]);
        if (requestId !== catalogRequestIdRef.current) return null;

        const nextTopics = topicsRes.ok ? await topicsRes.json() : [];
        const nextProblems = problemsRes.ok ? await problemsRes.json() : [];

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

    apiFetch('/api/arenas')
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (!Array.isArray(list)) return;
        const sqlArena = list.find((a) => a.id === 'sql');
        if (sqlArena?.sqlDialect) setSqlDialect(sqlArena.sqlDialect);
      })
      .catch(() => {});

    apiFetch('/api/tracks')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setTracks(data);
      })
      .catch(() => {});

    apiFetch('/api/topics')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setAllTopics(data);
      })
      .catch(() => {});

    apiFetch('/api/roadmap')
      .then((res) => (res.ok ? res.json() : null))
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

    apiFetch('/api/progress/state')
      .then((res) => (res.ok ? res.json() : null))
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
      const [trackTopicsRes, trackProblemsRes, trackQuizzesRes] = await Promise.all([
        apiFetch(`/api/topics?${qs}`),
        apiFetch(`/api/problems?${qs}`),
        apiFetch(`/api/quizzes?${qs}`),
      ]);
      const trackTopics = trackTopicsRes.ok ? await trackTopicsRes.json() : [];
      const trackProblems = trackProblemsRes.ok ? await trackProblemsRes.json() : [];
      const rawQuizzes = trackQuizzesRes.ok ? await trackQuizzesRes.json() : [];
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
      refreshTelemetry();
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
      refreshTelemetry();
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
    setOwnerUnlocked(true);
    setLastWritePersisted(true);
    setVisitorNotice(null);
    refreshTelemetry();
  };

  const handleClearOwnerKey = () => {
    clearArenaWriteKey();
    setOwnerUnlocked(false);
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

  return (
    <div className="flex flex-col h-dvh lg:h-screen w-full bg-slate-950 text-slate-100 overflow-hidden font-sans">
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
        <div className="px-4 py-1.5 bg-amber-950/70 border-b border-amber-700/60 text-[11px] font-mono text-amber-200 flex items-center justify-between gap-2 shrink-0">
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
      ) : (
        <>
          {/* 3-Step Module Progress Strip (Non-Blocking Soft Guidance) */}
          {currentTopic && (
            <div className="px-3.5 py-1.5 bg-slate-900/75 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!isQuizArena) setLeftTab('guide');
                    setMobilePane('primary');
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
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono border transition cursor-pointer ${
                    moduleStepSummary.videoDone
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-rose-500/50'
                  }`}
                >
                  {moduleStepSummary.videoDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Circle className="w-3 h-3 text-slate-500" />
                  )}
                  <span>
                    2. Video &amp; Mini-Quiz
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
                <span className="hidden xl:inline text-[10px] font-mono text-slate-400">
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

          {isQuizArena ? (
            /* Interactive Quiz & Study Guide Split Layout */
            <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              <section
                className={`${
                  mobilePane === 'primary' ? 'flex' : 'hidden'
                } lg:flex w-full lg:w-1/2 flex-1 lg:flex-none lg:h-full min-h-0 flex-col lg:border-r border-slate-800 bg-slate-900/30`}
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
                  />
                </div>
              </section>

              <section
                className={`${
                  mobilePane === 'secondary' ? 'flex' : 'hidden'
                } lg:flex w-full lg:w-1/2 flex-1 lg:flex-none lg:h-full min-h-0 flex-col overflow-hidden`}
              >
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
              </section>
            </main>
          ) : (
            /* Coding Arena Split Layout */
            <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              {/* Left Pane: Problem / Study Guide / Blind 75 Notebooks + Socratic Tutor */}
              <section
                className={`${
                  mobilePane === 'primary' ? 'flex' : 'hidden'
                } lg:flex w-full lg:w-1/2 flex-1 lg:flex-none lg:h-full min-h-0 flex-col lg:border-r border-slate-800 bg-slate-900/30`}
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
                    />
                  )}
                  {leftTab === 'notebooks' && activeArena === 'dsa' && (
                    <NotebookViewer onLoadCode={handleLoadNotebookCode} />
                  )}
                </div>

                {/* Socratic Tutor Drawer */}
                <SocraticTutor problemId={currentProblem?.id} arena={activeArena} />
              </section>

              {/* Right Pane: Monaco Code Editor + Unified Console Output */}
              <section
                className={`${
                  mobilePane === 'secondary' ? 'flex' : 'hidden'
                } lg:flex w-full lg:w-1/2 flex-1 lg:flex-none lg:h-full min-h-0 flex-col overflow-hidden`}
              >
                <div className="h-3/5 min-h-0 border-b border-slate-800">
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
                </div>

                <div className="h-2/5 min-h-0 bg-slate-950 select-text flex flex-col overflow-y-auto">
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
                    </div>
                  )}
                </div>
              </section>
            </main>
          )}
        </>
      )}

      <TelemetryModal
        isOpen={showTelemetryModal}
        onClose={() => setShowTelemetryModal(false)}
        telemetry={telemetrySummary}
        topics={allTopics.length > 0 ? allTopics : topics}
        writeProtected={writeProtected}
        ownerUnlocked={ownerUnlocked}
        sqlDialect={sqlDialect}
      />
    </div>
  );
}
