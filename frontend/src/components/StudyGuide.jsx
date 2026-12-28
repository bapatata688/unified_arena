import { useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookOpen, CheckCircle2, Circle, Cpu } from 'lucide-react';
import { TRACK_LABEL_MAP } from '../constants/arenas.js';
import ModuleVideoPanel from './ModuleVideoPanel.jsx';

export default function StudyGuide({
  arena,
  topic,
  moduleFlow = null,
  loadingFlow = false,
  savingReading = false,
  savingVideo = false,
  onToggleReadingCompleted,
  onToggleVideoCompleted,
  onVideoQuizSubmitted,
  videoQuizAttempts = {},
  writeProtected = false,
  ownerUnlocked = false,
  onVisitorBlocked,
  scrollTarget = null,
}) {
  const scrollContainerRef = useRef(null);
  const videoSectionRef = useRef(null);

  useEffect(() => {
    if (!scrollTarget) return undefined;
    const rafId = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      if (scrollTarget.section === 'theory') {
        container.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (scrollTarget.section === 'video' && videoSectionRef.current) {
        const containerRect = container.getBoundingClientRect();
        const targetRect = videoSectionRef.current.getBoundingClientRect();
        const nextTop = container.scrollTop + (targetRect.top - containerRect.top) - 12;
        container.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [scrollTarget]);

  if (!topic) {
    return (
      <div className="p-8 text-center text-slate-400 text-sm">
        Selecciona un módulo de estudio para ver la guía del Staff Engineer.
      </div>
    );
  }

  const guideText = topic.guideMarkdown || topic.guide || '';
  const subtitle = topic.subtitle || topic.summary || '';
  const badgeText =
    topic.badge ||
    (topic.order != null
      ? `Módulo ${String(topic.order).padStart(2, '0')} — Guía Staff Engineer`
      : 'Guía Staff Engineer');
  const readingCompleted = Boolean(moduleFlow?.readingCompleted);
  const videos = Array.isArray(topic.youtubeVideos) ? topic.youtubeVideos : [];

  return (
    <div ref={scrollContainerRef} className="h-full overflow-y-auto px-5 sm:px-7 py-6 text-slate-200 leading-relaxed">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Module Header Card + Step 1 Toggle */}
        <div className="surface-card rounded-xl p-5 sm:p-6 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-950/90 text-indigo-300 border border-indigo-700/70">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Paso 1 · {badgeText}</span>
              </span>
              {Array.isArray(topic.certTracks) &&
                topic.certTracks.map((trackId) => (
                  <span
                    key={trackId}
                    className="text-xs font-mono px-2.5 py-0.5 rounded-md bg-slate-950/80 text-slate-300 border border-slate-800"
                  >
                    {TRACK_LABEL_MAP[trackId] || trackId}
                  </span>
                ))}
            </div>

            {onToggleReadingCompleted && (
              <button
                type="button"
                disabled={savingReading}
                onClick={() => onToggleReadingCompleted(!readingCompleted)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                  readingCompleted
                    ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200 hover:bg-emerald-600/35'
                    : 'bg-slate-950 border-slate-700 text-slate-200 hover:border-indigo-400/60 hover:text-indigo-200'
                }`}
              >
                {readingCompleted ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Lectura completada ✓</span>
                  </>
                ) : (
                  <>
                    <Circle className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      {savingReading ? 'Guardando...' : 'Marcar lectura como completada'}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-50 tracking-tight">
            {topic.title}
          </h1>
          {subtitle && (
            <p className="text-[13px] sm:text-[15px] text-slate-300 leading-relaxed">{subtitle}</p>
          )}
        </div>

        {/* Markdown Editorial Content */}
        <div className="prose prose-invert max-w-none text-slate-200 space-y-4">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => (
                <h1 className="text-xl font-bold text-slate-50 mt-7 mb-3 pb-2 border-b border-slate-800/90">
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className="text-base sm:text-lg font-bold text-slate-100 mt-7 mb-3 flex items-center gap-2.5 pt-2 border-t border-slate-800/50">
                  <span className="w-1.5 h-4 bg-gradient-to-b from-emerald-400 to-teal-500 rounded-full shrink-0" />
                  <span>{children}</span>
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className="text-[15px] font-bold text-indigo-200 mt-5 mb-2">{children}</h3>
              ),
              p: ({ children }) => (
                <p className="text-[14px] sm:text-[15px] text-slate-200 leading-[1.7] mb-3.5">{children}</p>
              ),
              ul: ({ children }) => (
                <ul className="list-disc list-inside space-y-2 my-3 text-[14px] sm:text-[15px] text-slate-200 pl-2 leading-relaxed">
                  {children}
                </ul>
              ),
              ol: ({ children }) => (
                <ol className="list-decimal list-inside space-y-2 my-3 text-[14px] sm:text-[15px] text-slate-200 pl-2 leading-relaxed">
                  {children}
                </ol>
              ),
              li: ({ children }) => <li className="text-slate-200">{children}</li>,
              table: ({ children }) => (
                <div className="overflow-x-auto my-4 rounded-xl border border-slate-800/90 bg-slate-900/60 shadow-sm">
                  <table className="w-full text-[13px] text-left border-collapse tabular-nums">
                    {children}
                  </table>
                </div>
              ),
              thead: ({ children }) => (
                <thead className="bg-slate-800/85 text-slate-100 uppercase tracking-wider font-mono text-xs border-b border-slate-700">
                  {children}
                </thead>
              ),
              tbody: ({ children }) => (
                <tbody className="divide-y divide-slate-800/60 font-mono text-[13px]">
                  {children}
                </tbody>
              ),
              tr: ({ children }) => (
                <tr className="hover:bg-slate-800/40 transition-colors">{children}</tr>
              ),
              th: ({ children }) => (
                <th className="px-3.5 py-2.5 font-semibold text-slate-200">{children}</th>
              ),
              td: ({ children }) => (
                <td className="px-3.5 py-2 text-slate-200 whitespace-nowrap">{children}</td>
              ),
              pre: ({ children }) => <>{children}</>,
              code: ({ className, children, ...props }) => {
                const match = /language-(\w+)/.exec(className || '');
                const raw = String(children).replace(/\n$/, '');
                const isBlock = Boolean(match) || raw.includes('\n');

                if (!isBlock) {
                  return (
                    <code
                      className="bg-slate-800/90 text-indigo-300 px-1.5 py-0.5 rounded text-xs font-mono border border-slate-700/60"
                      {...props}
                    >
                      {children}
                    </code>
                  );
                }

                const lang = match ? match[1].toLowerCase() : '';
                const isAscii =
                  lang === 'text' ||
                  lang === 'ascii' ||
                  (!lang && /[┌│─┼└►▲▼◄]/.test(raw));

                if (isAscii) {
                  return (
                    <div className="my-4 rounded-xl border border-emerald-500/35 bg-slate-950 overflow-hidden shadow-md ring-1 ring-inset ring-emerald-400/10">
                      <div className="px-3.5 py-2 bg-emerald-950/45 border-b border-emerald-500/25 flex items-center gap-2 text-xs font-mono font-semibold text-emerald-300">
                        <Cpu className="w-3.5 h-3.5" />
                        <span>Modelo Mental Visual / Arquitectura</span>
                      </div>
                      <pre className="p-4 text-[13px] font-mono text-emerald-100 overflow-x-auto leading-snug m-0">
                        <code>{raw}</code>
                      </pre>
                    </div>
                  );
                }

                const badge = lang ? `${lang.toUpperCase()} Snippet` : 'Code Snippet';
                return (
                  <div className="my-4 rounded-xl overflow-hidden border border-slate-800/90 bg-slate-950/90 shadow-sm">
                    <div className="bg-slate-900/90 px-3.5 py-2 text-xs font-mono font-semibold text-slate-300 border-b border-slate-800 flex items-center justify-between">
                      <span>{badge}</span>
                      <span className="text-xs text-slate-400 uppercase">Production Ref</span>
                    </div>
                    <pre className="p-4 text-[13px] font-mono text-sky-100 overflow-x-auto leading-relaxed m-0">
                      <code>{raw}</code>
                    </pre>
                  </div>
                );
              },
              blockquote: ({ children }) => (
                <blockquote className="my-4 border-l-4 border-indigo-400 bg-indigo-950/25 px-4 py-3.5 rounded-r-xl text-slate-200 italic text-[14px] leading-relaxed">
                  {children}
                </blockquote>
              ),
            }}
          >
            {guideText}
          </ReactMarkdown>
        </div>

        {/* Bottom Step 1 Quick Action */}
        {onToggleReadingCompleted && (
          <div className="flex items-center justify-end pt-2">
            <button
              type="button"
              disabled={savingReading}
              onClick={() => onToggleReadingCompleted(!readingCompleted)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                readingCompleted
                  ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200 hover:bg-emerald-600/35'
                  : 'bg-indigo-600/25 border-indigo-400/50 text-indigo-100 hover:bg-indigo-600/40'
              }`}
            >
              {readingCompleted ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Lectura completada ✓</span>
                </>
              ) : (
                <>
                  <Circle className="w-3.5 h-3.5 text-indigo-300" />
                  <span>{savingReading ? 'Guardando...' : 'Marcar lectura como completada'}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Step 2: Embedded Video & Video Mini-Quiz */}
        <div ref={videoSectionRef}>
          <ModuleVideoPanel
            arena={arena || topic.arena}
            topic={topic}
            videos={videos}
            moduleFlow={moduleFlow}
            loadingFlow={loadingFlow}
            savingVideo={savingVideo}
            onToggleVideoCompleted={onToggleVideoCompleted}
            onVideoQuizSubmitted={onVideoQuizSubmitted}
            videoQuizAttempts={videoQuizAttempts}
            writeProtected={writeProtected}
            ownerUnlocked={ownerUnlocked}
            onVisitorBlocked={onVisitorBlocked}
          />
        </div>
      </div>
    </div>
  );
}
