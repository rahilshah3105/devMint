import { useRef } from 'react';
import { Download, Image as ImageIcon, Upload } from 'lucide-react';
import { CODE_FILE_EXTENSIONS, downloadText, readFileAsDataUrl, readFileAsText } from '../utils/fileUtils';

/**
 * Reusable Import / Save / Image control group for DevMint tools.
 *
 * Props:
 * - onImport(content, file): called after a text file is read
 * - getExport(): must return { content, filename, mime? } for the download
 * - onImageImport(dataUrl, file): optional, enables the image attachment button
 * - importLabel / exportLabel / imageLabel: optional button labels
 * - accept: optional override for the text-file accept list
 */
export default function FileActions({
  onImport,
  getExport,
  onImageImport,
  importLabel = 'Import',
  exportLabel = 'Save',
  imageLabel = 'Image',
  accept = CODE_FILE_EXTENSIONS.join(','),
  className = '',
}) {
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const content = await readFileAsText(file);
      onImport?.(content, file);
    } catch (error) {
      console.error('File import failed:', error);
    }
  };

  const handleImageChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      onImageImport?.(dataUrl, file);
    } catch (error) {
      console.error('Image import failed:', error);
    }
  };

  const handleExport = () => {
    const payload = getExport?.();
    if (!payload) return;
    downloadText(payload.filename, payload.content, payload.mime);
  };

  return (
    <div className={`flex items-center gap-2 ${className}`.trim()}>
      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />
      {onImageImport && (
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageChange}
          style={{ display: 'none' }}
        />
      )}

      {onImport && (
        <button
          type="button"
          className="secondary-button flex items-center gap-2"
          onClick={() => fileInputRef.current?.click()}
          title="Import a file from your computer"
        >
          <Upload size={16} />
          {importLabel}
        </button>
      )}

      {getExport && (
        <button
          type="button"
          className="secondary-button flex items-center gap-2"
          onClick={handleExport}
          title="Download the current content as a file"
        >
          <Download size={16} />
          {exportLabel}
        </button>
      )}

      {onImageImport && (
        <button
          type="button"
          className="secondary-button flex items-center gap-2"
          onClick={() => imageInputRef.current?.click()}
          title="Attach an image"
        >
          <ImageIcon size={16} />
          {imageLabel}
        </button>
      )}
    </div>
  );
}
