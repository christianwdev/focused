import { useState } from 'react';
import type { WorkspacePage } from '../LibraryTabs';
import { useWindowSize } from '../../hooks/useWindowSize';
import { ProjectBoard } from '../ProjectBoard';
import type React from 'react';
import { useActionMenu } from '../ActionMenu';
import { ProjectActions } from '../WorkspaceActions';
import { FileText, Folders, Pin, PinOff, Settings, X } from 'lucide-react';
import type { AppState } from '../../../shared/types';
import { useFocused } from '../../context/FocusedContext';
import type { MorphState } from '../../hooks/useWindowMorph';
import { getTodayKey } from '../../utils/format';
import { getModeClass } from '../../utils/tasks';
import { SettingsModal } from '../SettingsModal';
import { FocusSummary } from '../focus/FocusStatsSection';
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

function computeHudMetrics(state: AppState) {
  const todayWorked = state.dailyStats[getTodayKey()]?.workedSeconds ?? 0;

  const goalPct = Math.min(
    100,
    (todayWorked / Math.max(60, state.settings.dailyGoalMinutes * 60)) * 100,
  );

  const activeTask =
    state.tasks.find(t => !t.completed && t.id === state.timer.activeTaskId) ?? null;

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

function useWindowMenu(
  setPage: (page: WorkspacePage) => void,
  setSettingsTab: FullHudShellProps['setSettingsTab'],
) {
  const menu = useActionMenu();
  const { state, actions } = useFocused();

  return (e: React.MouseEvent) => {
    if (
      !(e.target instanceof Element) ||
      e.target.closest('input,textarea,select,[contenteditable],dialog,.overlay-backdrop')
    )
      return;
    const pinned = state.settings.alwaysOnTop;

    menu(e, [
      { label: 'Projects', icon: Folders, run: () => setPage('projects') },
      { label: 'Notes', icon: FileText, run: () => setPage('notes') },
      {
        label: pinned ? 'Unpin window' : 'Pin on top',
        icon: pinned ? PinOff : Pin,
        run: () => actions.updateSettings({ alwaysOnTop: !pinned }),
      },
      { label: 'Settings', icon: Settings, run: () => setSettingsTab('general') },
    ]);
  };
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

  const { maximized, expanded, toggleMaximize } = useWindowSize();
  const [page, setPage] = useState<WorkspacePage>('board');
  const onContextMenu = useWindowMenu(setPage, setSettingsTab);
  const locked = state.lockdown.active;
  const running = state.timer.running;
  const modeClass = getModeClass(locked, running);
  const layout = computeMorphLayout(morph, modeClass);
  const m = computeHudMetrics(state);

  const checklist = (
    <>
      {tab === 'focus' ? (
        <FocusSummary state={state} />
      ) : (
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
      )}
      <NavBar
        tab={tab}
        remainingTasksCount={openTasks.length}
        running={running}
        locked={locked}
        activeGuardsCount={m.activeGuardsCount}
        onSelectTab={setTab}
        onOpenLibrary={setPage}
      />
      <div className="content-area" key={tab}>
        <div className="tab-stage">
          <TabContent tab={tab} />
        </div>
      </div>
    </>
  );

  return (
    <div className={layout.stageClass} onContextMenu={onContextMenu}>
      <div className={layout.cardClass} style={layout.cardStyle}>
        <div className={layout.fullLayerClass}>
          <div
            className={`app-shell ${modeClass} ${maximized ? 'maximized' : ''}`}
            style={layout.shellStyle}
          >
            <Titlebar
              maximized={maximized}
              onMaximize={() => {
                setFocusMenuOpen(false);
                toggleMaximize();
              }}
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

            <ProjectActions onBoard={() => setPage('board')}>
              <ProjectBoard
                page={page}
                tab={tab}
                onTab={setTab}
                setPage={setPage}
                checklist={expanded ? null : checklist}
                settingsOpen={settingsTab !== null}
              />
            </ProjectActions>
            {toast && (
              <div className={`toast ${toast.kind}`}>
                <span>{toast.text}</span>
                <button type="button" aria-label="Dismiss notification" onClick={clearToast}>
                  <X size={13} />
                </button>
              </div>
            )}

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
            upNextCount={Math.max(0, openTasks.filter(t => t.id !== m.activeTask?.id).length)}
            progressPct={m.miniProgressPct}
            visible={layout.showCompactGeom}
            fromBottom={layout.isBottomCorner}
          />
        )}
      </div>
    </div>
  );
}
