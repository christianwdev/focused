import type React from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { SubStep } from '../../utils/taskNotes';

interface EditorStepsSectionProps {
  steps: SubStep[];
  newStepText: string;
  onNewStepChange: (val: string) => void;
  onAddStep: (e: React.FormEvent) => void;
  onToggleStep: (index: number) => void;
  onRemoveStep: (index: number) => void;
}

export const EditorStepsSection: React.FC<EditorStepsSectionProps> = ({
  steps,
  newStepText,
  onNewStepChange,
  onAddStep,
  onToggleStep,
  onRemoveStep,
}) => {
  const doneSteps = steps.filter(s => s.done).length;

  return (
    <div className="editor-steps-section">
      {steps.length > 0 && (
        <div className="editor-steps-header">
          <span>Steps</span>
          <span className="tabular">
            {doneSteps}/{steps.length}
          </span>
        </div>
      )}

      {steps.map((step, idx) => (
        <div
          key={`${String(idx)}-${step.text}`}
          className={`substep-row ${step.done ? 'done' : ''}`}
        >
          <button
            type="button"
            className={`substep-check ${step.done ? 'checked' : ''}`}
            onClick={() => onToggleStep(idx)}
          >
            {step.done && <Check size={8} strokeWidth={3.2} />}
          </button>
          <span className="substep-text" onClick={() => onToggleStep(idx)}>
            {step.text}
          </span>
          <button
            type="button"
            className="substep-del"
            onClick={() => onRemoveStep(idx)}
            title="Remove step"
          >
            <X size={11} />
          </button>
        </div>
      ))}

      <form className="substep-add-form" onSubmit={onAddStep}>
        <Plus size={12} color="#555b68" />
        <input
          className="substep-add-input"
          placeholder="Add a sub-step..."
          value={newStepText}
          onChange={e => onNewStepChange(e.target.value)}
        />
      </form>
    </div>
  );
};
