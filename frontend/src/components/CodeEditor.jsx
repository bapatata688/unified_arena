import { useEffect, useRef, useState } from 'react';
import 'monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css';
import 'monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon-modifiers.css';
import 'monaco-editor/editor/browser/coreCommands.js';
import 'monaco-editor/editor/browser/widget/codeEditor/codeEditorWidget.js';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard.js';
import 'monaco-editor/editor/contrib/comment/browser/comment.js';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js';
import 'monaco-editor/features/find/register.js';
import 'monaco-editor/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/editor/contrib/indentation/browser/indentation.js';
import 'monaco-editor/editor/contrib/lineSelection/browser/lineSelection.js';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js';
import 'monaco-editor/editor/contrib/multicursor/browser/multicursor.js';
import 'monaco-editor/editor/contrib/smartSelect/browser/smartSelect.js';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js';
import 'monaco-editor/editor/common/standaloneStrings.js';
import 'monaco-editor/languages/definitions/sql/register.js';
import 'monaco-editor/languages/definitions/pgsql/register.js';
import 'monaco-editor/languages/definitions/mysql/register.js';
import 'monaco-editor/languages/definitions/python/register.js';
import * as monaco from 'monaco-editor/editor/editor.api.js';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import { Check, Keyboard, RotateCcw } from 'lucide-react';

if (!globalThis.MonacoEnvironment) {
  globalThis.MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };
}

export default function CodeEditor({
  code,
  language = 'sql',
  filename = 'query.sql',
  runtimeLabel,
  onChange,
  onReset,
  onRun,
  onSubmit,
}) {
  const containerRef = useRef(null);
  const editorRef = useRef(null);
  const runRef = useRef(onRun);
  const submitRef = useRef(onSubmit);
  const onChangeRef = useRef(onChange);
  const suppressChangeRef = useRef(false);
  const [justReset, setJustReset] = useState(false);

  useEffect(() => {
    runRef.current = onRun;
  }, [onRun]);

  useEffect(() => {
    submitRef.current = onSubmit;
  }, [onSubmit]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const isSql = language === 'sql' || language === 'mysql' || language === 'pgsql';
  const badgeText = runtimeLabel || (isSql ? 'SQL' : language.toUpperCase());

  // Mount native Monaco Editor instance directly (avoids @monaco-editor/loader CJS/chunk bugs)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const initialSql = language === 'sql' || language === 'mysql' || language === 'pgsql';
    const instance = monaco.editor.create(el, {
      value: code ?? '',
      language,
      theme: 'vs-dark',
      fontSize: 13.5,
      lineHeight: 21,
      lineNumbers: 'on',
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      tabSize: initialSql ? 2 : 4,
      wordWrap: 'on',
      padding: { top: 14, bottom: 14 },
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, monospace",
      fontLigatures: true,
      smoothScrolling: true,
      cursorSmoothCaretAnimation: 'on',
      renderLineHighlight: 'all',
      suggestOnTriggerCharacters: true,
      bracketPairColorization: { enabled: true },
    });

    editorRef.current = instance;

    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      runRef.current?.();
    });
    instance.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter,
      () => {
        submitRef.current?.();
      }
    );

    const sub = instance.onDidChangeModelContent(() => {
      if (suppressChangeRef.current) return;
      onChangeRef.current?.(instance.getValue());
    });

    return () => {
      sub.dispose();
      instance.dispose();
      editorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external code updates (problem switch, reset, notebook load) without losing cursor
  useEffect(() => {
    const instance = editorRef.current;
    if (!instance) return;
    const nextVal = code ?? '';
    if (instance.getValue() !== nextVal) {
      suppressChangeRef.current = true;
      instance.setValue(nextVal);
      suppressChangeRef.current = false;
    }
  }, [code]);

  // Sync language & tabSize when switching arenas
  useEffect(() => {
    const instance = editorRef.current;
    if (!instance) return;
    const model = instance.getModel();
    if (model) {
      monaco.editor.setModelLanguage(model, language);
      model.updateOptions({ tabSize: isSql ? 2 : 4 });
    }
  }, [language, isSql]);

  const handleResetClick = () => {
    onReset?.();
    setJustReset(true);
    setTimeout(() => setJustReset(false), 1400);
  };

  return (
    <div className="h-full flex flex-col bg-[#060913]">
      <div className="h-9 px-3 bg-slate-900/85 border-b border-slate-800/90 flex items-center justify-between gap-2 select-none shrink-0">
        <div className="flex items-center gap-2 text-xs font-mono text-slate-200 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isSql ? 'bg-indigo-400' : 'bg-emerald-400'
            }`}
          />
          <span className="font-semibold truncate">{filename}</span>
          <span className="text-xs px-2 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800 shrink-0">
            {badgeText}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            title="Atajos: Ctrl+Enter (Run) · Ctrl+Shift+Enter (Submit)"
            className="hidden sm:inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-400 hover:text-slate-200 transition cursor-help"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </span>

          <button
            type="button"
            onClick={handleResetClick}
            className={`flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border transition cursor-pointer ${
              justReset
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                : 'bg-slate-950/80 text-slate-300 hover:text-slate-100 border-slate-800 hover:bg-slate-800'
            }`}
            title="Restaurar código inicial"
          >
            {justReset ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span>Restaurado</span>
              </>
            ) : (
              <>
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div ref={containerRef} className="flex-1 min-h-0 relative w-full" />
    </div>
  );
}
