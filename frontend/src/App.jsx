import { useCallback, useEffect, useRef, useState } from 'react';
import { BookMarked, BookOpen, FileCode2 } from 'lucide-react';
import CodeEditor from './components/CodeEditor.jsx';
import ConsoleOutput from './components/ConsoleOutput.jsx';
import Navbar from './components/Navbar.jsx';
import NotebookViewer from './components/NotebookViewer.jsx';
import ProblemDescription from './components/ProblemDescription.jsx';
import SocraticTutor from './components/SocraticTutor.jsx';
import StudyGuide from './components/StudyGuide.jsx';
import TelemetryModal from './components/TelemetryModal.jsx';
import { ARENA_MAP } from './constants/arenas.js';

const ACTIVE_ARENA_KEY = 'unified_arena_active_arena';
const ACTIVE_TRACK_KEY = 'unified_arena_active_track';
const lastProblemKey = (arena) => `unified_arena_last_problem_${arena}`;
const draftKey = (problemId) => `unified_arena_draft_${problemId}`;

function getSavedDraft(problemId, arena) {
  const unified = localStorage.getItem(draftKey(problemId));
  if (unified !== null) return unified;
  if (arena === 'sql') return localStorage.getItem(`sql_arena_draft_${problemId}`);
  if (arena === 'dsa') return localStorage.getItem(`dsa_arena_draft_${problemId}`);
  return null;
}

