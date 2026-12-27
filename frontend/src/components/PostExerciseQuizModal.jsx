import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Send,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { submitQuizAnswer } from '../lib/api.js';

export default function PostExerciseQuizModal({
  quiz,
  arena,
  topicId = '',
  parentId = '',
  mode = 'inline', // 'inline' (QuizPanel below explanation) | 'console' (Coding ACCEPTED card)
  attemptInfo = null,
  onSubmitted,
  writeProtected = false,
  ownerUnlocked = false,
  onVisitorBlocked,
}) {
  const [expanded, setExpanded] = useState(true);
  const [selectedOptionIds, setSelectedOptionIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!quiz) {
      setSelectedOptionIds([]);
      setFeedback(null);
      setError(null);
      return;
    }
    const prior =
      attemptInfo?.selectedOptionIds ??
      (Array.isArray(quiz.lastSelectedOptionIds) ? quiz.lastSelectedOptionIds : []);
    setSelectedOptionIds(Array.isArray(prior) ? prior : []);
    setFeedback(null);
    setError(null);
    setExpanded(true);
  }, [quiz?.id, parentId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!quiz) return null;

  const isMulti = quiz.type === 'multi_select';
  const alreadyPassed = Boolean(
    feedback ? feedback.isCorrect : attemptInfo ? attemptInfo.isCorrect : quiz.lastCorrect
  );
  const correctSet = new Set(feedback?.correctOptionIds || []);

  const toggleOption = (optId) => {
    if (submitting) return;
    if (isMulti) {
      setSelectedOptionIds((prev) =>
        prev.includes(optId) ? prev.filter((x) => x !== optId) : [...prev, optId]
      );
    } else {
      setSelectedOptionIds([optId]);
    }
  };

  const handleSubmit = async () => {
    if (selectedOptionIds.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await submitQuizAnswer({
        questionId: quiz.id,
        selectedOptionIds,
        quizKind: 'post_exercise',
      });
      if (!data.ok) {
        setError(data.error || `Error HTTP ${data.status}`);
        return;
      }
      setFeedback(data);
      if (data.persisted === false) {
        onVisitorBlocked?.('post_exercise_quiz');
      }
      onSubmitted?.(quiz.id, {
        isCorrect: Boolean(data.isCorrect),
        selectedOptionIds: [...selectedOptionIds],
        persisted: data.persisted,
        quizKind: 'post_exercise',
        parentId: parentId || quiz.parentId || '',
        topicId,
        arena,
      });
    } catch (err) {
      setError(`Error de red al evaluar consolidación: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`rounded-xl border border-teal-500/40 bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-teal-950/25 overflow-hidden shadow-md ${
        mode === 'console' ? 'mx-4 mb-4 mt-2' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left bg-slate-900/80 hover:bg-slate-900 transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-teal-300 shrink-0" />
          <span className="text-xs font-bold text-teal-200 truncate">
            Consolidación del Concepto (Post-Ejercicio)
          </span>
          {alreadyPassed && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              Consolidado
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <p className="text-[13px] font-semibold text-slate-100 leading-snug">
            {quiz.question}
          </p>

          <div
            role={isMulti ? 'group' : 'radiogroup'}
            aria-label={quiz.question}
            className="space-y-1.5"
          >
            {(quiz.options || []).map((opt) => {
              const isSel = selectedOptionIds.includes(opt.id);
              const isRight = feedback && correctSet.has(opt.id);
              const isWrong = feedback && isSel && !correctSet.has(opt.id);
              const inputId = `peq-${quiz.id}-${opt.id}`;

              let cls =
                'border-slate-800 bg-slate-950/80 hover:border-slate-700 text-slate-200';
              if (feedback) {
                if (isRight) cls = 'border-emerald-500/70 bg-emerald-950/35 text-emerald-100';
                else if (isWrong) cls = 'border-rose-500/70 bg-rose-950/35 text-rose-100';
              } else if (isSel) {
                cls = 'border-teal-400/75 bg-teal-950/40 text-teal-100';
              }

              return (
                <label
                  key={opt.id}
                  htmlFor={inputId}
                  className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs transition cursor-pointer ${cls}`}
                >
                  <input
                    id={inputId}
                    name={`peq-${quiz.id}`}
                    type={isMulti ? 'checkbox' : 'radio'}
                    checked={isSel}
                    onChange={() => toggleOption(opt.id)}
                    className="mt-0.5 accent-teal-500 cursor-pointer shrink-0"
                  />
                  <span className="font-mono font-bold text-teal-300 shrink-0">{opt.id}.</span>
                  <span className="flex-1 leading-relaxed">{opt.text}</span>
                  {feedback && isRight && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  {feedback && isWrong && (
                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                </label>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || selectedOptionIds.length === 0}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-45 transition cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span>{submitting ? 'Evaluando...' : 'Confirmar Invariante'}</span>
            </button>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-950/40 border border-rose-700/60 p-2.5 text-[11px] font-mono text-rose-200">
              {error}
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-lg border p-3 space-y-2 text-xs ${
                feedback.isCorrect
                  ? 'border-emerald-500/45 bg-emerald-950/25'
                  : 'border-rose-500/45 bg-rose-950/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span className={feedback.isCorrect ? 'text-emerald-300' : 'text-rose-300'}>
                  {feedback.isCorrect
                    ? 'Invariante consolidado ✓'
                    : `Incorrecto — Correcta: ${(feedback.correctOptionIds || []).join(', ')}`}
                </span>
              </div>
              {feedback.explanation && (
                <div className="text-[12px] text-slate-200 leading-relaxed prose prose-invert prose-xs max-w-none">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {feedback.explanation}
                  </ReactMarkdown>
                </div>
              )}
              {feedback.persisted === false && (
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-amber-300">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {writeProtected && !ownerUnlocked
                      ? 'Visitor Mode: resultado evaluado sin persistir en Neon DB.'
                      : 'Evaluado sin persistencia remota.'}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
