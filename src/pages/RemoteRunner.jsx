import { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import { defineDevMintThemes, getDevMintMonacoTheme } from '../utils/monacoTheme';
import ResourceLinks from '../components/ResourceLinks';
import CustomSelect from '../components/CustomSelect';
import FileActions from '../components/FileActions';
import FileTabs from '../components/FileTabs';
import {
  ensureExtension,
  extensionForLanguage,
  languageFromFilename,
  readFileAsText,
  downloadText,
} from '../utils/fileUtils';
import { Check, Copy, FastForward, Loader2, Play, Terminal as TermIcon, Upload } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import './ToolPage.css';

// Wandbox API compilers — stable verified versions
const LANGUAGES = [
  { id: 'python', name: 'Python', compiler: 'cpython-3.12.7', version: '3.12.7' },
  { id: 'javascript', name: 'JavaScript (Node.js)', compiler: 'nodejs-20.17.0', version: '20.17.0' },
  { id: 'typescript', name: 'TypeScript', compiler: 'typescript-5.6.2', version: '5.6.2' },
  { id: 'java', name: 'Java', compiler: 'openjdk-jdk-22+36', version: '22' },
  { id: 'cpp', name: 'C++', compiler: 'gcc-13.2.0', version: '13.2.0' },
  { id: 'c', name: 'C', compiler: 'gcc-13.2.0-c', version: '13.2.0' },
  { id: 'csharp', name: 'C#', compiler: 'mono-6.12.0.199', version: '6.12.0' },
  { id: 'go', name: 'Go', compiler: 'go-1.23.2', version: '1.23.2' },
  { id: 'rust', name: 'Rust', compiler: 'rust-1.82.0', version: '1.82.0' },
  { id: 'php', name: 'PHP', compiler: 'php-8.3.12', version: '8.3.12' },
  { id: 'ruby', name: 'Ruby', compiler: 'ruby-3.4.1', version: '3.4.1' }
];

const DEFAULT_CODE = {
  python: 'print("Hello from Python!")',
  javascript: 'console.log("Hello from Node.js!");',
  typescript: 'const msg: string = "Hello from TS!";\nconsole.log(msg);',
  java: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from Java!");\n    }\n}',
  cpp: '#include <iostream>\n\nint main() {\n    std::cout << "Hello from C++!\\n";\n    return 0;\n}',
  c: '#include <stdio.h>\n\nint main() {\n    printf("Hello from C!\\n");\n    return 0;\n}',
  csharp: 'using System;\n\nclass Program {\n    static void Main() {\n        Console.WriteLine("Hello from C#!");\n    }\n}',
  go: 'package main\n\nimport "fmt"\n\nfunc main() {\n    fmt.Println("Hello from Go!")\n}',
  rust: 'fn main() {\n    println!("Hello from Rust!");\n}',
  php: '<?php\n\necho "Hello from PHP!\\n";',
  ruby: 'puts "Hello from Ruby!"'
};

const STORAGE_KEY = 'devtoolkit_runner_lang';
const FILES_KEY = 'devmint-remote-runner-workspace';

const makeId = () => (
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
);

const languageById = (id) => LANGUAGES.find((lang) => lang.id === id) || LANGUAGES[0];

function createFile(overrides = {}) {
  const languageId = overrides.languageId || 'python';
  return {
    id: makeId(),
    name: `program.${extensionForLanguage(languageId)}`,
    languageId,
    content: DEFAULT_CODE[languageId] || '',
    output: '',
    errorMsg: '',
    ...overrides,
  };
}

function readWorkspace() {
  try {
    const raw = localStorage.getItem(FILES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.files) || parsed.files.length === 0) return null;
    const files = parsed.files.map((file) => {
      const languageId = LANGUAGES.some((lang) => lang.id === file.languageId) ? file.languageId : 'python';
      return {
        id: file.id || makeId(),
        name: file.name || `program.${extensionForLanguage(languageId)}`,
        languageId,
        content: typeof file.content === 'string' ? file.content : DEFAULT_CODE[languageId],
        output: '',
        errorMsg: '',
      };
    });
    const activeId = files.some((file) => file.id === parsed.activeId) ? parsed.activeId : files[0].id;
    return { files, activeId };
  } catch {
    return null;
  }
}

