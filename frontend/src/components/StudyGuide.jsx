import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookOpen, Cpu } from 'lucide-react';
import { TRACK_LABEL_MAP } from '../constants/arenas.js';

export default function StudyGuide({ topic }) {
  if (!topic) {
    return (
      <div className="p-8 text-center text-slate-500 text-sm">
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

  return (
    <div className="h-full overflow-y-auto px-6 py-6 text-slate-300 leading-relaxed">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Module Header */}
        <div className="pb-4 border-b border-slate-800">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-950/90 text-indigo-300 border border-indigo-800/80">
              <BookOpen className="w-3.5 h-3.5" />
              {badgeText}
            </span>
            {Array.isArray(topic.certTracks) &&
              topic.certTracks.map((trackId) => (
                <span
                  key={trackId}
                  className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/80"
                >
                  {TRACK_LABEL_MAP[trackId] || trackId}
                </span>
              ))}
          </div>
          <h1 className="text-xl font-bold text-slate-100">{topic.title}</h1>
          {subtitle && <p className="text-xs text-slate-400 mt-1">{subtitle}</p>}
        </div>

        {/* Markdown Content */}
        <div className="prose prose-invert prose-sm max-w-none text-slate-300 space-y-4">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => (
                <h1 className="text-xl font-bold text-slate-100 mt-6 mb-3 pb-2 border-b border-slate-800">
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className="text-base font-semibold text-slate-100 mt-6 mb-2.5 flex items-center gap-2">
                  <span className="w-1.5 h-4 bg-emerald-500 rounded-sm shrink-0" />
                  <span>{children}</span>
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className="text-sm font-semibold text-slate-200 mt-4 mb-2">{children}</h3>
              ),
              p: ({ children }) => (
                <p className="text-sm text-slate-300 leading-relaxed mb-3">{children}</p>
              ),
              ul: ({ children }) => (
                <ul className="list-disc list-inside space-y-1 my-2 text-sm text-slate-300 pl-2">
                  {children}
                </ul>
              ),
              ol: ({ children }) => (
                <ol className="list-decimal list-inside space-y-1 my-2 text-sm text-slate-300 pl-2">
                  {children}
                </ol>
              ),
              li: ({ children }) => <li className="text-slate-300">{children}</li>,
              table: ({ children }) => (
                <div className="overflow-x-auto my-4 rounded-lg border border-slate-800 bg-slate-900/50">
                  <table className="w-full text-xs text-left border-collapse">{children}</table>
                </div>
              ),
              thead: ({ children }) => (
                <thead className="bg-slate-800/80 text-slate-200 uppercase tracking-wider font-mono text-[11px] border-b border-slate-700">
                  {children}
                </thead>
              ),
              tbody: ({ children }) => (
                <tbody className="divide-y divide-slate-800/60 font-mono text-xs">
                  {children}
                </tbody>
              ),
              tr: ({ children }) => <tr className="hover:bg-slate-800/30 transition">{children}</tr>,
              th: ({ children }) => (
                <th className="px-3 py-2 font-medium text-slate-300">{children}</th>
              ),
              td: ({ children }) => (
                <td className="px-3 py-2 text-slate-300 whitespace-nowrap">{children}</td>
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
                    <div className="my-4 rounded-lg border border-emerald-500/30 bg-slate-950 overflow-hidden">
                      <div className="px-3 py-1.5 bg-emerald-950/40 border-b border-emerald-500/20 flex items-center gap-1.5 text-[11px] font-mono text-emerald-300">
                        <Cpu className="w-3.5 h-3.5" />
                        <span>Modelo Mental Visual / Arquitectura</span>
                      </div>
                      <pre className="p-3.5 text-xs font-mono text-emerald-100 overflow-x-auto leading-snug m-0">
                        <code>{raw}</code>
                      </pre>
                    </div>
                  );
                }

                const badge = lang ? `${lang.toUpperCase()} Snippet` : 'Code Snippet';
                return (
                  <div className="my-3 rounded-lg overflow-hidden border border-slate-800 bg-slate-900/90">
                    <div className="bg-slate-800/70 px-3 py-1 text-[11px] font-mono text-slate-400 border-b border-slate-800">
                      {badge}
                    </div>
                    <pre className="p-3 text-xs font-mono text-sky-200 overflow-x-auto leading-relaxed m-0">
                      <code>{raw}</code>
                    </pre>
                  </div>
                );
              },
              blockquote: ({ children }) => (
                <blockquote className="my-3 border-l-4 border-indigo-500 bg-indigo-950/20 px-4 py-2.5 rounded-r-lg text-slate-300 italic text-xs">
                  {children}
                </blockquote>
              ),
            }}
          >
            {guideText}
          </ReactMarkdown>
        </div>
      </div>
    </div>
  );
}
