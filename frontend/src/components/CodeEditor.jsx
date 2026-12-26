import { useEffect, useRef, useState } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker?worker';
import { Check, RotateCcw } from 'lucide-react';

if (!globalThis.MonacoEnvironment) {
  globalThis.MonacoEnvironment = {
    getWorker(_workerId, label) {
      if (label === 'json') {
        return new jsonWorker();
      }
      return new editorWorker();
    },
  };
}

loader.config({ monaco });

export default function CodeEditor({
  code,
  language = 'sql',
  filename = 'query.sql',
  arenaLabel = 'SQL',
  onChange,
  onReset,
  onRun,
  onSubmit,
}) {
  const runRef = useRef(onRun);
  const submitRef = useRef(onSubmit);
  const [justReset, setJustReset] = useState(false);

  useEffect(() => {
    runRef.current = onRun;
  }, [onRun]);

  useEffect(() => {
    submitRef.current = onSubmit;
  }, [onSubmit]);

  const handleEditorDidMount = (editor, monacoInstance) => {
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.Enter, () => {
      runRef.current?.();
    });
    editor.addCommand(
      monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyMod.Shift | monacoInstance.KeyCode.Enter,
      () => {
        submitRef.current?.();
      }
    );
  };

  const handleResetClick = () => {
    onReset?.();
    setJustReset(true);
    setTimeout(() => setJustReset(false), 1400);
  };

  const isSql = language === 'sql' || language === 'mysql';

  return (
    <div className="h-full flex flex-col bg-[#060913]">
      <div className="h-10 px-3.5 bg-slate-900/85 border-b border-slate-800/90 flex items-center justify-between gap-2 select-none shrink-0">
        <div className="flex items-center gap-2 text-xs font-mono text-slate-200 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isSql
                ? 'bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.8)]'
                : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
            }`}
          />
          <span className="font-semibold truncate">{filename}</span>
          <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-950 text-slate-300 border border-slate-800 shrink-0">
            {arenaLabel} • {language.toUpperCase()}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden xl:flex items-center gap-2 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <kbd className="kbd-chip">Ctrl+Enter</kbd>
              <span>Run</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="kbd-chip">Ctrl+Shift+Enter</kbd>
              <span>Submit</span>
            </span>
          </div>

          <button
            type="button"
            onClick={handleResetClick}
            className={`flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-md border transition cursor-pointer ${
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

      <div className="flex-1 min-h-0 relative">
        <Editor
          height="100%"
          language={language}
          theme="vs-dark"
          value={code}
          onChange={(value) => onChange(value ?? '')}
          onMount={handleEditorDidMount}
          options={{
            fontSize: 13.5,
            lineHeight: 21,
            lineNumbers: 'on',
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: isSql ? 2 : 4,
            wordWrap: 'on',
            padding: { top: 14, bottom: 14 },
            fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, monospace",
            fontLigatures: true,
            smoothScrolling: true,
            cursorSmoothCaretAnimation: 'on',
            renderLineHighlight: 'all',
            suggestOnTriggerCharacters: true,
            bracketPairColorization: { enabled: true },
          }}
        />
      </div>
    </div>
  );
}
