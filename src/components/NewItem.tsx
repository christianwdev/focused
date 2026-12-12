import { useState } from 'react';
import { Plus } from 'lucide-react';

export function NewItem({
  label,
  maxLength,
  onAdd,
  existing = [],
  onCancel,
}: {
  label: string;
  maxLength: number;
  onAdd: (name: string) => Promise<void>;
  existing?: string[];
  onCancel?: () => void;
}) {
  const [value, setValue] = useState('');
  const name = value.trim();

  const duplicate =
    name.length > 0 && existing.some(item => item.toLowerCase() === name.toLowerCase());

  return (
    <form
      className="board-add"
      onSubmit={async e => {
        e.preventDefault();

        if (!name || duplicate) return;
        await onAdd(name);
        setValue('');
      }}
    >
      <input
        className="text-input"
        aria-label={label}
        onKeyDown={e => {
          if (onCancel && e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        placeholder={label}
        maxLength={maxLength}
        value={value}
        onChange={e => setValue(e.target.value)}
      />
      <button
        type="submit"
        className="btn btn-sm"
        aria-label={'Add ' + label}
        disabled={!name || duplicate}
      >
        <Plus size={14} />
      </button>
      {duplicate && <span role="status">Name already in use</span>}
    </form>
  );
}
