import { GripVertical } from 'lucide-react';
import type { FloatingDragState } from '../../hooks/usePointerDrag';
import { getTagColor } from '../../utils/tags';

interface FloatingDragOverlayProps {
  drag: FloatingDragState;
}

export function FloatingDragOverlay({ drag }: FloatingDragOverlayProps) {
  return (
    <div
      className="floating-drag-card"
      style={{
        left: drag.x,
        top: drag.y,
        width: drag.width,
        transform: `scale(1.03) rotate(${drag.tilt.toFixed(2)}deg)`,
      }}
    >
      <span className="drag-grip drag-grip-floating">
        <GripVertical size={12} />
      </span>
      <span className="check-ring check-ring-flush" />
      <div className="floating-drag-body">
        <div className="task-name floating-drag-title">{drag.task.title}</div>
        {drag.task.tag && (
          <div className="project-dot-label floating-drag-tag">
            <span className="p-dot" style={{ background: getTagColor(drag.task.tag) }} />
            <span className="tag-text">{drag.task.tag}</span>
          </div>
        )}
      </div>
    </div>
  );
}
