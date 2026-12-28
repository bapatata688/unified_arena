import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Grid3X3,
  HelpCircle,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Tag,
  XCircle,
} from 'lucide-react';
import { ARENA_MAP, TRACK_LABEL_MAP, getDifficultyBadgeClass } from '../constants/arenas.js';
import { apiFetch } from '../lib/api.js';
import PostExerciseQuizModal from './PostExerciseQuizModal.jsx';

export default function QuizPanel({
  arena,
  questions = [],
  currentQuestion,
  onSelectQuestion,
  selectedQuizId,
  initialQuizId,
  onSelectQuizId,
  quizAttempts = {},
  onQuizSubmitted,
  postExerciseQuiz = null,
  postExerciseAttempt = null,
  onPostExerciseSubmitted,
  onVisitorBlocked,
  writeProtected = false,
  ownerUnlocked = false,
}) {
  const [internalQuizId, setInternalQuizId] = useState(
    () => selectedQuizId || initialQuizId || ''
  );
  const [selectedOptionIds, setSelectedOptionIds] = useState([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [showGrid, setShowGrid] = useState(false);
  const gridRef = useRef(null);

  useEffect(() => {
    if (!showGrid) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setShowGrid(false);
    };
    const onDown = (e) => {
      if (gridRef.current && !gridRef.current.contains(e.target)) setShowGrid(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [showGrid]);

  const requestedId = selectedQuizId || initialQuizId;
  const activeQuestion =
    currentQuestion ||
    (internalQuizId ? questions.find((q) => q.id === internalQuizId) : null) ||
    questions[0] ||
    null;

  // Sync if a direct-launch selectedQuizId / initialQuizId is passed from parent/Roadmap
  useEffect(() => {
    if (!requestedId || questions.length === 0) return;
    const match = questions.find((q) => q.id === requestedId);
    if (match) {
      setInternalQuizId(match.id);
      if (currentQuestion?.id !== match.id) {
        onSelectQuestion?.(match);
      }
    }
  }, [requestedId, questions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activeQuestion) {
      setSelectedOptionIds([]);
      setNotes('');
      setFeedback(null);
      setSubmitError(null);
      return;
    }
    const existing = quizAttempts[activeQuestion.id];
    const priorSelection =
      existing?.selectedOptionIds ??
      (Array.isArray(activeQuestion.lastSelectedOptionIds)
        ? activeQuestion.lastSelectedOptionIds
        : []);
    setSelectedOptionIds(Array.isArray(priorSelection) ? priorSelection : []);
    setNotes(existing?.notes || '');
    setFeedback(null);
    setSubmitError(null);
  }, [activeQuestion?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const arenaMeta = ARENA_MAP[arena] || ARENA_MAP['system-design'];
  const currentIdx = activeQuestion
    ? questions.findIndex((q) => q.id === activeQuestion.id)
    : -1;
  const nextQuestion =
    currentIdx >= 0 && currentIdx + 1 < questions.length ? questions[currentIdx + 1] : null;

  const totalCount = questions.length;
  const attemptedCount = questions.filter(
    (q) => q.attempted || quizAttempts[q.id]
  ).length;
  const correctCount = questions.filter((q) => {
    const attempt = quizAttempts[q.id];
    if (attempt !== undefined) return Boolean(attempt.isCorrect);
    return Boolean(q.lastCorrect);
  }).length;
  const progressPct = totalCount > 0 ? Math.round((attemptedCount / totalCount) * 100) : 0;

  const isMulti = activeQuestion?.type === 'multi_select';

  const handleSelectQ = (q) => {
    if (!q) return;
    setInternalQuizId(q.id);
    onSelectQuestion?.(q);
    onSelectQuizId?.(q.id);
  };

  const handleToggleOption = (optionId) => {
    if (submitting) return;
    if (isMulti) {
      setSelectedOptionIds((prev) =>
        prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]
      );
    } else {
      setSelectedOptionIds([optionId]);
    }
  };

  const handleSubmit = async () => {
    if (!activeQuestion || selectedOptionIds.length === 0 || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiFetch('/api/quiz/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: activeQuestion.id,
          selectedOptionIds,
          quizKind: 'arena',
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || `Error HTTP ${res.status}`);
        return;
      }
      setFeedback(data);
      if (data.persisted === false) {
        onVisitorBlocked?.('arena_quiz');
      }
      onQuizSubmitted?.(activeQuestion.id, {
        isCorrect: Boolean(data.isCorrect),
        selectedOptionIds: [...selectedOptionIds],
        notes: notes.trim(),
        persisted: data.persisted,
        scoreSummary: data.scoreSummary,
        quizKind: 'arena',
        arena,
      });
    } catch (err) {
      setSubmitError(`Error de red al evaluar quiz: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSelection = () => {
    setSelectedOptionIds([]);
    setFeedback(null);
    setSubmitError(null);
  };

  if (!activeQuestion) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center text-slate-400 bg-[#060913]">
        <HelpCircle className="w-10 h-10 text-slate-600 mb-3 stroke-[1.5]" />
        <p className="text-sm text-slate-300">
          No hay preguntas disponibles para este filtro en {arenaMeta.label}.
        </p>
      </div>
    );
  }

  const correctSet = new Set(feedback?.correctOptionIds || []);
  const prevQuestion = currentIdx > 0 ? questions[currentIdx - 1] : null;

  return (
    <div className="h-full flex flex-col bg-[#060913] overflow-hidden">
      {/* Compact h-10 Single-Row Stepper + Grid Popover */}
      <div className="h-10 px-4 bg-slate-900/90 border-b border-slate-800/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            disabled={!prevQuestion}
            onClick={() => prevQuestion && handleSelectQ(prevQuestion)}
            title="Pregunta anterior"
            className="w-7 h-7 rounded-md flex items-center justify-center bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-35 transition cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <div className="relative" ref={gridRef}>
            <button
              type="button"
              onClick={() => setShowGrid((v) => !v)}
              aria-expanded={showGrid}
              className="h-7 px-2.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-mono font-semibold text-slate-200 tabular-nums inline-flex items-center gap-1.5 transition cursor-pointer"
              title="Abrir mapa de preguntas"
            >
              <Grid3X3 className="w-3.5 h-3.5 text-indigo-400" />
              <span>
                {currentIdx + 1} / {totalCount}
              </span>
            </button>

            {showGrid && (
              <div className="absolute left-0 top-9 w-72 sm:w-80 p-3.5 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl z-40 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono text-slate-300">
                  <span>{arenaMeta.label} Quiz</span>
                  <span>
                    {correctCount}✓ · {attemptedCount}/{totalCount}
                  </span>
                </div>
                <div className="grid grid-cols-8 gap-1.5">
                  {questions.map((q, idx) => {
                    const attempt = quizAttempts[q.id];
                    const isAttempted = Boolean(attempt || q.attempted);
                    const isCorrect = attempt ? attempt.isCorrect : q.lastCorrect;
                    const isActive = q.id === activeQuestion.id;

                    let dotClass =
                      'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600';
                    if (isAttempted && isCorrect) {
                      dotClass =
                        'bg-emerald-500/20 text-emerald-300 border-emerald-500/50';
                    } else if (isAttempted && isCorrect === false) {
                      dotClass =
                        'bg-rose-500/20 text-rose-300 border-rose-500/50';
                    }

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          handleSelectQ(q);
                          setShowGrid(false);
                        }}
                        title={`#${idx + 1} (${q.difficulty})`}
                        className={`h-7 rounded-md text-xs font-mono font-bold tabular-nums border transition cursor-pointer flex items-center justify-center ${dotClass} ${
                          isActive ? 'ring-2 ring-indigo-400' : ''
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!nextQuestion}
            onClick={() => nextQuestion && handleSelectQ(nextQuestion)}
            title="Siguiente pregunta"
            className="w-7 h-7 rounded-md flex items-center justify-center bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-35 transition cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <span className="hidden sm:inline text-xs font-mono tabular-nums text-emerald-400 ml-1.5">
            {correctCount}✓ · {progressPct}%
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:block w-20 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span
            className={`text-xs px-2 py-0.5 rounded border font-semibold ${getDifficultyBadgeClass(
              activeQuestion.difficulty
            )}`}
          >
            {activeQuestion.difficulty}
          </span>
        </div>
      </div>

      {/* Main Scrollable Quiz Card */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 select-text">
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Minimal Inline Type Hint */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-slate-400">
            <span>{isMulti ? 'Multi-Select' : 'Single-Choice'}</span>
            <span className="text-slate-700">·</span>
            <span>{activeQuestion.id}</span>
            {Array.isArray(activeQuestion.tags) && activeQuestion.tags.length > 0 && (
              <>
                <span className="text-slate-700">·</span>
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Tag className="w-3 h-3" />
                  {activeQuestion.tags.slice(0, 3).join(', ')}
                </span>
              </>
            )}
            {Array.isArray(activeQuestion.certTracks) && activeQuestion.certTracks.length > 0 && (
              <>
                <span className="text-slate-700">·</span>
                <span className="text-slate-400">
                  {activeQuestion.certTracks.map((t) => TRACK_LABEL_MAP[t] || t).join(', ')}
                </span>
              </>
            )}
          </div>

          {/* Elevated Scenario Card */}
          {activeQuestion.scenario && (
            <div className="rounded-xl border border-indigo-500/35 bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-indigo-950/35 p-4 sm:p-5 space-y-2.5 shadow-lg ring-1 ring-inset ring-white/[0.04]">
              <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-indigo-300 font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Escenario de Producción</span>
              </div>
              <div className="text-[14px] sm:text-[15px] text-slate-200 leading-[1.7] prose prose-invert prose-sm max-w-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {activeQuestion.scenario}
                </ReactMarkdown>
              </div>
            </div>
          )}

          {/* Question Prompt */}
          <div className="text-base sm:text-[17px] font-semibold text-slate-50 leading-snug">
            {activeQuestion.question}
          </div>

          {/* Options with sharp letter keycaps */}
          <div className="space-y-2.5">
            {(activeQuestion.options || []).map((opt) => {
              const isSelected = selectedOptionIds.includes(opt.id);
              const isCorrectOption = feedback && correctSet.has(opt.id);
              const isWrongSelected = feedback && isSelected && !correctSet.has(opt.id);

              let cardClass =
                'border-slate-800/90 bg-slate-900/70 hover:border-slate-700 hover:bg-slate-900';
              let keycapClass =
                'bg-slate-950 border-slate-700 text-indigo-300';

              if (feedback) {
                if (isCorrectOption) {
                  cardClass = 'border-emerald-500/70 bg-emerald-950/35';
                  keycapClass = 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200';
                } else if (isWrongSelected) {
                  cardClass = 'border-rose-500/70 bg-rose-950/35';
                  keycapClass = 'bg-rose-500/20 border-rose-400/60 text-rose-200';
                } else if (isSelected) {
                  cardClass = 'border-indigo-500/60 bg-indigo-950/30';
                  keycapClass = 'bg-indigo-500/20 border-indigo-400/60 text-indigo-200';
                }
              } else if (isSelected) {
                cardClass =
                  'border-indigo-400/80 bg-indigo-950/45 shadow-md shadow-indigo-950/50 ring-1 ring-inset ring-indigo-400/20';
                keycapClass = 'bg-indigo-500 border-indigo-300 text-white';
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleToggleOption(opt.id)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all duration-150 flex items-start gap-3 cursor-pointer ${cardClass}`}
                >
                  <div className="mt-0.5 shrink-0 flex items-center gap-2">
                    {isMulti ? (
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center text-xs font-bold transition ${
                          isSelected
                            ? 'bg-indigo-500 border-indigo-400 text-white'
                            : 'border-slate-600 bg-slate-950 text-transparent'
                        }`}
                      >
                        ✓
                      </div>
                    ) : isSelected ? (
                      <div className="w-4 h-4 rounded-full border-2 border-indigo-400 bg-indigo-500/30 flex items-center justify-center">
                        <div className="w-1.5 h-1.5 rounded-full bg-indigo-300" />
                      </div>
                    ) : (
                      <Circle className="w-4 h-4 text-slate-600" />
                    )}

                    <span
                      className={`w-6 h-6 rounded-md border font-mono text-xs font-bold flex items-center justify-center transition ${keycapClass}`}
                    >
                      {opt.id}
                    </span>
                  </div>

                  <div className="flex-1 text-[14px] sm:text-[15px] text-slate-200 leading-relaxed pt-0.5">
                    {opt.text}
                  </div>

                  {feedback && isCorrectOption && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-1" />
                  )}
                  {feedback && isWrongSelected && (
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-1" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Optional Session Note */}
          <div className="space-y-1.5">
            <label
              htmlFor={`quiz-note-${activeQuestion.id}`}
              className="block text-xs font-mono text-slate-400"
            >
              Nota de bitácora / trade-off (opcional)
            </label>
            <input
              id={`quiz-note-${activeQuestion.id}`}
              name="quizSessionNote"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. BigQuery partition limit es 10,000; daily + cluster evita explosión..."
              className="w-full bg-slate-900/90 border border-slate-800 rounded-lg px-3.5 py-2.5 text-[13px] text-slate-100 focus:outline-none focus:border-indigo-400 transition"
            />
          </div>

          {/* Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || selectedOptionIds.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-400/30 shadow-lg shadow-emerald-950/50 transition disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Evaluando...' : 'Enviar Respuesta'}</span>
              </button>

              <button
                type="button"
                onClick={handleResetSelection}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Limpiar</span>
              </button>
            </div>

            {nextQuestion && (
              <button
                type="button"
                onClick={() => handleSelectQ(nextQuestion)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-100 border border-indigo-400/45 transition cursor-pointer"
              >
                <span>Siguiente Pregunta</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {submitError && (
            <div className="rounded-xl bg-rose-950/40 border border-rose-700/60 p-3.5 text-xs text-rose-200 font-mono">
              {submitError}
            </div>
          )}

          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`rounded-xl border p-4 sm:p-5 space-y-3 shadow-md ${
                feedback.isCorrect
                  ? 'border-emerald-500/50 bg-emerald-950/30'
                  : 'border-rose-500/50 bg-rose-950/30'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {feedback.isCorrect ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <XCircle className="w-5 h-5 text-rose-400" />
                  )}
                  <span
                    className={`text-sm font-bold ${
                      feedback.isCorrect ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {feedback.isCorrect
                      ? 'Respuesta Correcta'
                      : `Incorrecto — Respuesta(s) correcta(s): ${(
                          feedback.correctOptionIds || []
                        ).join(', ')}`}
                  </span>
                </div>

                {feedback.scoreSummary && (
                  <span className="text-xs font-mono tabular-nums px-2.5 py-1 rounded-md bg-slate-950/85 border border-slate-800 text-slate-200">
                    Score {arenaMeta.label}: {feedback.scoreSummary.correct ?? correctCount}/
                    {feedback.scoreSummary.total ?? totalCount}
                    {feedback.scoreSummary.accuracyPct != null
                      ? ` (${feedback.scoreSummary.accuracyPct}%)`
                      : ''}
                  </span>
                )}
              </div>

              {feedback.explanation && (
                <div className="text-[14px] text-slate-200 leading-relaxed border-t border-slate-800/80 pt-3 prose prose-invert prose-sm max-w-none">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {feedback.explanation}
                  </ReactMarkdown>
                </div>
              )}

              {feedback.persisted === false && (
                <div className="flex items-center gap-2 text-xs font-mono text-amber-300 bg-amber-950/40 border border-amber-800/60 px-3 py-2 rounded-lg">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {writeProtected && !ownerUnlocked
                      ? 'Visitor Practice Mode: evaluado sin persistir en Neon DB (desbloquea Owner Key para guardar).'
                      : 'Evaluado en modo local/stateless.'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Step 3 Post-Exercise Consolidation Mini-Quiz (renders strictly BELOW explanation banner) */}
          {feedback && postExerciseQuiz && (
            <PostExerciseQuizModal
              quiz={postExerciseQuiz}
              arena={arena}
              topicId={activeQuestion.topicId || ''}
              parentId={activeQuestion.id}
              mode="inline"
              attemptInfo={postExerciseAttempt}
              onSubmitted={onPostExerciseSubmitted}
              writeProtected={writeProtected}
              ownerUnlocked={ownerUnlocked}
              onVisitorBlocked={onVisitorBlocked}
            />
          )}
        </div>
      </div>
    </div>
  );
}
