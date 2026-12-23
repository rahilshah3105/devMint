export const DEVMINT_DARK_THEME = 'devmint-midnight';
export const DEVMINT_LIGHT_THEME = 'devmint-light';

export function defineDevMintThemes(monaco) {
  if (!monaco?.editor) return;

  monaco.editor.defineTheme(DEVMINT_DARK_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#0c1220',
      'editorGutter.background': '#0c1220',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.lineHighlightBackground': '#111829',
      'editor.selectionBackground': '#1e293b',
      'editor.inactiveSelectionBackground': '#172036',
      'editorWidget.background': '#111829',
      'editorSuggestWidget.background': '#111829',
      'editorHoverWidget.background': '#111829',
      'minimap.background': '#0c1220',
      'scrollbarSlider.background': '#33415580',
      'scrollbarSlider.hoverBackground': '#475569aa',
      'diffEditor.insertedTextBackground': '#10b98122',
      'diffEditor.removedTextBackground': '#ef444422',
    },
  });

  monaco.editor.defineTheme(DEVMINT_LIGHT_THEME, {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editorGutter.background': '#f8fafc',
      'editorLineNumber.foreground': '#64748b',
      'editorLineNumber.activeForeground': '#0f172a',
      'editor.lineHighlightBackground': '#f1f5f9',
      'editor.selectionBackground': '#dbeafe',
      'editorWidget.background': '#ffffff',
      'editorSuggestWidget.background': '#ffffff',
      'editorHoverWidget.background': '#ffffff',
      'minimap.background': '#f8fafc',
      'diffEditor.insertedTextBackground': '#10b9811e',
      'diffEditor.removedTextBackground': '#ef44441e',
    },
  });
}

export function getDevMintMonacoTheme(theme) {
  return theme === 'dark' ? DEVMINT_DARK_THEME : DEVMINT_LIGHT_THEME;
}
