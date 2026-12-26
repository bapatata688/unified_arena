import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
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

export default function QuizPanel({
  arena,
  questions = [],
  currentQuestion,
  onSelectQuestion,
  quizAttempts = {},
  onQuizSubmitted,
  writeProtected = false,
  ownerUnlocked = false,
}) {
  const [selectedOptionIds, setSelectedOptionIds] = useState([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  useEffect(() => {
    if (!currentQuestion) {
      setSelectedOptionIds([]);
      setNotes('');
      setFeedback(null);
      setSubmitError(null);
      return;
    }
    const existing = quizAttempts[currentQuestion.id];
    const priorSelection =
      existing?.selectedOptionIds ??
      (Array.isArray(currentQuestion.lastSelectedOptionIds)
        ? currentQuestion.lastSelectedOptionIds
        : []);
    setSelectedOptionIds(Array.isArray(priorSelection) ? priorSelection : []);
    setNotes(existing?.notes || '');
    setFeedback(null);
    setSubmitError(null);
  }, [currentQuestion?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const arenaMeta = ARENA_MAP[arena] || ARENA_MAP['system-design'];
  const currentIdx = currentQuestion
    ? questions.findIndex((q) => q.id === currentQuestion.id)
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

  const isMulti = currentQuestion?.type === 'multi_select';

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
    if (!currentQuestion || selectedOptionIds.length === 0 || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiFetch('/api/quiz/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: currentQuestion.id,
          selectedOptionIds,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || `Error HTTP ${res.status}`);
        return;
      }
      setFeedback(data);
      onQuizSubmitted?.(currentQuestion.id, {
        isCorrect: Boolean(data.isCorrect),
        selectedOptionIds: [...selectedOptionIds],
        notes: notes.trim(),
        persisted: data.persisted,
        scoreSummary: data.scoreSummary,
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

  if (!currentQuestion) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center text-slate-500 bg-slate-950">
        <HelpCircle className="w-10 h-10 text-slate-700 mb-3 stroke-1" />
        <p className="text-sm text-slate-400">
          No hay preguntas disponibles para este filtro en {arenaMeta.label}.
        </p>
      </div>
    );
  }

  const correctSet = new Set(feedback?.correctOptionIds || []);

  return (
    <div className="h-full flex flex-col bg-slate-950 overflow-hidden">
      {/* Top Question Progress Strip */}
      <div className="px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`text-[11px] px-2 py-0.5 rounded border font-mono font-semibold ${arenaMeta.badgeClass}`}
          >
            {arenaMeta.label} Quiz
          </span>
          <span className="text-xs font-mono text-slate-300">
            Pregunta {currentIdx + 1} / {totalCount}
          </span>
          <span className="text-[11px] font-mono text-emerald-400 bg-emerald-950/50 border border-emerald-800/60 px-2 py-0.5 rounded">
            {correctCount}/{totalCount} correctas
          </span>
          <span className="hidden sm:inline text-[11px] font-mono text-slate-400">
            ({attemptedCount} intentadas)
          </span>
        </div>

        {/* Compact per-question status dots */}
        <div className="flex items-center gap-1 flex-wrap max-w-full">
          {questions.map((q, idx) => {
            const attempt = quizAttempts[q.id];
            const isAttempted = Boolean(attempt || q.attempted);
            const isCorrect = attempt ? attempt.isCorrect : q.lastCorrect;
            const isActive = q.id === currentQuestion.id;

            let dotClass = 'bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-500';
            if (isAttempted && isCorrect) {
              dotClass =
                'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/30';
            } else if (isAttempted && isCorrect === false) {
              dotClass = 'bg-rose-500/20 text-rose-300 border-rose-500/50 hover:bg-rose-500/30';
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => onSelectQuestion?.(q)}
                title={`#${idx + 1} (${q.difficulty})${isAttempted ? (isCorrect ? ' — Correcta' : ' — Incorrecta') : ''}`}
                className={`w-6 h-6 rounded text-[10px] font-mono font-bold border transition cursor-pointer flex items-center justify-center ${dotClass} ${
                  isActive ? 'ring-2 ring-indigo-400 ring-offset-1 ring-offset-slate-900' : ''
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Scrollable Quiz Card */}
      <div className="flex-1 overflow-y-auto px-6 py-6 select-text">
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Question Metadata Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs px-2 py-0.5 rounded border font-semibold ${getDifficultyBadgeClass(
                currentQuestion.difficulty
              )}`}
            >
              {currentQuestion.difficulty}
            </span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800">
              {isMulti ? 'Multi-Select (varias respuestas)' : 'Single-Choice (1 respuesta)'}
            </span>
            <span className="text-[11px] font-mono text-slate-500">ID: {currentQuestion.id}</span>

            {Array.isArray(currentQuestion.certTracks) &&
              currentQuestion.certTracks.map((trackId) => (
                <span
                  key={trackId}
                  className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950/60 text-indigo-300 border border-indigo-800/60"
                >
                  {TRACK_LABEL_MAP[trackId] || trackId}
                </span>
              ))}

            {Array.isArray(currentQuestion.tags) &&
              currentQuestion.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800"
                >
                  <Tag className="w-2.5 h-2.5" />
                  {tag}
                </span>
              ))}
          </div>

          {/* Scenario Card */}
          {currentQuestion.scenario && (
            <div className="rounded-xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-900/90 to-indigo-950/30 p-4 space-y-2 shadow-lg">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-indigo-300 font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Escenario de Producción</span>
              </div>
              <div className="text-sm text-slate-200 leading-relaxed prose prose-invert prose-sm max-w-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {currentQuestion.scenario}
                </ReactMarkdown>
              </div>
            </div>
          )}

          {/* Question Prompt */}
          <div className="text-base font-semibold text-slate-100 leading-snug">
            {currentQuestion.question}
          </div>

          {/* Options */}
          <div className="space-y-2.5">
            {(currentQuestion.options || []).map((opt) => {
              const isSelected = selectedOptionIds.includes(opt.id);
              const isCorrectOption = feedback && correctSet.has(opt.id);
              const isWrongSelected = feedback && isSelected && !correctSet.has(opt.id);

              let cardClass =
                'border-slate-800 bg-slate-900/70 hover:border-slate-700 hover:bg-slate-900';
              if (feedback) {
                if (isCorrectOption) {
                  cardClass = 'border-emerald-500/70 bg-emerald-950/40';
                } else if (isWrongSelected) {
                  cardClass = 'border-rose-500/70 bg-rose-950/40';
                } else if (isSelected) {
                  cardClass = 'border-indigo-500/60 bg-indigo-950/30';
                }
              } else if (isSelected) {
                cardClass = 'border-indigo-500 bg-indigo-950/40 shadow-sm shadow-indigo-950/50';
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleToggleOption(opt.id)}
                  className={`w-full text-left p-3.5 rounded-xl border transition flex items-start gap-3 cursor-pointer ${cardClass}`}
                >
                  <div className="mt-0.5 shrink-0">
                    {isMulti ? (
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] font-bold ${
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
                  </div>

                  <div className="flex-1 text-sm text-slate-200 leading-relaxed">
                    <span className="font-mono font-bold text-indigo-300 mr-2">{opt.id}.</span>
                    <span>{opt.text}</span>
                  </div>

                  {feedback && isCorrectOption && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  {feedback && isWrongSelected && (
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Optional Session Note */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-mono text-slate-400">
              Nota de bitácora / trade-off (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. BigQuery partition limit es 10,000; daily + cluster evita explosión..."
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || selectedOptionIds.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/50 transition disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Evaluando...' : 'Enviar Respuesta'}</span>
              </button>

              <button
                type="button"
                onClick={handleResetSelection}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Limpiar</span>
              </button>
            </div>

            {nextQuestion && (
              <button
                type="button"
                onClick={() => onSelectQuestion?.(nextQuestion)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-200 border border-indigo-500/40 transition cursor-pointer"
              >
                <span>Siguiente Pregunta</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {submitError && (
            <div className="rounded-lg bg-rose-950/40 border border-rose-700/60 p-3 text-xs text-rose-200 font-mono">
              {submitError}
            </div>
          )}

          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`rounded-xl border p-4 space-y-3 ${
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
                  <span className="text-xs font-mono px-2.5 py-1 rounded bg-slate-950/80 border border-slate-800 text-slate-200">
                    Score {arenaMeta.label}: {feedback.scoreSummary.correct ?? correctCount}/
                    {feedback.scoreSummary.total ?? totalCount}
                    {feedback.scoreSummary.accuracyPct != null
                      ? ` (${feedback.scoreSummary.accuracyPct}%)`
                      : ''}
                  </span>
                )}
              </div>

              {feedback.explanation && (
                <div className="text-xs text-slate-200 leading-relaxed border-t border-slate-800/80 pt-3 prose prose-invert prose-xs max-w-none">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {feedback.explanation}
                  </ReactMarkdown>
                </div>
              )}

              {feedback.persisted === false && (
                <div className="flex items-center gap-2 text-[11px] font-mono text-amber-300 bg-amber-950/40 border border-amber-800/60 px-2.5 py-1.5 rounded">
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
        </div>
      </div>
    </div>
  );
}