export default function App() {
  const [activeArena, setActiveArena] = useState(
    () => localStorage.getItem(ACTIVE_ARENA_KEY) || 'sql'
  );
  const [selectedTrack, setSelectedTrack] = useState(
    () => localStorage.getItem(ACTIVE_TRACK_KEY) || 'all'
  );
  const [tracks, setTracks] = useState([]);
  const [allTopics, setAllTopics] = useState([]);
  const [topics, setTopics] = useState([]);
  const [problems, setProblems] = useState([]);
  const [currentTopic, setCurrentTopic] = useState(null);
  const [currentProblem, setCurrentProblem] = useState(null);
  const [leftTab, setLeftTab] = useState('problem'); // 'problem' | 'guide' | 'notebooks'
  const [code, setCode] = useState('');
  const [executing, setExecuting] = useState(false);
  const [result, setResult] = useState(null);
  const [lastAction, setLastAction] = useState(null);
  const [telemetrySummary, setTelemetrySummary] = useState(null);
  const [showTelemetryModal, setShowTelemetryModal] = useState(false);

  const topicsRef = useRef(topics);
  topicsRef.current = topics;

  const refreshTelemetry = useCallback(async () => {
    try {
      const res = await fetch('/api/telemetry');
      if (res.ok) {
        setTelemetrySummary(await res.json());
      }
    } catch {
      // Ignore transient startup errors
    }
  }, []);

  const loadProblem = useCallback(async (problemId, availableTopics = topicsRef.current) => {
    if (!problemId) {
      setCurrentProblem(null);
      setCode('');
      setResult(null);
      return;
    }
    try {
      const res = await fetch(`/api/problems/${encodeURIComponent(problemId)}`);
      if (!res.ok) return;
      const detail = await res.json();
      setCurrentProblem(detail);
      const probArena = detail.arena || 'sql';
      localStorage.setItem(lastProblemKey(probArena), detail.id);

      const saved = getSavedDraft(detail.id, probArena);
      setCode(saved !== null ? saved : detail.starterCode || '');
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
    async (arena, track = 'all') => {
      try {
        const topicParams = new URLSearchParams();
        const problemParams = new URLSearchParams();
        if (arena) {
          topicParams.set('arena', arena);
          problemParams.set('arena', arena);
        }
        if (track && track !== 'all') {
          topicParams.set('track', track);
          problemParams.set('track', track);
        }

        const [topicsRes, problemsRes] = await Promise.all([
          fetch(`/api/topics?${topicParams.toString()}`),
          fetch(`/api/problems?${problemParams.toString()}`),
        ]);
        const nextTopics = topicsRes.ok ? await topicsRes.json() : [];
        const nextProblems = problemsRes.ok ? await problemsRes.json() : [];

        setTopics(nextTopics);
        setProblems(nextProblems);

        if (nextProblems.length > 0) {
          const savedLastId = localStorage.getItem(lastProblemKey(arena));
          const targetProblem =
            nextProblems.find((p) => p.id === savedLastId) || nextProblems[0];
          const matchTopic =
            nextTopics.find((t) => t.id === targetProblem.topicId) || nextTopics[0] || null;
          setCurrentTopic(matchTopic);
          await loadProblem(targetProblem.id, nextTopics);
        } else {
          setCurrentTopic(nextTopics[0] || null);
          setCurrentProblem(null);
          setCode('');
          setResult(null);
        }
        return nextProblems;
      } catch (err) {
        console.error('Failed to load catalog:', err);
        return [];
      }
    },
    [loadProblem]
  );

  // Initial startup
  useEffect(() => {
    fetch('/api/tracks')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setTracks(data);
      })
      .catch(() => {});

    fetch('/api/topics')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setAllTopics(data);
      })
      .catch(() => {});

    refreshTelemetry();
    loadArenaCatalog(activeArena, selectedTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectArena = async (nextArena) => {
    if (nextArena === activeArena) return;
    setActiveArena(nextArena);
    localStorage.setItem(ACTIVE_ARENA_KEY, nextArena);
    if (nextArena !== 'dsa' && leftTab === 'notebooks') {
      setLeftTab('problem');
    }

    const found = await loadArenaCatalog(nextArena, selectedTrack);
    if (found.length === 0 && selectedTrack !== 'all') {
      setSelectedTrack('all');
      localStorage.setItem(ACTIVE_TRACK_KEY, 'all');
      await loadArenaCatalog(nextArena, 'all');
    }
  };

  const handleSelectTrack = async (nextTrack) => {
    setSelectedTrack(nextTrack);
    localStorage.setItem(ACTIVE_TRACK_KEY, nextTrack);

    if (nextTrack === 'all') {
      await loadArenaCatalog(activeArena, 'all');
      return;
    }

    try {
      const qs = `track=${encodeURIComponent(nextTrack)}`;
      const [trackTopicsRes, trackProblemsRes] = await Promise.all([
        fetch(`/api/topics?${qs}`),
        fetch(`/api/problems?${qs}`),
      ]);
      const trackTopics = trackTopicsRes.ok ? await trackTopicsRes.json() : [];
      const trackProblems = trackProblemsRes.ok ? await trackProblemsRes.json() : [];

      if (trackProblems.length === 0) {
        setTopics([]);
        setProblems([]);
        setCurrentTopic(null);
        setCurrentProblem(null);
        setCode('');
        return;
      }

      const currentArenaProblems = trackProblems.filter((p) => p.arena === activeArena);
      const targetArena =
        currentArenaProblems.length > 0 ? activeArena : trackProblems[0].arena;

      if (targetArena !== activeArena) {
        setActiveArena(targetArena);
        localStorage.setItem(ACTIVE_ARENA_KEY, targetArena);
        if (targetArena !== 'dsa' && leftTab === 'notebooks') {
          setLeftTab('problem');
        }
      }

      const scopedTopics = trackTopics.filter((t) => !t.arena || t.arena === targetArena);
      const scopedProblems = trackProblems.filter((p) => p.arena === targetArena);

      setTopics(scopedTopics);
      setProblems(scopedProblems);

      const firstProb = scopedProblems[0];
      if (firstProb) {
        const matchTopic =
          scopedTopics.find((t) => t.id === firstProb.topicId) || scopedTopics[0] || null;
        setCurrentTopic(matchTopic);
        await loadProblem(firstProb.id, scopedTopics);
      }
    } catch (err) {
      console.error('Failed to filter by certification track:', err);
    }
  };

  const handleSelectTopic = (topic) => {
    setCurrentTopic(topic);
    const firstOfTopic = problems.find((p) => p.topicId === topic.id);
    if (firstOfTopic) {
      loadProblem(firstOfTopic.id);
    }
  };

  const handleSelectProblem = (problemSummary) => {
    loadProblem(problemSummary.id);
  };

  const handleCodeChange = (newCode) => {
    setCode(newCode);
    if (currentProblem) {
      localStorage.setItem(draftKey(currentProblem.id), newCode);
    }
  };

  const handleReset = () => {
    if (!currentProblem) return;
    localStorage.removeItem(draftKey(currentProblem.id));
    setCode(currentProblem.starterCode || '');
    setResult(null);
    setLastAction(null);
  };

  const handleLoadNotebookCode = (cellCode) => {
    setCode(cellCode);
    if (currentProblem) {
      localStorage.setItem(draftKey(currentProblem.id), cellCode);
    }
  };

  const executeEndpoint = useCallback(
    async (endpoint, actionLabel) => {
      if (!currentProblem || !code.trim() || executing) return;
      setExecuting(true);
      setLastAction(actionLabel);
      try {
        const payload = {
          problemId: currentProblem.id,
          code,
          ...(activeArena === 'sql' ? { query: code } : {}),
        };
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        setResult(data);
        if (actionLabel === 'Submit') {
          refreshTelemetry();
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
    [currentProblem, code, executing, activeArena, refreshTelemetry]
  );

  const handleRun = useCallback(() => executeEndpoint('/api/run', 'Run'), [executeEndpoint]);
  const handleSubmit = useCallback(() => executeEndpoint('/api/submit', 'Submit'), [executeEndpoint]);

  const arenaMeta = ARENA_MAP[activeArena] || ARENA_MAP.sql;
  const isSolved = Boolean(
    currentProblem && telemetrySummary?.solvedProblems?.includes(currentProblem.id)
  );

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-950 text-slate-100 overflow-hidden font-sans">
      <Navbar
        activeArena={activeArena}
        onSelectArena={handleSelectArena}
        tracks={tracks}
        selectedTrack={selectedTrack}
        onSelectTrack={handleSelectTrack}
        topics={topics}
        problems={problems}
        currentTopic={currentTopic}
        currentProblem={currentProblem}
        onSelectTopic={handleSelectTopic}
        onSelectProblem={handleSelectProblem}
        telemetrySummary={telemetrySummary}
        onOpenTelemetry={() => setShowTelemetryModal(true)}
        onRun={handleRun}
        onSubmit={handleSubmit}
        loading={executing}
      />

      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Pane: Problem / Study Guide / Blind 75 Notebooks + Socratic Tutor */}
        <section className="w-full lg:w-1/2 h-1/2 lg:h-full min-h-0 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-900/30">
          {/* Workspace Tabs */}
          <div className="h-10 px-4 bg-slate-900/80 border-b border-slate-800 flex items-center justify-between select-none shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLeftTab('problem')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  leftTab === 'problem'
                    ? 'bg-slate-800 text-slate-100 shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 text-indigo-400" />
                <span>Problem</span>
              </button>

              <button
                type="button"
                onClick={() => setLeftTab('guide')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  leftTab === 'guide'
                    ? 'bg-slate-800 text-slate-100 shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-teal-400" />
                <span>Study Guide</span>
              </button>

              {activeArena === 'dsa' && (
                <button
                  type="button"
                  onClick={() => setLeftTab('notebooks')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    leftTab === 'notebooks'
                      ? 'bg-emerald-950/80 text-emerald-200 border border-emerald-700/60 shadow'
                      : 'text-slate-400 hover:text-emerald-300'
                  }`}
                >
                  <BookMarked className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Blind 75 Notebooks</span>
                </button>
              )}
            </div>

            <span className="hidden sm:inline text-[11px] font-mono text-slate-500">
              {arenaMeta.fullTitle}
            </span>
          </div>

          {/* Tab Content */}
          <div className="flex-1 min-h-0 overflow-hidden select-text">
            {leftTab === 'problem' && (
              <ProblemDescription problem={currentProblem} isSolved={isSolved} />
            )}
            {leftTab === 'guide' && <StudyGuide topic={currentTopic} />}
            {leftTab === 'notebooks' && activeArena === 'dsa' && (
              <NotebookViewer onLoadCode={handleLoadNotebookCode} />
            )}
          </div>

          {/* Socratic Tutor Drawer */}
          <SocraticTutor problemId={currentProblem?.id} arena={activeArena} />
        </section>

        {/* Right Pane: Monaco Code Editor + Unified Console Output */}
        <section className="w-full lg:w-1/2 h-1/2 lg:h-full min-h-0 flex flex-col overflow-hidden">
          <div className="h-3/5 min-h-0 border-b border-slate-800">
            <CodeEditor
              code={code}
              language={arenaMeta.language}
              filename={arenaMeta.filename}
              arenaLabel={arenaMeta.label}
              onChange={handleCodeChange}
              onReset={handleReset}
              onRun={handleRun}
              onSubmit={handleSubmit}
            />
          </div>

          <div className="h-2/5 min-h-0 bg-slate-950 select-text">
            <ConsoleOutput
              result={result}
              loading={executing}
              arena={activeArena}
              lastAction={lastAction}
            />
          </div>
        </section>
      </main>

      <TelemetryModal
        isOpen={showTelemetryModal}
        onClose={() => setShowTelemetryModal(false)}
        telemetry={telemetrySummary}
        topics={allTopics.length > 0 ? allTopics : topics}
      />
    </div>
  );
}