function renameForLanguage(name, languageId) {
  const base = String(name || 'program').replace(/\.[^.]+$/, '') || 'program';
  return `${base}.${extensionForLanguage(languageId)}`;
}

function uniqueName(files, base, extension) {
  const names = new Set(files.map((file) => file.name));
  let candidate = `${base}.${extension}`;
  let index = 2;
  while (names.has(candidate)) {
    candidate = `${base}-${index}.${extension}`;
    index += 1;
  }
  return candidate;
}

export default function RemoteRunner() {
  const { theme } = useTheme();
  const location = useLocation();

  const getInitialLanguage = () => {
    try {
      const params = new URLSearchParams(window.location.search);
      const langParam = params.get('lang');
      if (langParam) {
        const found = LANGUAGES.find((lang) => lang.id === langParam.toLowerCase());
        if (found) return found;
      }
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const found = LANGUAGES.find((lang) => lang.id === saved);
        if (found) return found;
      }
    } catch { /* ignore */ }
    return LANGUAGES[0];
  };

  const [initialWorkspace] = useState(() => {
    const saved = readWorkspace();
    if (saved) return saved;
    const language = getInitialLanguage();
    const file = createFile({ languageId: language.id });
    return { files: [file], activeId: file.id };
  });

  const [files, setFiles] = useState(initialWorkspace.files);
  const [activeId, setActiveId] = useState(initialWorkspace.activeId);
  const [runningId, setRunningId] = useState(null);
  const [runningAll, setRunningAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const editorRef = useRef(null);
  const fileInputRef = useRef(null);
  const runRef = useRef(() => { });
  const filesRef = useRef(files);
  const runningRef = useRef(false);

  const activeFile = files.find((file) => file.id === activeId) || files[0];
  const activeLanguage = languageById(activeFile?.languageId);
  const busy = runningId !== null || runningAll;

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  // Persist every tab so a reload keeps the whole multi-file project.
  useEffect(() => {
    try {
      localStorage.setItem(FILES_KEY, JSON.stringify({
        files: files.map(({ id, name, languageId, content }) => ({ id, name, languageId, content })),
        activeId,
      }));
    } catch (err) {
      console.warn('Failed to save runner workspace:', err);
    }
  }, [files, activeId]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const langParam = params.get('lang');
    if (!langParam) return;
    const found = LANGUAGES.find((lang) => lang.id === langParam.toLowerCase());
    if (!found || !activeFile || activeFile.languageId === found.id) return;
    setFiles((prev) => prev.map((file) => (
      file.id === activeFile.id ? { ...file, languageId: found.id, name: renameForLanguage(file.name, found.id) } : file
    )));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const updateFile = (id, patch) => {
    setFiles((prev) => prev.map((file) => (file.id === id ? { ...file, ...patch } : file)));
  };

  const compileFile = async (file) => {
    const language = languageById(file.languageId);
    try {
      const response = await fetch('/api/wandbox/compile.json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          compiler: language.compiler,
          // Wandbox uses prog.java as filename for Java — public class must match.
          code: language.id === 'java'
            ? file.content.replace(/\bpublic\s+(class|interface|enum|record)\b/g, '$1')
            : file.content,
          save: false
        })
      });

      const data = await response.json();

      if (response.status !== 200 || data.error) {
        return { output: '', errorMsg: data.error || 'API returned an error.' };
      }

      let outText = '';
      if (data.compiler_message || data.compiler_error) {
        outText += `--- Compiler Output ---\n${data.compiler_message || data.compiler_error}\n`;
      }
      if (data.program_message || data.program_output) {
        outText += `--- Execution Output ---\n${data.program_message || data.program_output || ''}`;
      }
      if (data.status !== '0') {
        outText = `Program exited with code ${data.status}\n\n${outText}`;
      }

      return { output: outText.trim() || 'Program executed successfully with no output.', errorMsg: '' };
    } catch {
      return { output: '', errorMsg: 'Network error: Could not reach execution server.' };
    }
  };

  const runFile = async (fileId) => {
    if (runningRef.current) return;
    const file = filesRef.current.find((item) => item.id === fileId);
    if (!file) return;

    runningRef.current = true;
    setRunningId(file.id);
    updateFile(file.id, { output: 'Compiling and running...', errorMsg: '' });

    const result = await compileFile(file);
    updateFile(file.id, result);

    runningRef.current = false;
    setRunningId(null);
  };

  // Compile every open tab in order; each tab keeps its own output.
  const runAll = async () => {
    if (runningRef.current) return;
    const queue = filesRef.current.slice();
    if (!queue.length) return;

    runningRef.current = true;
    setRunningAll(true);

    for (const file of queue) {
      setRunningId(file.id);
      updateFile(file.id, { output: 'Compiling and running...', errorMsg: '' });
      const result = await compileFile(file);
      updateFile(file.id, result);
    }

    runningRef.current = false;
    setRunningId(null);
    setRunningAll(false);
  };

  runRef.current = () => activeFile && runFile(activeFile.id);

  const addFile = () => {
    const languageId = activeFile?.languageId || getInitialLanguage().id;
    const name = uniqueName(files, 'program', extensionForLanguage(languageId));
    const file = createFile({ languageId, name });
    setFiles((prev) => [...prev, file]);
    setActiveId(file.id);
  };

  const closeFile = (id) => {
    if (files.length === 1) {
      const replacement = createFile({ languageId: activeFile?.languageId });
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

  const handleLanguageChange = (event) => {
    if (!activeFile) return;
    const language = languageById(event.target.value);
    updateFile(activeFile.id, {
      languageId: language.id,
      name: renameForLanguage(activeFile.name, language.id),
      output: '',
      errorMsg: '',
    });
    try { localStorage.setItem(STORAGE_KEY, language.id); } catch { /* ignore */ }
  };

  const copyCode = () => {
    if (!activeFile) return;
    navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleImport = (content, file) => {
    if (!activeFile) return;
    const patch = { content, output: '', errorMsg: '' };
    if (file?.name) {
      const detected = languageFromFilename(file.name);
      const matched = LANGUAGES.find((lang) => lang.id === detected);
      patch.name = file.name;
      if (matched) patch.languageId = matched.id;
    }
    updateFile(activeFile.id, patch);
  };

  const handleImportMultiple = async (event) => {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selected.length) return;

    const imported = await Promise.all(selected.map(async (file) => {
      const detected = languageFromFilename(file.name);
      const matched = LANGUAGES.find((lang) => lang.id === detected);
      const languageId = matched?.id || activeFile?.languageId || 'python';
      return createFile({
        name: file.name,
        languageId,
        content: await readFileAsText(file),
      });
    }));

    setFiles((prev) => [...prev, ...imported]);
    setActiveId(imported[imported.length - 1].id);
  };

  const getExport = () => (activeFile ? {
    content: activeFile.content,
    filename: ensureExtension(activeFile.name || 'program', activeFile.languageId),
  } : null);

  const saveOutput = () => {
    if (!activeFile?.output) return;
    downloadText(`${activeFile.name.replace(/\.[^.]+$/, '')}-output.txt`, activeFile.output);
  };

  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      if (!runningRef.current) runRef.current();
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Space, () => {
      editor.trigger('keyboard', 'editor.action.triggerSuggest', {});
    });
  };

  const monacoLanguage = activeFile?.languageId === 'c' || activeFile?.languageId === 'cpp'
    ? 'cpp'
    : activeFile?.languageId || 'plaintext';

  const resources = [
    { title: 'Wandbox API Documentation', url: 'https://github.com/melpon/wandbox/blob/master/kennel/API.rst' },
    { title: 'Wandbox Main Site', url: 'https://wandbox.org/' }
  ];

  return (
    <div className="tool-page h-full flex flex-col overflow-y-auto">
      <header className="tool-header">
        <div>
          <h2>Multi-Language Remote Runner</h2>
          <p>Compile and run multiple files in isolated containers via the public Wandbox API.</p>
          <p className="text-xs text-[var(--text-muted)] mt-2">Shortcut: Ctrl/Cmd + Enter runs the active file. Use + to add tabs and run each file separately.</p>
        </div>
        <div className="flex gap-2 items-center relative z-20 flex-wrap">
          <CustomSelect
            value={activeFile?.languageId || 'python'}
            onChange={handleLanguageChange}
            disabled={busy}
            options={LANGUAGES.map(lang => ({ value: lang.id, label: `${lang.name} (v${lang.version})` }))}
          />
          <FileActions onImport={handleImport} getExport={getExport} importLabel="Open" exportLabel="Save" />
          {activeFile?.output && (
            <button className="secondary-button flex items-center gap-2" onClick={saveOutput}>
              Save Output
            </button>
          )}
          <button
            className={`secondary-button flex items-center gap-2${runningAll ? ' loading' : ''}`}
            onClick={runAll}
            disabled={busy}
            title="Compile and run every open file"
          >
            {runningAll ? <Loader2 size={16} className="animate-spin" /> : <FastForward size={16} />}
            {runningAll ? 'Running All...' : 'Run All'}
          </button>
          <button
            className={`primary-button run-button flex items-center gap-2 min-w-[120px] justify-center${runningId === activeFile?.id ? ' loading' : ''}`}
            onClick={() => activeFile && runFile(activeFile.id)}
            disabled={busy}
          >
            {runningId === activeFile?.id ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} fill="currentColor" />}
            {runningId === activeFile?.id ? 'Running...' : 'Run File'}
          </button>
        </div>
      </header>

      {activeFile?.errorMsg && (
        <div className="bg-red-900/20 border border-red-500/30 text-red-500 px-4 py-3 rounded-md text-sm mb-4">
          <strong>Execution Engine Error:</strong> {activeFile.errorMsg}
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-[500px]">
        {/* Editor Panel */}
        <div className="flex-[3] glass-panel rounded-xl overflow-hidden flex flex-col shadow border-[var(--border-light)]">
          <FileTabs
            files={files}
            activeId={activeFile?.id}
            onSelect={setActiveId}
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
              placeholder={`program.${extensionForLanguage(activeFile?.languageId || 'python')}`}
              title="Rename the active file"
              spellCheck={false}
            />
            <span className="file-count">
              {files.length} {files.length === 1 ? 'file' : 'files'} · {activeLanguage.name}
            </span>
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".py,.js,.mjs,.cjs,.ts,.java,.cpp,.cc,.c,.cs,.go,.rs,.php,.rb,.txt"
                multiple
                onChange={handleImportMultiple}
                style={{ display: 'none' }}
              />
              <button
                className="secondary-button flex items-center gap-1.5"
                onClick={() => fileInputRef.current?.click()}
                title="Import one or more files as tabs"
              >
                <Upload size={14} />
                Import Files
              </button>
              <button
                onClick={copyCode}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px',
                  fontSize: '0.75rem', fontWeight: '500',
                  color: copied ? 'var(--accent-success)' : 'var(--text-muted)',
                  padding: '4px 8px', borderRadius: '4px',
                  background: 'transparent', border: 'none', cursor: 'pointer',
                  transition: 'color 0.2s'
                }}
                title="Copy the active file to the clipboard"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="monaco-editor-wrapper py-2">
            <Editor
              height="100%"
              path={`file:///${activeFile?.id || 'program'}`}
              language={monacoLanguage}
              beforeMount={defineDevMintThemes}
              theme={getDevMintMonacoTheme(theme)}
              value={activeFile?.content || ''}
              onChange={(value) => activeFile && updateFile(activeFile.id, { content: value || '' })}
              onMount={handleEditorDidMount}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                fontFamily: 'var(--font-mono)',
                padding: { top: 16 },
                scrollBeyondLastLine: false,
                wordWrap: 'on',
                smoothScrolling: true,
                cursorBlinking: 'smooth',
                renderLineHighlight: 'all',
                fixedOverflowWidgets: false,
                scrollbar: {
                  alwaysConsumeMouseWheel: false
                }
              }}
            />
          </div>
        </div>

        {/* Terminal Panel */}
        <div className="flex-[2] glass-panel rounded-xl overflow-hidden flex flex-col shadow border-[var(--border-light)] bg-black">
          <div className="panel-header flex items-center gap-2 text-[var(--text-secondary)] bg-[#111111] border-b border-[#222222]">
            <TermIcon size={14} />
            <span>Terminal Output — {activeFile?.name || 'file'}</span>
          </div>
          <div className="flex-1 p-4 font-mono text-sm overflow-y-auto custom-scrollbar text-[#f4f4f5] whitespace-pre-wrap selection:bg-[#3b82f6] selection:text-white">
            {activeFile?.output ? activeFile.output : <span className="opacity-40 italic">Waiting for execution...</span>}
          </div>
        </div>
      </div>

      <ResourceLinks links={resources} />
    </div>
  );
}
