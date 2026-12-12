import { useState } from 'react';
import { ProjectBoard } from '../ProjectBoard';
import type React from 'react';
import { X } from 'lucide-react';
import type { AppState, TaskItem } from '../../../shared/types';
import { useFocused } from '../../context/FocusedContext';
import type { MorphState } from '../../hooks/useWindowMorph';
import { getTodayKey } from '../../utils/format';
import { getModeClass } from '../../utils/tasks';
import { SettingsModal } from '../SettingsModal';
import { FocusStrip } from './FocusStrip';
import { MorphMiniPreview } from './MorphMiniPreview';
import { NavBar, type NavTab } from './NavBar';
import { TabContent } from './TabContent';
import { Titlebar } from './Titlebar';

function computeMorphLayout(morph: MorphState | null, modeClass: string) {
  if (!morph) {
    return {
      showCompactGeom: false,
      isBottomCorner: false,
      stageClass: 'hud-root-stage',
      cardClass: 'hud-root-card',
      cardStyle: undefined,
      fullLayerClass: 'hud-root-layer',
      shellStyle: undefined,
    };
  }

  const showCompactGeom =
    (morph.direction === 'to-compact' && morph.stage === 'animating') ||
    (morph.direction === 'to-full' && morph.stage === 'start');

  const isBottomCorner = morph.corner.startsWith('bottom');

  return {
    showCompactGeom,
    isBottomCorner,
    stageClass: `morph-stage corner-${morph.corner}`,
    cardClass: `morph-card ${showCompactGeom ? 'compact-geom' : 'full-geom'} ${modeClass} ${
      morph.stage === 'animating' ? 'is-animating' : ''
    }`,
    cardStyle: {
      width: showCompactGeom ? 336 : morph.fullW,
      height: showCompactGeom ? morph.compactH : morph.fullH,
      margin: showCompactGeom ? 4 : 0,
      borderRadius: 13,
    },
    fullLayerClass: `morph-layer morph-full-layer ${showCompactGeom ? 'is-hidden' : 'is-visible'} ${
      isBottomCorner ? 'from-bottom' : 'from-top'
    }`,
    shellStyle: {
      width: morph.fullW - 2,
      height: morph.fullH - 2,
      border: 'none',
      borderRadius: 0,
      boxShadow: 'none',
    },
  };
}

function computeHudMetrics(state: AppState, openTasks: TaskItem[]) {
  const todayWorked = state.dailyStats[getTodayKey()]?.workedSeconds ?? 0;

  const goalPct = Math.min(
    100,
    (todayWorked / Math.max(60, state.settings.dailyGoalMinutes * 60)) * 100,
  );

  const activeTask = openTasks.find(t => t.id === state.timer.activeTaskId) ?? null;

  const ribbonClock =
    state.timer.mode === 'focus'
      ? Math.max(0, state.timer.targetSeconds - state.timer.elapsedSeconds)
      : state.timer.elapsedSeconds;

  const activeGuardsCount =
    state.guardedApps.filter(a => a.enabled).length +
    state.guardedSites.filter(s => s.enabled).length;

  const miniProgressPct =
    state.timer.mode === 'focus' && state.timer.targetSeconds > 0
      ? Math.min(100, (state.timer.elapsedSeconds / state.timer.targetSeconds) * 100)
      : goalPct;

  return { todayWorked, goalPct, activeTask, ribbonClock, activeGuardsCount, miniProgressPct };
}

interface FullHudShellProps {
  tab: NavTab;
  settingsTab: 'account' | 'general' | null;
  focusMenuOpen: boolean;
  morph: MorphState | null;
  setTab: (tab: NavTab) => void;
  setSettingsTab: (tab: 'account' | 'general' | null) => void;
  setFocusMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function FullHudShell({
  tab,
  settingsTab,
  focusMenuOpen,
  morph,
  setTab,
  setSettingsTab,
  setFocusMenuOpen,
}: FullHudShellProps) {
  const {
    state,
    openTasks,
    actions,
    toast,
    clearToast,
    syncConfig,
    syncStatus,
    onToggleTimer,
    onSetViewMode,
  } = useFocused();

  const [board, setBoard] = useState(false);

  const changeBoard = async (open: boolean) => {
    setFocusMenuOpen(false);
    setBoard(await actions.setBoard(open));
  };

  if (board) return <ProjectBoard onExit={() => changeBoard(false)} />;
  const locked = state.lockdown.active;
  const running = state.timer.running;
  const modeClass = getModeClass(locked, running);
  const layout = computeMorphLayout(morph, modeClass);
  const m = computeHudMetrics(state, openTasks);

  return (
    <div className={layout.stageClass}>
      <div className={layout.cardClass} style={layout.cardStyle}>
        <div className={layout.fullLayerClass}>
          <div className={`app-shell ${modeClass}`} style={layout.shellStyle}>
            <Titlebar
              onBoard={() => changeBoard(true)}
              locked={locked}
              running={running}
              alwaysOnTop={state.settings.alwaysOnTop}
              syncConfig={syncConfig}
              syncStatus={syncStatus}
              onOpenAccount={() => setSettingsTab('account')}
              onOpenSettings={() => setSettingsTab('general')}
              onTogglePin={() =>
                actions.updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop })
              }
              onCompact={() => onSetViewMode('pill')}
              onMinimizeToTray={actions.minimizeToTray}
            />

            <FocusStrip
              openTasks={openTasks}
              activeTask={m.activeTask}
              running={running}
              ribbonClock={m.ribbonClock}
              workedSecondsToday={m.todayWorked}
              dailyGoalMinutes={state.settings.dailyGoalMinutes}
              goalPct={m.goalPct}
              menuOpen={focusMenuOpen}
              onToggleMenu={() => setFocusMenuOpen(v => !v)}
              onCloseMenu={() => setFocusMenuOpen(false)}
              onSelectTask={taskId => actions.setTimerConfig({ activeTaskId: taskId })}
              onToggleTimer={onToggleTimer}
            />

            <NavBar
              tab={tab}
              remainingTasksCount={openTasks.length}
              running={running}
              locked={locked}
              activeGuardsCount={m.activeGuardsCount}
              onSelectTab={setTab}
            />

            {toast && (
              <div className={`toast ${toast.kind}`}>
                <span>{toast.text}</span>
                <button type="button" aria-label="Dismiss notification" onClick={clearToast}>
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="content-area">
              <div key={tab} className="tab-stage">
                <TabContent tab={tab} />
              </div>
            </div>

            {settingsTab && (
              <SettingsModal initialTab={settingsTab} onClose={() => setSettingsTab(null)} />
            )}
          </div>
        </div>

        {morph && (
          <MorphMiniPreview
            activeTask={m.activeTask}
            running={running}
            locked={locked}
            ribbonClock={m.ribbonClock}
            upNextCount={Math.max(0, openTasks.length - (m.activeTask ? 1 : 0))}
            progressPct={m.miniProgressPct}
            visible={layout.showCompactGeom}
            fromBottom={layout.isBottomCorner}
          />
        )}
      </div>
    </div>
  );
}
