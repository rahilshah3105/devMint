import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import useCollab from '../hooks/useCollab';
import ResourceLinks from '../components/ResourceLinks';
import FileActions from '../components/FileActions';
import FileTabs from '../components/FileTabs';
import { FastForward, Play, Trash2, Upload } from 'lucide-react';
import { downloadText, ensureExtension, readFileAsText } from '../utils/fileUtils';
import { useTheme } from '../contexts/ThemeContext';
import { defineDevMintThemes, getDevMintMonacoTheme } from '../utils/monacoTheme';
import './ToolPage.css';

const WORKSPACE_KEY = 'devmint-jsrunner-workspace';
const DEFAULT_CONTENT = '// Write your JS code here\nconsole.log("Hello, DevMint!");\n';

const makeId = () => (
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
);

function createFile(overrides = {}) {
  return {
    id: makeId(),
    name: 'script.js',
    language: 'javascript',
    content: DEFAULT_CONTENT,
    logs: [],
    ...overrides,
  };
}

function readWorkspace() {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.files) || parsed.files.length === 0) return null;
    const files = parsed.files.map((file) => ({
      id: file.id || makeId(),
      name: file.name || 'script.js',
      language: 'javascript',
      content: typeof file.content === 'string' ? file.content : '',
      logs: [],
    }));
    const activeId = files.some((file) => file.id === parsed.activeId) ? parsed.activeId : files[0].id;
    return { files, activeId };
  } catch {
    return null;
  }
}

