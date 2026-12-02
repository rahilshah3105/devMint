import { FileCode2, Plus, X } from 'lucide-react';
import './FileTabs.css';

/**
 * VS Code style file tab bar shared by the runner tools.
 *
 * Props:
 * - files: [{ id, name, dirty? }]
 * - activeId: id of the active file
 * - onSelect(id), onAdd(), onClose(id)
 * - addLabel: tooltip for the + button
 */
export default function FileTabs({
  files = [],
  activeId,
  onSelect,
  onAdd,
  onClose,
  addLabel = 'New file',
}) {
  return (
    <div className="file-tabs-bar custom-scrollbar" role="tablist" aria-label="Open files">
      {files.map((file) => {
        const isActive = file.id === activeId;
        return (
          <div
            key={file.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            className={`file-tab${isActive ? ' active' : ''}${file.dirty ? ' dirty' : ''}`}
            title={file.name}
            onClick={() => onSelect?.(file.id)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect?.(file.id);
              }
            }}
            onAuxClick={(event) => {
              if (event.button === 1) {
                event.preventDefault();
                onClose?.(file.id);
              }
            }}
          >
            <FileCode2 size={14} className="file-tab-icon" />
            <span className="file-tab-name">{file.name}</span>
            {files.length > 1 && (
              <button
                type="button"
                className="file-tab-close"
                title={`Close ${file.name}`}
                aria-label={`Close ${file.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose?.(file.id);
                }}
              >
                <X size={12} />
              </button>
            )}
          </div>
        );
      })}
      <button type="button" className="file-tab-add" onClick={onAdd} title={addLabel} aria-label={addLabel}>
        <Plus size={16} />
      </button>
    </div>
  );
}
