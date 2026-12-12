import { useState } from 'react';

interface Props {
  text: string;
  className: string;
  onRename: (value: string) => void;
}

export function StepText({ text, className, onRename }: Props) {
  const [editing, setEditing] = useState(false);

  if (!editing)
    return (
      <button type="button" className={className} onClick={() => setEditing(true)}>
        {text}
      </button>
    );

  return (
    <input
      className="step-rename"
      aria-label="Edit step"
      defaultValue={text}
      ref={focusStep}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;

        if (event.key === 'Escape') {
          event.stopPropagation();
          event.currentTarget.value = text;
        }

        if (event.key === 'Escape' || event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      onBlur={event => {
        const next = event.currentTarget.value.trim();
        setEditing(false);

        if (next && next !== text) onRename(next);
      }}
    />
  );
}

function focusStep(input: HTMLInputElement | null) {
  input?.focus();
}