function stringifyValue(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Execute a file in the browser and capture console output.
 * Kept pure so "Run All" can execute several files in sequence.
 */
function executeJavaScript(source, label) {
  const logs = [];
  const originalConsole = {
    log: console.log,
    error: console.error,
    warn: console.warn,
    info: console.info,
    debug: console.debug,
  };

  const capture = (type) => (...args) => {
    logs.push({ type, message: args.map(stringifyValue).join(' ') });
  };

  console.log = capture('log');
  console.debug = capture('debug');
  console.error = capture('error');
  console.warn = capture('warn');
  console.info = capture('info');

  try {
    logs.push({ type: 'info', message: `=== Running ${label} ===` });

    let result;
    try {
      const wrappedCode = `(function(){\n${source}\n})();\n//# sourceURL=${label.replace(/\s+/g, '-')}`;
      result = eval(wrappedCode);
    } catch (evalError) {
      if (evalError instanceof SyntaxError) throw evalError;
      result = new Function(source)();
    }

    if (result !== undefined) {
      logs.push({ type: 'log', message: `Return value: ${stringifyValue(result)}` });
    }

    logs.push({ type: 'success', message: '✓ Execution completed!' });
  } catch (error) {
    logs.push({ type: 'error', message: `[${error.name}] ${error.message}` });
  } finally {
    console.log = originalConsole.log;
    console.error = originalConsole.error;
    console.warn = originalConsole.warn;
    console.info = originalConsole.info;
    console.debug = originalConsole.debug;
  }

  return logs;
}

export default function JSRunner() {
  const { theme } = useTheme();
  const params = useParams();
  const { roomId, remoteCode, createRoom, connect, sendUpdate } = useCollab();
  const [initialWorkspace] = useState(() => readWorkspace() || (() => {
    const file = createFile();
    return { files: [file], activeId: file.id };
  })());
  const [files, setFiles] = useState(initialWorkspace.files);
  const [activeId, setActiveId] = useState(initialWorkspace.activeId);
  const [shareLink, setShareLink] = useState('');
  const sendTimer = useRef(null);
  const fileInputRef = useRef(null);
  const runRef = useRef(() => { });
  const saveRef = useRef(() => { });
  const activeIdRef = useRef(activeId);

  const activeFile = files.find((file) => file.id === activeId) || files[0];

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  // Persist the multi-file workspace (code only) so a reload keeps every tab.
  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_KEY, JSON.stringify({
        files: files.map(({ id, name, language, content }) => ({ id, name, language, content })),
        activeId,
      }));
    } catch (err) {
      console.warn('Failed to save runner workspace:', err);
    }
  }, [files, activeId]);

  useEffect(() => {
    if (params.id) connect(params.id);
  }, [params.id, connect]);

  useEffect(() => () => {
    if (sendTimer.current) clearTimeout(sendTimer.current);
  }, []);

  // Follow live edits coming from a shared room.
  useEffect(() => {
    if (remoteCode !== null && remoteCode !== undefined) {
      setFiles((prev) => prev.map((file) => (
        file.id === activeIdRef.current && file.content !== remoteCode
          ? { ...file, content: remoteCode }
          : file
      )));
      setShareLink(`${window.location.origin}/share/${roomId || params.id}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteCode]);

  const updateFile = (id, patch) => {
    setFiles((prev) => prev.map((file) => (file.id === id ? { ...file, ...patch } : file)));
  };

  const runActive = () => {
    if (!activeFile) return;
    const logs = executeJavaScript(activeFile.content, activeFile.name);
    updateFile(activeFile.id, { logs });
  };

  // Run every open file in order; each tab keeps its own output.
  const runAll = () => {
    if (!files.length) return;
    setFiles((prev) => prev.map((file) => ({
      ...file,
      logs: executeJavaScript(file.content, file.name),
    })));
  };

  const saveActive = () => {
    if (!activeFile) return;
    downloadText(
      ensureExtension(activeFile.name || 'script', 'javascript'),
      activeFile.content,
    );
  };

  runRef.current = runActive;
  saveRef.current = saveActive;

  const addFile = () => {
    const names = new Set(files.map((file) => file.name));
    let index = files.length + 1;
    let name = `untitled-${index}.js`;
    while (names.has(name)) {
      index += 1;
      name = `untitled-${index}.js`;
    }
    const file = createFile({ name });
    setFiles((prev) => [...prev, file]);
    setActiveId(file.id);
  };

  const closeFile = (id) => {
    if (files.length === 1) {
      const replacement = createFile();
      setFiles([replacement]);
      setActiveId(replacement.id);
      return;
    }
    const index = files.findIndex((file) => file.id === id);
    const nextFiles = files.filter((file) => file.id !== id);
    setFiles(nextFiles);
    if (id === activeId) {
      const nextActive = nextFiles[Math.max(0, index - 1)] || nextFiles[0];
      setActiveId(nextActive.id);
    }
  };

  const selectFile = (id) => {
    setActiveId(id);
    if (roomId) {
      const file = files.find((item) => item.id === id);
      if (file) sendUpdate(file.content);
    }
  };

  const handleEditorDidMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current());

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Space, () => {
      editor.trigger('keyboard', 'editor.action.triggerSuggest', {});
    });
  };

  const handleImport = (content, file) => {
    if (!activeFile) return;
    updateFile(activeFile.id, {
      content,
      name: file?.name || activeFile.name,
    });
    if (roomId) sendUpdate(content);
  };

  const handleImportMultiple = async (event) => {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selected.length) return;
    const imported = await Promise.all(selected.map(async (file) => createFile({
      name: file.name,
      content: await readFileAsText(file),
    })));
    setFiles((prev) => [...prev, ...imported]);
    setActiveId(imported[imported.length - 1].id);
  };

  const getExport = () => (activeFile ? {
    content: activeFile.content,
    filename: ensureExtension(activeFile.name || 'script', 'javascript'),
  } : null);

  const downloadLogs = () => {
    if (!activeFile?.logs.length) return;
    const text = activeFile.logs.map((log) => `[${log.type}] ${log.message}`).join('\n');
    downloadText(`${activeFile.name.replace(/\.[^.]+$/, '')}-output.txt`, text);
  };

  const clearLogs = () => {
    if (!activeFile) return;
    updateFile(activeFile.id, { logs: [] });
  };

  const resources = [
    { title: 'MDN: JavaScript Basics', url: 'https://developer.mozilla.org/en-US/docs/Learn/Getting_started_with_the_web/JavaScript_basics' },
    { title: 'JS Try/Catch', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/try...catch' },
  ];

  return (
    <div className="tool-page h-full flex flex-col overflow-y-auto">
      <header className="tool-header">
        <div>
          <h2>JavaScript Runner (Browser)</h2>
          <p>Run multiple JavaScript files in your browser. Each tab keeps its own code and console output.</p>
          <p className="text-xs text-[var(--text-muted)] mt-2">Shortcuts: Ctrl/Cmd + Enter to run the active file, Ctrl/Cmd + S to save it.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <FileActions onImport={handleImport} getExport={getExport} importLabel="Open" exportLabel="Save" />
          {activeFile?.logs.length > 0 && (
            <button className="secondary-button flex items-center gap-2" onClick={downloadLogs}>
              Save Output
            </button>
          )}
          <button className="secondary-button flex items-center gap-2" onClick={clearLogs}>
            <Trash2 size={16} /> Clear Output
          </button>
          <button className="secondary-button flex items-center gap-2" onClick={() => {
            const id = createRoom();
            setShareLink(`${window.location.origin}/share/${id}`);
            // send initial code after a small delay to ensure the socket is connected
            setTimeout(() => sendUpdate(activeFile?.content || ''), 300);
          }}>
            Share
          </button>
          <button className="secondary-button flex items-center gap-2" onClick={runAll} title="Run every open file">
            <FastForward size={16} /> Run All
          </button>
          <button className="primary-button !flex !items-center gap-2" onClick={runActive} title="Run the active file">
            <Play size={16} fill="currentColor" /> Run File
          </button>
        </div>
      </header>

      <div className="split-view">
        <div className="split-panel glass-panel">
          <FileTabs
            files={files}
            activeId={activeFile?.id}
            onSelect={selectFile}
            onAdd={addFile}
            onClose={closeFile}
            addLabel="New file"
          />

          <div className="file-tabs-meta">
            <input
              type="text"
              className="file-name-input"
              value={activeFile?.name || ''}
              onChange={(event) => activeFile && updateFile(activeFile.id, { name: event.target.value })}
              placeholder="filename.js"
              title="Rename the active file"
              spellCheck={false}
            />
            <span className="file-count">
              {files.length} {files.length === 1 ? 'file' : 'files'} · JavaScript
            </span>
            <div style={{ marginLeft: 'auto' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".js,.mjs,.cjs"
                multiple
                onChange={handleImportMultiple}
                style={{ display: 'none' }}
              />
              <button
                className="secondary-button flex items-center gap-1.5"
                onClick={() => fileInputRef.current?.click()}
                title="Import one or more JavaScript files as tabs"
              >
                <Upload size={14} />
                Import Files
              </button>
            </div>
          </div>

          <div className="monaco-editor-wrapper">
            <Editor
              height="100%"
              path={`file:///${activeFile?.id || 'script'}`}
              defaultLanguage="javascript"
              language="javascript"
              beforeMount={defineDevMintThemes}
              theme={getDevMintMonacoTheme(theme)}
              value={activeFile?.content || ''}
              onChange={(value) => {
                if (!activeFile) return;
                const nextCode = value || '';
                updateFile(activeFile.id, { content: nextCode });
                if (roomId) {
                  if (sendTimer.current) clearTimeout(sendTimer.current);
                  sendTimer.current = setTimeout(() => sendUpdate(nextCode), 300);
                }
              }}
              onMount={handleEditorDidMount}
              options={{
                automaticLayout: true,
                fontFamily: 'var(--font-mono)',
                fontSize: 14,
                minimap: { enabled: false },
                padding: { top: 16 },
                scrollBeyondLastLine: false,
                smoothScrolling: true,
                cursorBlinking: 'smooth',
                cursorSmoothCaretAnimation: 'on',
                fixedOverflowWidgets: false,
                formatOnPaste: true,
                tabSize: 2,
                insertSpaces: true,
                quickSuggestions: true,
                suggestOnTriggerCharacters: true,
                acceptSuggestionOnEnter: 'on',
                parameterHints: { enabled: true },
                wordWrap: 'on',
                bracketPairColorization: { enabled: true },
                guides: { bracketPairs: true },
                scrollbar: {
                  alwaysConsumeMouseWheel: false
                }
              }}
            />
          </div>
        </div>

        <div className="split-panel glass-panel bg-[#0a0a0b]">
          <div className="panel-header text-[var(--accent-primary)] border-b border-[rgba(59,130,246,0.2)]">
            Console Output — {activeFile?.name || 'file'}
          </div>
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar font-mono text-sm">
            {shareLink && (
              <div className="mb-2 text-sm text-[var(--text-muted)]">
                Share link: <a className="underline" href={shareLink} target="_blank" rel="noreferrer">{shareLink}</a>
              </div>
            )}
            {!activeFile?.logs.length ? (
              <div className="text-[var(--text-muted)] italic">Run this file to see its output here...</div>
            ) : (
              activeFile.logs.map((log, index) => (
                <div
                  key={index}
                  className={`py-1 ${
                    log.type === 'error' ? 'text-red-400' :
                    log.type === 'warn' ? 'text-yellow-400' :
                    log.type === 'success' ? 'text-green-400' :
                    log.type === 'info' ? 'text-blue-400' :
                    log.type === 'debug' ? 'text-purple-400' :
                    'text-gray-300'
                  }`}
                >
                  <span className="opacity-50 mr-2">[{log.type}]</span>
                  {log.message}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <ResourceLinks links={resources} />
    </div>
  );
}
