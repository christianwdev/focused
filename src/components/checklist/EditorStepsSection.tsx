import { StepText } from './StepText';
import type React from 'react';
import { Check, Plus, X } from 'lucide-react';
import { getSubstepKeys, type SubStep } from '../../utils/taskNotes';

interface EditorStepsSectionProps {
  steps: SubStep[];
  newStepText: string;
  onNewStepChange: (val: string) => void;
  onAddStep: (e: React.FormEvent) => void;
  onRename: (index: number, text: string) => void;
  onToggleStep: (index: number) => void;
  onRemoveStep: (index: number) => void;
}

export function EditorStepsSection({
  steps,
  newStepText,
  onNewStepChange,
  onAddStep,
  onRename,
  onToggleStep,
  onRemoveStep,
}: EditorStepsSectionProps) {
  const doneSteps = steps.filter(s => s.done).length;
  const stepKeys = getSubstepKeys(steps);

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
        <div key={stepKeys[idx]} className={`substep-row ${step.done ? 'done' : ''}`}>
          <button
            type="button"
            aria-label={step.done ? `Mark "${step.text}" incomplete` : `Complete "${step.text}"`}
            className={`substep-check ${step.done ? 'checked' : ''}`}
            onClick={() => onToggleStep(idx)}
          >
            {step.done && <Check size={8} strokeWidth={3.2} />}
          </button>
          <StepText
            className="substep-text"
            text={step.text}
            onRename={text => onRename(idx, text)}
          />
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
        <Plus size={12} color="var(--text-muted)" />
        <input
          className="substep-add-input"
          aria-label="Add a sub-step"
          placeholder="Add a sub-step..."
          value={newStepText}
          onChange={e => onNewStepChange(e.target.value)}
        />
      </form>
    </div>
  );
}
