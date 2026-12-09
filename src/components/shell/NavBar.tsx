import type React from 'react';
import { CheckSquare, Clock, Shield } from 'lucide-react';

export type NavTab = 'tasks' | 'focus' | 'guard';

interface NavBarProps {
  tab: NavTab;
  remainingTasksCount: number;
  running: boolean;
  locked: boolean;
  activeGuardsCount: number;
  onSelectTab: (tab: NavTab) => void;
}

function getGliderAccent(tab: NavTab): string {
  if (tab === 'focus') return 'mint';
  if (tab === 'guard') return 'crimson';
  return '';
}

function getGliderOffset(tab: NavTab): number {
  if (tab === 'focus') return 100;
  if (tab === 'guard') return 200;
  return 0;
}

export const NavBar: React.FC<NavBarProps> = ({
  tab,
  remainingTasksCount,
  running,
  locked,
  activeGuardsCount,
  onSelectTab,
}) => {
  return (
    <div className="nav-bar">
      <button
        type="button"
        className={`nav-item ${tab === 'tasks' ? 'active' : ''}`}
        onClick={() => onSelectTab('tasks')}
      >
        <CheckSquare size={12} />
        Tasks
        <span className="nav-pill">{remainingTasksCount}</span>
      </button>

      <button
        type="button"
        className={`nav-item ${tab === 'focus' ? 'active' : ''}`}
        onClick={() => onSelectTab('focus')}
      >
        <Clock size={12} />
        Focus
        {running && <span className="nav-pill mint">ON</span>}
      </button>

      <button
        type="button"
        className={`nav-item ${tab === 'guard' ? 'active' : ''}`}
        onClick={() => onSelectTab('guard')}
      >
        <Shield size={12} />
        Guard
        <span className={`nav-pill ${locked ? 'crimson' : ''}`}>
          {locked ? 'LOCK' : activeGuardsCount}
        </span>
      </button>

      <div
        className={`nav-glider ${getGliderAccent(tab)}`}
        style={{ transform: `translateX(${String(getGliderOffset(tab))}%)` }}
      >
        <div className="nav-glider-inner" />
      </div>
    </div>
  );
};
