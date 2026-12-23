import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import ResourceLinks from '../components/ResourceLinks';
import CustomSelect from '../components/CustomSelect';
import FileActions from '../components/FileActions';
import { LANGUAGES } from '../utils/constants';
import { ensureExtension, languageFromFilename } from '../utils/fileUtils';
import { useTheme } from '../contexts/ThemeContext';
import { defineDevMintThemes, getDevMintMonacoTheme } from '../utils/monacoTheme';
import './ToolPage.css';

export default function MultiLangEditor() {
  const { theme } = useTheme();
  const location = useLocation();

  const [language, setLanguage] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const langParam = params.get('lang');
    if (langParam) {
      const found = LANGUAGES.find(l => l.id === langParam.toLowerCase());
      if (found) return found.id;
    }
    return LANGUAGES[0].id;
  });

  const [code, setCode] = useState('// Select a language and start typing...\n');

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const langParam = params.get('lang');
    if (langParam) {
      const found = LANGUAGES.find(l => l.id === langParam.toLowerCase());
      if (found && found.id !== language) {
        setLanguage(found.id);
      }
    }
  }, [location.search, language]);

  const handleImport = (content, file) => {
    setCode(content);
    const detected = languageFromFilename(file?.name);
    if (detected !== 'plaintext') setLanguage(detected);
  };

  const getExport = () => ({
    content: code,
    filename: ensureExtension('editor', language),
  });

  const resources = [
    { title: "Monaco Editor Supported Languages", url: "https://github.com/microsoft/monaco-editor#documentation" }
  ];

  return (
    <div className="tool-page h-full flex flex-col overflow-y-auto">
      <header className="tool-header">
        <div>
          <h2>Multi-Language Syntax Highlighter</h2>
          <p>Read and write code with full syntax highlighting for 15+ programming languages.</p>
        </div>
        <div className="flex gap-2 relative z-20">
          <CustomSelect
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            options={LANGUAGES.map(lang => ({ value: lang.id, label: lang.name }))}
          />
          <FileActions onImport={handleImport} getExport={getExport} />
        </div>
      </header>

      <div className="monaco-editor-wrapper glass-panel rounded-xl">
        <Editor
          height="100%"
          language={language}
          beforeMount={defineDevMintThemes}
          theme={getDevMintMonacoTheme(theme)}
          value={code}
          onChange={(val) => setCode(val || '')}
          options={{
            minimap: { enabled: true },
            fontSize: 14,
            fontFamily: 'var(--font-mono)',
            padding: { top: 16 },
            scrollBeyondLastLine: false,
            wordWrap: 'on',
            smoothScrolling: true,
            cursorBlinking: 'smooth',
            fixedOverflowWidgets: false,
            scrollbar: {
              alwaysConsumeMouseWheel: false
            }
          }}
        />
      </div>

      <ResourceLinks links={resources} />
    </div>
  );
}
