/**
 * Small helpers shared by every DevMint tool that lets the user
 * import or export files. All processing happens in the browser.
 */

export const CODE_FILE_EXTENSIONS = [
  '.txt', '.md', '.json', '.js', '.jsx', '.ts', '.tsx', '.py', '.java',
  '.c', '.cpp', '.cs', '.go', '.rs', '.php', '.rb', '.sql', '.html', '.css',
  '.scss', '.xml', '.yml', '.yaml', '.sh', '.env', '.log'
];

const LANGUAGE_BY_EXTENSION = {
  txt: 'plaintext',
  text: 'plaintext',
  md: 'markdown',
  json: 'json',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  go: 'go',
  rs: 'rust',
  php: 'php',
  rb: 'ruby',
  sql: 'sql',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  xml: 'xml',
  svg: 'xml',
  yml: 'yaml',
  yaml: 'yaml',
  sh: 'shell',
  bash: 'shell',
  env: 'plaintext',
  log: 'plaintext',
};

const EXTENSION_BY_LANGUAGE = {
  plaintext: 'txt',
  markdown: 'md',
  json: 'json',
  javascript: 'js',
  typescript: 'ts',
  python: 'py',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  csharp: 'cs',
  go: 'go',
  rust: 'rs',
  php: 'php',
  ruby: 'rb',
  sql: 'sql',
  html: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  xml: 'xml',
  yaml: 'yml',
  shell: 'sh',
};

export function getExtension(filename = '') {
  const parts = String(filename).toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

export function languageFromFilename(filename = '') {
  return LANGUAGE_BY_EXTENSION[getExtension(filename)] || 'plaintext';
}

export function extensionForLanguage(language = 'plaintext') {
  return EXTENSION_BY_LANGUAGE[language] || 'txt';
}

export function ensureExtension(filename, language) {
  if (!filename) return `download.${extensionForLanguage(language)}`;
  if (filename.includes('.')) return filename;
  return `${filename}.${extensionForLanguage(language)}`;
}

export function sanitizeFilename(filename = 'download.txt') {
  return String(filename).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'download.txt';
}

/** Trigger a browser download for a text blob. */
export function downloadText(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content ?? ''], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = sanitizeFilename(filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Revoke on the next frame so Safari has time to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

/** Read a File/Blob as UTF-8 text. */
export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read file'));
    reader.readAsText(file);
  });
}

/** Read a File/Blob as a data URL (used for image attachments). */
export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read image'));
    reader.readAsDataURL(file);
  });
}
