import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  HelpCircle,
  PlayCircle,
  Send,
  ShieldAlert,
  Sparkles,
  Video,
  XCircle,
} from 'lucide-react';
import { extractYouTubeVideoId, submitQuizAnswer } from '../lib/api.js';

export default function ModuleVideoPanel({
  arena,
  topic,
  videos = [],
  moduleFlow,
  loadingFlow = false,
  savingVideo = false,
  onToggleVideoCompleted,
  onVideoQuizSubmitted,
  videoQuizAttempts = {},
  writeProtected = false,
  ownerUnlocked = false,
  onVisitorBlocked,
}) {
  const safeVideos = useMemo(() => (Array.isArray(videos) ? videos : []), [videos]);
  const [selectedVideoIdx, setSelectedVideoIdx] = useState(0);
  const [selectedByQ, setSelectedByQ] = useState({});
  const [feedbackByQ, setFeedbackByQ] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const [errorByQ, setErrorByQ] = useState({});

  useEffect(() => {
    setSelectedVideoIdx(0);
    setSelectedByQ({});
    setFeedbackByQ({});
    setErrorByQ({});
    setSubmittingId(null);
  }, [arena, topic?.id]);

  const videoMiniQuizzes = useMemo(
    () => (Array.isArray(moduleFlow?.videoMiniQuizzes) ? moduleFlow.videoMiniQuizzes : []),
    [moduleFlow]
  );

  // Hydrate previously selected options from moduleFlow / live attempts
  useEffect(() => {
    if (videoMiniQuizzes.length === 0) return;
    setSelectedByQ((prev) => {
      const next = { ...prev };
      for (const q of videoMiniQuizzes) {
        if (!next[q.id]) {
          const live = videoQuizAttempts[q.id];
          const prior = live?.selectedOptionIds ?? q.lastSelectedOptionIds ?? [];
          if (Array.isArray(prior) && prior.length > 0) {
            next[q.id] = prior;
          }
        }
      }
      return next;
    });
  }, [videoMiniQuizzes, videoQuizAttempts]);

  const activeVideo = safeVideos[selectedVideoIdx] || safeVideos[0] || null;
  const activeVideoId = activeVideo ? extractYouTubeVideoId(activeVideo.url) : null;
  const videoCompleted = Boolean(moduleFlow?.videoCompleted);

  const passedQuizCount = videoMiniQuizzes.filter((q) => {
    const live = videoQuizAttempts[q.id];
    if (live !== undefined) return Boolean(live.isCorrect);
    const fb = feedbackByQ[q.id];
    if (fb !== undefined) return Boolean(fb.isCorrect);
    return Boolean(q.lastCorrect);
  }).length;

  const handleToggleOption = (q, optId) => {
    if (submittingId === q.id) return;
    const isMulti = q.type === 'multi_select';
    setSelectedByQ((prev) => {
      const cur = prev[q.id] || [];
      if (isMulti) {
        return {
          ...prev,
          [q.id]: cur.includes(optId) ? cur.filter((x) => x !== optId) : [...cur, optId],
        };
      }
      return { ...prev, [q.id]: [optId] };
    });
  };

  const handleSubmitMiniQuiz = async (q) => {
    const chosen = selectedByQ[q.id] || [];
    if (chosen.length === 0 || submittingId) return;
    setSubmittingId(q.id);
    setErrorByQ((prev) => ({ ...prev, [q.id]: null }));
    try {
      const data = await submitQuizAnswer({
        questionId: q.id,
        selectedOptionIds: chosen,
        quizKind: 'video',
      });
      if (!data.ok) {
        setErrorByQ((prev) => ({
          ...prev,
          [q.id]: data.error || `Error HTTP ${data.status}`,
        }));
        return;
      }
      setFeedbackByQ((prev) => ({ ...prev, [q.id]: data }));
      if (data.persisted === false) {
        onVisitorBlocked?.('video_quiz');
      }
      onVideoQuizSubmitted?.(q.id, {
        isCorrect: Boolean(data.isCorrect),
        selectedOptionIds: chosen,
        persisted: data.persisted,
        quizKind: 'video',
        topicId: topic?.id || '',
        arena,
      });
    } catch (err) {
      setErrorByQ((prev) => ({
        ...prev,
        [q.id]: `Error de red al evaluar mini-quiz: ${err.message}`,
      }));
    } finally {
      setSubmittingId(null);
    }
  };

  if (!topic) return null;

  return (
    <section
      aria-label="Paso 2: Video y Mini-Quiz"
      className="mt-8 pt-6 border-t border-slate-800/90 space-y-5"
    >
      {/* Step 2 Header + Video Completed Toggle */}
      <div className="rounded-xl border border-rose-500/25 bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-rose-950/20 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/35">
              <Video className="w-3.5 h-3.5" />
              <span>Paso 2 · Video &amp; Mini-Quiz</span>
            </span>
            {videoMiniQuizzes.length > 0 && (
              <span className="text-xs font-mono tabular-nums text-slate-300">
                Mini-Quiz: {passedQuizCount}/{videoMiniQuizzes.length} ✓
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={savingVideo}
            onClick={() => onToggleVideoCompleted?.(!videoCompleted)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
              videoCompleted
                ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200 hover:bg-emerald-600/35'
                : 'bg-slate-950 border-slate-700 text-slate-200 hover:border-rose-400/60 hover:text-rose-200'
            }`}
          >
            {videoCompleted ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Video visto ✓</span>
              </>
            ) : (
              <>
                <Circle className="w-3.5 h-3.5 text-slate-400" />
                <span>{savingVideo ? 'Guardando...' : 'Marcar video como visto'}</span>
              </>
            )}
          </button>
        </div>

        {/* Multi-video Selector Pills */}
        {safeVideos.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {safeVideos.map((vid, idx) => {
              const isSelected = idx === selectedVideoIdx;
              return (
                <button
                  key={vid.url || idx}
                  type="button"
                  onClick={() => setSelectedVideoIdx(idx)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer max-w-full ${
                    isSelected
                      ? 'bg-rose-500/20 border-rose-400/60 text-rose-100'
                      : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:text-slate-100 hover:border-slate-700'
                  }`}
                >
                  <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[260px]">
                    Video {idx + 1}: {vid.title}
                  </span>
                  <span className="text-xs font-mono uppercase opacity-80 shrink-0">
                    {(vid.lang || 'EN').toUpperCase()}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Embedded YouTube Player */}
        {activeVideo ? (
          <div className="space-y-2.5">
            {activeVideoId ? (
              <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-800 bg-black shadow-lg">
                <iframe
                  key={activeVideoId}
                  src={`https://www.youtube-nocookie.com/embed/${activeVideoId}?rel=0`}
                  title={activeVideo.title || `Video ${topic.title}`}
                  width="100%"
                  height="100%"
                  style={{ width: '100%', height: '100%' }}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  loading="lazy"
                  className="absolute inset-0 w-full h-full border-0"
                />
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-400">
                No se pudo extraer un ID embebible para este video. Ábrelo externamente abajo.
              </div>
            )}

            <div className="flex flex-wrap items-start justify-between gap-3 text-[13px]">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-semibold text-slate-100 leading-snug">
                  {activeVideo.title}
                </div>
                <div className="text-xs font-mono text-slate-400">
                  {activeVideo.channel} · {(activeVideo.lang || 'EN').toUpperCase()}
                </div>
                {activeVideo.summary && (
                  <p className="text-[13px] text-slate-300 leading-relaxed pt-0.5">
                    {activeVideo.summary}
                  </p>
                )}
              </div>

              <a
                href={activeVideo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-mono text-slate-300 hover:text-rose-200 transition shrink-0"
              >
                <span>Abrir en YouTube</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 text-[13px] text-slate-400">
            Sin video asignado aún para este módulo.
          </div>
        )}
      </div>

      {/* Video Mini-Quiz Section */}
      <div className="rounded-xl border border-indigo-500/25 bg-slate-900/70 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2 text-[13px] font-bold text-indigo-200">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            <span>Mini-Quiz del Video ({videoMiniQuizzes.length} preguntas)</span>
          </div>
          {loadingFlow ? (
            <span className="text-xs font-mono text-slate-400">Cargando flujo...</span>
          ) : (
            <span className="text-xs font-mono tabular-nums text-emerald-300">
              {passedQuizCount}/{videoMiniQuizzes.length} aprobadas
            </span>
          )}
        </div>

        {videoMiniQuizzes.length === 0 ? (
          <div className="flex items-center gap-2 text-[13px] text-slate-400 py-2">
            <HelpCircle className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              {loadingFlow
                ? 'Cargando mini-quiz de comprensión del módulo...'
                : 'Aún no hay preguntas de mini-quiz registradas para este módulo.'}
            </span>
          </div>
        ) : (
          <div className="space-y-4">
            {videoMiniQuizzes.map((q, qIdx) => {
              const selected = selectedByQ[q.id] || [];
              const liveAttempt = videoQuizAttempts[q.id];
              const fb = feedbackByQ[q.id];
              const isSubmitting = submittingId === q.id;
              const err = errorByQ[q.id];
              const correctSet = new Set(fb?.correctOptionIds || []);
              const isAlreadyPassed = Boolean(
                fb ? fb.isCorrect : liveAttempt ? liveAttempt.isCorrect : q.lastCorrect
              );
              const isMulti = q.type === 'multi_select';

              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                        <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-indigo-300 font-bold">
                          V{qIdx + 1}
                        </span>
                        <span>{isMulti ? 'Multi-Select' : q.type === 'true_false' ? 'Verdadero / Falso' : 'Opción Única'}</span>
                        {isAlreadyPassed && (
                          <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Dominada
                          </span>
                        )}
                      </div>
                      <p className="text-[14px] font-semibold text-slate-100 leading-snug">
                        {q.question}
                      </p>
                    </div>
                  </div>

                  <div
                    role={isMulti ? 'group' : 'radiogroup'}
                    aria-label={q.question}
                    className="space-y-2"
                  >
                    {(q.options || []).map((opt) => {
                      const isSel = selected.includes(opt.id);
                      const isRight = fb && correctSet.has(opt.id);
                      const isWrong = fb && isSel && !correctSet.has(opt.id);
                      const inputId = `vq-${q.id}-${opt.id}`;

                      let cls =
                        'border-slate-800 bg-slate-900/75 hover:border-slate-700 text-slate-200';
                      if (fb) {
                        if (isRight) cls = 'border-emerald-500/70 bg-emerald-950/35 text-emerald-100';
                        else if (isWrong) cls = 'border-rose-500/70 bg-rose-950/35 text-rose-100';
                      } else if (isSel) {
                        cls = 'border-indigo-400/75 bg-indigo-950/45 text-indigo-100';
                      }

                      return (
                        <label
                          key={opt.id}
                          htmlFor={inputId}
                          className={`flex items-start gap-2.5 p-3 rounded-lg border text-[13px] transition cursor-pointer ${cls}`}
                        >
                          <input
                            id={inputId}
                            name={`vq-${q.id}`}
                            type={isMulti ? 'checkbox' : 'radio'}
                            checked={isSel}
                            onChange={() => handleToggleOption(q, opt.id)}
                            className="mt-1 accent-indigo-500 cursor-pointer shrink-0"
                          />
                          <span className="font-mono font-bold text-indigo-300 shrink-0">
                            {opt.id}.
                          </span>
                          <span className="flex-1 leading-relaxed">{opt.text}</span>
                          {fb && isRight && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          )}
                          {fb && isWrong && (
                            <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          )}
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={isSubmitting || selected.length === 0}
                      onClick={() => handleSubmitMiniQuiz(q)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-45 transition cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isSubmitting ? 'Verificando...' : 'Comprobar'}</span>
                    </button>
                  </div>

                  {err && (
                    <div className="rounded-lg bg-rose-950/40 border border-rose-700/60 p-3 text-xs font-mono text-rose-200">
                      {err}
                    </div>
                  )}

                  {fb && (
                    <div
                      className={`rounded-lg border p-3.5 space-y-2 text-[13px] ${
                        fb.isCorrect
                          ? 'border-emerald-500/45 bg-emerald-950/25'
                          : 'border-rose-500/45 bg-rose-950/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span className={fb.isCorrect ? 'text-emerald-300' : 'text-rose-300'}>
                          {fb.isCorrect
                            ? 'Correcto — buen ojo, bro'
                            : `Incorrecto — Correcta: ${(fb.correctOptionIds || []).join(', ')}`}
                        </span>
                        {fb.scoreSummary && (
                          <span className="font-mono text-xs text-slate-300 tabular-nums">
                            {fb.scoreSummary.correct}/{fb.scoreSummary.total}
                          </span>
                        )}
                      </div>
                      {fb.explanation && (
                        <div className="text-[13px] text-slate-200 leading-relaxed prose prose-invert prose-sm max-w-none">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {fb.explanation}
                          </ReactMarkdown>
                        </div>
                      )}
                      {fb.persisted === false && (
                        <div className="flex items-center gap-1.5 text-xs font-mono text-amber-300">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {writeProtected && !ownerUnlocked
                              ? 'Visitor Mode: resultado evaluado sin guardar en Neon DB (desbloquea Owner Key para persistir).'
                              : 'Evaluado sin persistencia remota.'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
