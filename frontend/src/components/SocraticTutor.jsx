import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Bot, ChevronDown, ChevronUp, Send, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

const CONFIRM_PHRASES = [
  'dame la solución completa',
  'dame la solucion completa',
  'confirm solution',
  'give me the full solution',
];

const HINT_TIERS = [
  { tier: 1, label: 'Nivel 1: Concepto' },
  { tier: 2, label: 'Nivel 2: Invariante' },
  { tier: 3, label: 'Nivel 3: Pseudocódigo' },
];

export default function SocraticTutor({ problemId, arena }) {
  const [open, setOpen] = useState(false);
  const [tier, setTier] = useState(1);
  const [question, setQuestion] = useState('');
  const [response, setResponse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [isSolutionConfirmed, setIsSolutionConfirmed] = useState(false);

  useEffect(() => {
    setResponse(null);
    setQuestion('');
    setTier(1);
    setIsSolutionConfirmed(false);
  }, [problemId]);

  const askTutor = async (customMsg, customTier = tier) => {
    if (!problemId) return;
    const msgToSend = customMsg ?? question;
    const normalized = String(msgToSend || '').trim().toLowerCase();
    const confirmedNow =
      isSolutionConfirmed || CONFIRM_PHRASES.some((phrase) => normalized === phrase);
    if (confirmedNow && !isSolutionConfirmed) {
      setIsSolutionConfirmed(true);
    }

    setLoading(true);
    try {
      const res = await apiFetch('/api/socratic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problemId,
          message: msgToSend,
          tier: customTier,
          session: { isSolutionConfirmed: confirmedNow },
        }),
      });
      const data = await res.json();
      setResponse(data);
    } catch (err) {
      setResponse({ message: `Error al consultar tutor socrático: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const subtitle =
    arena === 'sql'
      ? 'Tutor Socrático (Álgebra Relacional & 3VL)'
      : arena === 'pandas'
        ? 'Tutor Socrático (Vectorización & Memoria)'
        : arena === 'backend'
          ? 'Tutor Socrático (REST, ASGI & Pydantic)'
          : arena === 'system-design'
            ? 'Tutor Socrático (Arquitectura & Trade-offs)'
            : arena === 'gcp-de'
              ? 'Tutor Socrático (GCP Data Engineering)'
              : 'Tutor Socrático (Invariantes & Big-O)';

  return (
    <div className="border-t border-amber-500/25 bg-slate-900/95 shrink-0 shadow-[0_-4px_20px_-8px_rgba(245,158,11,0.18)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-amber-300 hover:bg-amber-950/20 transition cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="w-5 h-5 rounded-md bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
            <Bot className="w-3.5 h-3.5 text-amber-300" />
          </span>
          <span className="truncate">{subtitle}</span>
          <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-700/50 text-amber-200/90">
            <Sparkles className="w-2.5 h-2.5" />
            Modo Guiado
          </span>
        </span>
        {open ? (
          <ChevronDown className="w-4 h-4 text-amber-300 shrink-0" />
        ) : (
          <ChevronUp className="w-4 h-4 text-amber-300 shrink-0" />
        )}
      </button>

      {open && (
        <div className="p-3.5 border-t border-slate-800/90 space-y-3 max-h-68 overflow-y-auto bg-[#070b16]">
          <div className="flex flex-wrap items-center gap-1.5">
            {HINT_TIERS.map(({ tier: t, label }) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTier(t);
                  askTutor(question, t);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-medium border transition cursor-pointer ${
                  tier === t
                    ? 'bg-amber-500/20 border-amber-400/55 text-amber-200 shadow-sm'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-amber-200 hover:border-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !loading) {
                  e.preventDefault();
                  askTutor();
                }
              }}
              placeholder='Pregunta sobre invariante o complejidad (o escribe "Dame la solución completa")'
              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400 transition"
            />
            <button
              type="button"
              disabled={loading || !problemId}
              onClick={() => askTutor()}
              className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5 border border-amber-400/30 shadow-sm disabled:opacity-45 cursor-pointer transition"
            >
              <Send className="w-3 h-3" />
              <span>Guiar</span>
            </button>
          </div>

          {loading && (
            <div className="flex items-center gap-2 text-xs text-amber-300 font-mono">
              <div className="w-3 h-3 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
              <span>Analizando tu último envío...</span>
            </div>
          )}

          {response?.message && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-amber-500/25 prose prose-invert prose-xs max-w-none text-xs text-slate-200 leading-relaxed shadow-inner">
              <Markdown
                remarkPlugins={[remarkGfm]}
                components={{
                  pre: ({ children }) => <>{children}</>,
                  code: ({ className, children }) => {
                    const isBlock = Boolean(className) || String(children).includes('\n');
                    if (!isBlock) {
                      return (
                        <code className="bg-slate-800/90 text-amber-200 px-1.5 py-0.5 rounded font-mono text-[11px] border border-slate-700/60">
                          {children}
                        </code>
                      );
                    }
                    return (
                      <pre className="p-2.5 my-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-mono text-emerald-200 overflow-x-auto">
                        <code>{children}</code>
                      </pre>
                    );
                  },
                }}
              >
                {response.message}
              </Markdown>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
