import { useEffect, useRef } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { RotateCcw } from 'lucide-react';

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

  const isSql = language === 'sql' || language === 'mysql';

  return (
    <div className="h-full flex flex-col bg-slate-950">
      <div className="h-9 px-3.5 bg-slate-900/75 border-b border-slate-800 flex items-center justify-between select-none shrink-0">
        <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
          <span
            className={`w-2 h-2 rounded-full ${
              isSql ? 'bg-indigo-400' : 'bg-emerald-400'
            }`}
          />
          <span>{filename}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/70">
            {arenaLabel} • {language.toUpperCase()}
          </span>
          <span className="hidden xl:inline text-[11px] text-slate-500">
            Ctrl+Enter: Run • Ctrl+Shift+Enter: Submit
          </span>
        </div>

        <button
          type="button"
          onClick={onReset}
          className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 px-2 py-0.5 rounded hover:bg-slate-800 transition cursor-pointer"
          title="Restaurar código inicial"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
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
            lineNumbers: 'on',
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: isSql ? 2 : 4,
            wordWrap: 'on',
            padding: { top: 12, bottom: 12 },
            fontFamily: "'Fira Code', 'Cascadia Code', Consolas, monospace",
            fontLigatures: true,
            suggestOnTriggerCharacters: true,
          }}
        />
      </div>
    </div>
  );
}
