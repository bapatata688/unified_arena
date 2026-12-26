import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Bot, ChevronDown, ChevronUp, Send } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

const CONFIRM_PHRASES = [
  'dame la solución completa',
  'dame la solucion completa',
  'confirm solution',
  'give me the full solution',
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
    <div className="border-t border-slate-800 bg-slate-900/90 shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-2 flex items-center justify-between text-xs font-medium text-amber-300 hover:bg-slate-800/60 transition cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <Bot className="w-4 h-4" />
          <span>{subtitle}</span>
        </span>
        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
      </button>

      {open && (
        <div className="p-3 border-t border-slate-800 space-y-2.5 max-h-64 overflow-y-auto">
          <div className="flex flex-wrap items-center gap-1.5">
            {[1, 2, 3].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTier(t);
                  askTutor(question, t);
                }}
                className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                  tier === t
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Pista Nivel {t}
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
              className="flex-1 bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => askTutor()}
              className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              Guiar
            </button>
          </div>

          {loading && (
            <div className="text-xs text-amber-300 font-mono">
              Analizando tu último envío...
            </div>
          )}

          {response?.message && (
            <div className="p-3 rounded bg-slate-950 border border-slate-800 prose prose-invert prose-xs max-w-none text-xs text-slate-200">
              <Markdown
                remarkPlugins={[remarkGfm]}
                components={{
                  pre: ({ children }) => <>{children}</>,
                  code: ({ className, children }) => {
                    const isBlock = Boolean(className) || String(children).includes('\n');
                    if (!isBlock) {
                      return (
                        <code className="bg-slate-800 text-amber-200 px-1 py-0.5 rounded font-mono text-[11px]">
                          {children}
                        </code>
                      );
                    }
                    return (
                      <pre className="p-2.5 my-2 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-emerald-200 overflow-x-auto">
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
