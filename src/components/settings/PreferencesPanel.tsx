import { FolderOpen, Power } from 'lucide-react';
import type { AppSettings } from '../../../shared/types';
import { UpdatesPanel } from './UpdatesPanel';
import { AgentApiPanel } from './AgentApiPanel';

const GOAL_PRESETS = [120, 180, 240, 360, 480] as const;

interface PreferencesPanelProps {
  settings: AppSettings;
  strictLockActive: boolean;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
  onOpenDataFolder: () => Promise<void>;
  onQuit: () => Promise<void>;
}

export function PreferencesPanel({
  settings,
  strictLockActive,
  onUpdate,
  onOpenDataFolder,
  onQuit,
}: PreferencesPanelProps) {
  const goalHours = Math.round((settings.dailyGoalMinutes / 60) * 10) / 10;

  return (
    <div className="prefs-panel">
      <div className="prefs-section">
        <div className="prefs-section-label">Window</div>
        <div className="surface-group">
          <div className="prefs-row">
            <div>
              <div className="prefs-row-title">Always on top</div>
              <div className="prefs-row-sub">Keep Focused floating above other windows</div>
            </div>
            <button
              type="button"
              aria-pressed={settings.alwaysOnTop}
              aria-label="Toggle Pin Always on Top"
              className={`toggle ${settings.alwaysOnTop ? 'on' : ''}`}
              onClick={() => onUpdate({ alwaysOnTop: !settings.alwaysOnTop })}
            />
          </div>

          <div className="prefs-row">
            <div>
              <div className="prefs-row-title">Launch at login</div>
              <div className="prefs-row-sub">Auto-open when signing into your desktop</div>
            </div>
            <button
              type="button"
              aria-pressed={settings.launchOnStartup}
              aria-label="Toggle Launch on Startup"
              className={`toggle ${settings.launchOnStartup ? 'on' : ''}`}
              onClick={() => onUpdate({ launchOnStartup: !settings.launchOnStartup })}
            />
          </div>

          <div className="prefs-row prefs-row-stack">
            <div className="row-between prefs-row-head">
              <span className="prefs-row-title">Window opacity</span>
              <span className="tabular prefs-opacity-badge">
                {Math.round(settings.opacity * 100)}%
              </span>
            </div>
            <input
              className="prefs-range"
              aria-label="Window Opacity"
              type="range"
              min={75}
              max={100}
              value={Math.round(settings.opacity * 100)}
              onChange={e => onUpdate({ opacity: Number(e.target.value) / 100 })}
            />
          </div>
        </div>
      </div>

      <div className="prefs-section">
        <div className="row-between">
          <span className="prefs-section-label">Daily focus goal</span>
          <span className="tabular prefs-goal-val">{goalHours}h / day</span>
        </div>
        <div className="prefs-goal-grid">
          {GOAL_PRESETS.map(mins => (
            <button
              key={mins}
              type="button"
              className={`prefs-goal-pill ${settings.dailyGoalMinutes === mins ? 'active' : ''}`}
              onClick={() => onUpdate({ dailyGoalMinutes: mins })}
            >
              {mins / 60}h
            </button>
          ))}
        </div>
      </div>

      <AgentApiPanel />
      <UpdatesPanel />

      <div className="prefs-shortcuts">
        <div className="prefs-section-label">Keyboard shortcuts</div>
        <div className="prefs-shortcut-item">
          <span className="kbd-group">
            <kbd>Ctrl</kbd>
            <kbd>Shift</kbd>
            <kbd>K</kbd>
          </span>
          <span>Toggle Focused</span>
        </div>
        <div className="prefs-shortcut-item">
          <span className="kbd-group">
            <kbd>Ctrl</kbd>
            <kbd>N</kbd>
          </span>
          <span>New task</span>
        </div>
      </div>

      <div className="prefs-footer">
        <button type="button" className="btn btn-sm" onClick={onOpenDataFolder}>
          <FolderOpen size={12} />
          Data Folder
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger-soft"
          onClick={onQuit}
          disabled={strictLockActive}
          title={strictLockActive ? 'Locked during Strict Lockdown' : 'Quit Focused completely'}
        >
          <Power size={12} />
          Quit Focused
        </button>
      </div>
    </div>
  );
}
