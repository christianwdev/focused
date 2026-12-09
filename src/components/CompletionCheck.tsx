import type React from 'react';
import { Check } from 'lucide-react';

const SPARK_ANGLES = [0, 60, 120, 180, 240, 300] as const;

type SparkStyle = React.CSSProperties & { '--a': string };

interface CompletionCheckProps {
  checked?: boolean;
  completing: boolean;
  size?: 'default' | 'compact';
  title: string;
  onClick: () => void;
}

function getRingClass(completing: boolean, checked: boolean): string {
  if (completing) return 'completing';
  if (checked) return 'checked';
  return '';
}

export const CompletionCheck: React.FC<CompletionCheckProps> = ({
  checked = false,
  completing,
  size = 'default',
  title,
  onClick,
}) => {
  const isCompact = size === 'compact';
  const ringClass = getRingClass(completing, checked);
  const wrapStyle: React.CSSProperties | undefined = isCompact
    ? { width: 14, height: 14, marginTop: 0 }
    : undefined;

  return (
    <div className="check-wrap" style={wrapStyle}>
      <button
        type="button"
        className={`check-ring ${isCompact ? 'queue-check' : ''} ${ringClass}`}
        onClick={onClick}
        title={title}
      >
        {(checked || completing) && <Check size={isCompact ? 9 : 10} strokeWidth={3} />}
      </button>

      {completing && (
        <>
          <span className="check-ripple" />
          {SPARK_ANGLES.map(deg => {
            const sparkStyle: SparkStyle = { '--a': `${String(deg)}deg` };
            return <span key={deg} className="check-spark" style={sparkStyle} />;
          })}
        </>
      )}
    </div>
  );
};
