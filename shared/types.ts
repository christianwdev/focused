export interface TaskItem {
  id: string;
  title: string;
  tag: string;
  notes: string;
  completed: boolean;
  completedAt: string | null;
  pinned: boolean;
  daily?: boolean | undefined;
  totalSeconds: number;
  createdAt: string;
  order: number;
}

interface WorkSession {
  id: string;
  taskId: string | null;
  taskTitle: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  mode: 'stopwatch' | 'focus';
}

interface DailyStat {
  date: string; // YYYY-MM-DD
  workedSeconds: number;
  sessionsCount: number;
  blockedAttempts: number;
  tasksCompleted: number;
}

export interface TimerState {
  running: boolean;
  mode: 'stopwatch' | 'focus';
  activeTaskId: string | null;
  elapsedSeconds: number;
  targetSeconds: number;
  sessionStartedAt: string | null;
  autoLockGuard: boolean;
}

export interface GuardedApp {
  id: string;
  name: string;
  processName: string; // normalized lowercase ending in .exe
  extraProcesses?: string[] | undefined;
  skipIfRunning?: string[] | undefined;
  safeNote?: string | undefined;
  dailyLimitMinutes: number | null; // null = focus/lockdown only, 0 = always blocked, >0 = daily cap
  usedSecondsToday: number;
  enabled: boolean;
  blockDuringFocus: boolean;
  isRunningNow: boolean;
  lastBlockedAt: string | null;
}

export interface GuardedSite {
  id: string;
  name: string;
  domains: string[]; // e.g. ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com']
  titleKeywords: string[]; // matched against active browser window title
  enabled: boolean;
  blockDuringFocus: boolean;
  alwaysBlock: boolean;
  lastBlockedAt: string | null;
}

interface LockdownState {
  active: boolean;
  endsAt: string | null;
  strictMode: boolean;
  durationMinutes: number;
}

interface BlockEvent {
  id: string;
  appName: string;
  processName: string;
  reason: string;
  timestamp: string;
  kind?: 'app' | 'site' | undefined;
}

export type ViewMode = 'full' | 'pill' | 'notch';
export type CornerAnchor = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface AppSettings {
  alwaysOnTop: boolean;
  opacity: number;
  compactMode: boolean;
  viewMode?: ViewMode | undefined;
  launchOnStartup: boolean;
  dailyGoalMinutes: number;
  hostsBlockingSynced: boolean;
  windowBounds?: { x: number; y: number; width: number; height: number } | undefined;
  compactPosition?: { x: number; y: number } | undefined;
  notchPosition?: { x: number; y: number } | undefined;
}

export interface RunningProcessInfo {
  processName: string;
  displayName: string;
  windowTitle: string;
}

export interface AppState {
  version: number;
  lastActiveDate: string;
  tasks: TaskItem[];
  sessions: WorkSession[];
  dailyStats: Record<string, DailyStat>;
  timer: TimerState;
  guardedApps: GuardedApp[];
  guardedSites: GuardedSite[];
  lockdown: LockdownState;
  settings: AppSettings;
  recentBlocks: BlockEvent[];
}

export interface SyncConfig {
  serverUrl: string;
  email: string | null;
  sessionToken: string | null;
  csrfToken: string | null;
  deviceId: string;
  revision: number;
  lastSyncedAt: string | null;
}

interface LockInAPI {
  getState: () => Promise<AppState>;
  onStateUpdate: (callback: (state: AppState) => void) => () => void;

  // Tasks
  addTask: (payload: {
    title: string;
    tag?: string;
    notes?: string;
    pinned?: boolean;
    daily?: boolean | undefined;
  }) => Promise<AppState>;
  updateTask: (
    id: string,
    patch: Partial<Pick<TaskItem, 'title' | 'tag' | 'notes' | 'completed' | 'pinned' | 'daily'>>,
  ) => Promise<AppState>;
  deleteTask: (id: string) => Promise<AppState>;
  reorderTask: (id: string, direction: 'up' | 'down') => Promise<AppState>;
  reorderTasksList: (orderedIds: string[]) => Promise<AppState>;

  // Timer
  startTimer: (payload?: {
    taskId?: string | null;
    mode?: 'stopwatch' | 'focus';
    targetMinutes?: number;
  }) => Promise<AppState>;
  pauseTimer: () => Promise<AppState>;
  stopAndLogTimer: () => Promise<AppState>;
  resetTimer: () => Promise<AppState>;
  setTimerConfig: (
    patch: Partial<Pick<TimerState, 'mode' | 'activeTaskId' | 'targetSeconds' | 'autoLockGuard'>>,
  ) => Promise<AppState>;

  // App Guard
  getRunningApps: () => Promise<RunningProcessInfo[]>;
  addGuardedApp: (payload: {
    name: string;
    processName: string;
    extraProcesses?: string[];
    skipIfRunning?: string[];
    safeNote?: string;
    dailyLimitMinutes: number | null;
    blockDuringFocus?: boolean;
  }) => Promise<{ ok: boolean; error?: string; state: AppState }>;
  updateGuardedApp: (
    id: string,
    patch: Partial<Pick<GuardedApp, 'name' | 'dailyLimitMinutes' | 'enabled' | 'blockDuringFocus'>>,
  ) => Promise<{ ok: boolean; error?: string; state: AppState }>;
  deleteGuardedApp: (id: string) => Promise<{ ok: boolean; error?: string; state: AppState }>;

  // Website Guard (X/Twitter, YouTube, custom)
  addGuardedSite: (payload: {
    name: string;
    domain: string;
    alwaysBlock?: boolean;
  }) => Promise<{ ok: boolean; error?: string; state: AppState }>;
  updateGuardedSite: (
    id: string,
    patch: Partial<Pick<GuardedSite, 'enabled' | 'blockDuringFocus' | 'alwaysBlock'>>,
  ) => Promise<{ ok: boolean; error?: string; state: AppState }>;
  deleteGuardedSite: (id: string) => Promise<{ ok: boolean; error?: string; state: AppState }>;
  syncHostsBlock: (
    mode: 'apply' | 'clear',
  ) => Promise<{ ok: boolean; message?: string; error?: string; state: AppState }>;

  // Lockdown
  startLockdown: (payload: { durationMinutes: number; strictMode: boolean }) => Promise<AppState>;
  stopLockdown: (payload?: {
    emergencyOverride?: boolean;
  }) => Promise<{ ok: boolean; error?: string; state: AppState }>;

  // Window & Settings
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppState>;
  toggleCompactMode: () => Promise<AppState>;
  setViewMode: (mode: ViewMode) => Promise<AppState>;
  setMiniExpanded: (expanded: boolean) => Promise<void>;
  getCorner?: () => Promise<CornerAnchor>;
  snapWindow: (anchor: 'top-center' | 'top-right' | 'bottom-right') => Promise<void>;
  minimizeToTray: () => Promise<void>;
  minimizeWindow: () => Promise<void>;
  quitApp: (force?: boolean) => Promise<{ ok: boolean; error?: string }>;
  openDataFolder: () => Promise<void>;

  getSyncConfig: () => Promise<SyncConfig>;
  setSyncConfig: (config: SyncConfig) => Promise<SyncConfig>;
  applySyncedState: (state: AppState) => Promise<AppState>;
}

declare global {
  interface Window {
    lockin: LockInAPI;
  }
}
