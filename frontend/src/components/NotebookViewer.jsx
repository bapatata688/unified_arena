import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookMarked, Check, ChevronDown, Code2, FileCode, Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

function normalizeCellSource(source) {
  if (Array.isArray(source)) return source.join('');
  return String(source ?? '');
}

export default function NotebookViewer({ onLoadCode }) {
  const [notebooks, setNotebooks] = useState([]);
  const [selectedSlug, setSelectedSlug] = useState('');
  const [activeNotebook, setActiveNotebook] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingNotebook, setLoadingNotebook] = useState(false);
  const [error, setError] = useState(null);
  const [loadedCellIdx, setLoadedCellIdx] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingList(true);
    apiFetch('/api/notebooks')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setNotebooks(list);
        if (list.length > 0) {
          setSelectedSlug((prev) => prev || list[0].slug);
        }
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(`No se pudieron cargar los notebooks: ${err.message}`);
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedSlug) return;
    let cancelled = false;
    setLoadingNotebook(true);
    apiFetch(`/api/notebooks/${encodeURIComponent(selectedSlug)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setActiveNotebook(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(`Error al abrir notebook: ${err.message}`);
      })
      .finally(() => {
        if (!cancelled) setLoadingNotebook(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSlug]);

  const handleLoadCell = (cellIdx, codeText) => {
    onLoadCode?.(codeText);
    setLoadedCellIdx(cellIdx);
    setTimeout(() => {
      setLoadedCellIdx((prev) => (prev === cellIdx ? null : prev));
    }, 1800);
  };

  return (
    <div className="h-full flex flex-col bg-[#060913]/60">
      {/* Notebook Selector Bar */}
      <div className="px-4 py-2.5 bg-slate-900/80 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
          <BookMarked className="w-4 h-4" />
          <span>Blind 75 Notebooks</span>
          <span className="text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-md bg-emerald-950/70 border border-emerald-700/50 text-emerald-300">
            {notebooks.length} notebooks
          </span>
        </div>

        <div className="relative flex items-center">
          <select
            id="notebook-viewer-select"
            name="selectedNotebookSlug"
            aria-label="Seleccionar Blind 75 Notebook"
            value={selectedSlug}
            onChange={(e) => setSelectedSlug(e.target.value)}
            disabled={loadingList || notebooks.length === 0}
            className="appearance-none bg-slate-950 border border-slate-700/90 text-slate-100 text-xs rounded-lg pl-3 pr-7 py-1.5 max-w-xs truncate focus:outline-none focus:border-emerald-400 transition cursor-pointer"
          >
            {notebooks.map((nb) => (
              <option key={nb.slug} value={nb.slug}>
                {nb.title || nb.filename} ({nb.cellCount} celdas)
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
        </div>
      </div>

      {/* Notebook Body */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
        {(loadingList || loadingNotebook) && (
          <div className="flex items-center gap-2 text-xs text-slate-300 font-mono py-10 justify-center">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
            <span>Cargando notebook Blind 75...</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-950/40 border border-rose-800/60 p-3.5 text-xs text-rose-200 font-mono">
            {error}
          </div>
        )}

        {!loadingList && !loadingNotebook && activeNotebook?.cells && (
          <div className="max-w-4xl mx-auto space-y-4">
            {activeNotebook.cells.map((cell, idx) => {
              const source = normalizeCellSource(cell.source);
              const cellType = cell.cellType || cell.cell_type || 'markdown';

              if (cellType === 'code') {
                const isLoaded = loadedCellIdx === idx;
                return (
                  <div
                    key={cell.index ?? idx}
                    className="rounded-xl border border-slate-800/90 bg-slate-950 overflow-hidden shadow-sm ring-1 ring-inset ring-white/[0.03]"
                  >
                    <div className="px-3.5 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-sky-300 font-semibold">
                        <FileCode className="w-3.5 h-3.5" />
                        <span>In [{cell.index ?? idx}] • Python</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLoadCell(idx, source)}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                          isLoaded
                            ? 'bg-emerald-600/30 text-emerald-200 border-emerald-400/60 shadow-sm'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                        }`}
                      >
                        {isLoaded ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-300" />
                            <span>Cargado en Editor</span>
                          </>
                        ) : (
                          <>
                            <Code2 className="w-3 h-3 text-emerald-400" />
                            <span>Cargar en Editor</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="p-3.5 text-xs font-mono text-sky-100 overflow-x-auto leading-relaxed m-0">
                      <code>{source}</code>
                    </pre>
                  </div>
                );
              }

              return (
                <div
                  key={cell.index ?? idx}
                  className="prose prose-invert prose-sm max-w-none text-slate-200 leading-[1.65] px-1"
                >
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      pre: ({ children }) => <>{children}</>,
                      code: ({ className, children }) => {
                        const match = /language-(\w+)/.exec(className || '');
                        const raw = String(children).replace(/\n$/, '');
                        const isBlock = Boolean(match) || raw.includes('\n');
                        if (!isBlock) {
                          return (
                            <code className="bg-slate-800/90 text-emerald-300 px-1.5 py-0.5 rounded text-xs font-mono border border-slate-700/60">
                              {children}
                            </code>
                          );
                        }
                        return (
                          <pre className="p-3.5 my-2.5 text-xs font-mono bg-slate-950 text-slate-200 rounded-xl border border-slate-800 overflow-x-auto">
                            <code>{raw}</code>
                          </pre>
                        );
                      },
                    }}
                  >
                    {source}
                  </ReactMarkdown>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
