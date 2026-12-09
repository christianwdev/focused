import type React from 'react';
import { GripVertical } from 'lucide-react';
import type { FloatingDragState } from '../../hooks/usePointerDrag';
import { getTagColor } from '../../utils/tags';

interface FloatingDragOverlayProps {
  drag: FloatingDragState;
}

export const FloatingDragOverlay: React.FC<FloatingDragOverlayProps> = ({ drag }) => {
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
      <span className="drag-grip" style={{ opacity: 1, marginLeft: 0 }}>
        <GripVertical size={12} />
      </span>
      <span className="check-ring" style={{ marginTop: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          className="task-name"
          style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
        >
          {drag.task.title}
        </div>
        {drag.task.tag && (
          <div className="project-dot-label" style={{ fontSize: 10.5, marginTop: 2 }}>
            <span className="p-dot" style={{ background: getTagColor(drag.task.tag) }} />
            {drag.task.tag}
          </div>
        )}
      </div>
    </div>
  );
};
