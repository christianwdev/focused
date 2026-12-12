import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';

import type { TaskItem } from '../../../shared/types';
import { MoveTask } from '../MoveTask';

interface EditorFooterProps {
  task: TaskItem;
  savedLabel: 'idle' | 'saving' | 'saved';
  confirmDelete: boolean;
  onReorder: (dir: 'up' | 'down') => Promise<void>;
  onRequestDelete: () => void;
  onConfirmDelete: () => Promise<void>;
  onDone: () => void;
  onMoved: () => void;
}

export function EditorFooter({
  task,
  savedLabel,
  confirmDelete,
  onReorder,
  onRequestDelete,
  onConfirmDelete,
  onDone,
  onMoved,
}: EditorFooterProps) {
  return (
    <div className="editor-footer">
      <div className="editor-footer-group">
        <button
          type="button"
          className="icon-btn mini-win-btn"
          onClick={() => onReorder('up')}
          title="Move task up"
        >
          <ArrowUp size={12} />
        </button>

        <button
          type="button"
          className="icon-btn mini-win-btn"
          onClick={() => onReorder('down')}
          title="Move task down"
        >
          <ArrowDown size={12} />
        </button>

        {savedLabel === 'saved' && <span className="editor-saved-hint">Saved</span>}
      </div>

      <div className="editor-footer-actions">
        {!confirmDelete && <MoveTask task={task} onMoved={onMoved} />}
        {confirmDelete ? (
          <button type="button" className="btn btn-sm btn-danger" onClick={onConfirmDelete}>
            Confirm delete
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn danger mini-win-btn"
            onClick={onRequestDelete}
            title="Delete task"
          >
            <Trash2 size={12} />
          </button>
        )}

        <button type="button" className="btn btn-sm btn-primary" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
