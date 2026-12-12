export interface Project {
  id: string;
  name: string;
  lists: string[];
}

export type ProjectEdit =
  | { op: 'create' | 'addList'; name: string }
  | { op: 'select' | 'delete'; id: string }
  | { op: 'rename'; id: string; name: string }
  | { op: 'place'; task: string; tag: string; before: string | null }
  | { op: 'move'; task: string; project: string };

export interface TaskItem {
  projectId?: string;
  id: string;
  title: string;
  tag: string;
  notes: string;
  completed: boolean;
  completedAt: string | null;
  pinned: boolean;
  daily?: boolean | undefined;
  repeatDays?: number;
  totalSeconds: number;
  todaySeconds?: number;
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

interface TimerState {
  running: boolean;
  mode: 'stopwatch' | 'focus';
  activeTaskId: string | null;
  elapsedSeconds: number;
  targetSeconds: number;
  sessionStartedAt: string | null;
  autoLockGuard: boolean;
}

interface GuardedApp {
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

interface GuardedSite {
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

export type ViewMode = 'full' | 'pill';

export type MiniPlacement = 'down' | 'up';

export type CornerAnchor = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface AppSettings {
  alwaysOnTop: boolean;
  opacity: number;
  compactMode: boolean;
  viewMode?: ViewMode | undefined;
  launchOnStartup: boolean;
  dailyGoalMinutes: number;
  hostsBlockingSynced: boolean;
}

export interface RunningProcessInfo {
  processName: string;
  displayName: string;
  windowTitle: string;
}

export interface AppState {
  projects: Project[];
  selectedProjectId: string;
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

export type TaskPatch = Partial<
  Pick<TaskItem, 'title' | 'tag' | 'notes' | 'completed' | 'pinned' | 'daily' | 'repeatDays'>
>;

export type TimerConfigPatch = Partial<
  Pick<TimerState, 'mode' | 'activeTaskId' | 'targetSeconds' | 'autoLockGuard'>
>;

export interface AddGuardedAppPayload {
  name: string;
  processName: string;
  extraProcesses?: string[] | undefined;
  skipIfRunning?: string[] | undefined;
  safeNote?: string | undefined;
  dailyLimitMinutes: number | null;
  blockDuringFocus?: boolean | undefined;
}

export type GuardedAppPatch = Partial<
  Pick<GuardedApp, 'name' | 'dailyLimitMinutes' | 'enabled' | 'blockDuringFocus'>
>;

export type GuardedSitePatch = Partial<
  Pick<GuardedSite, 'enabled' | 'blockDuringFocus' | 'alwaysBlock'>
>;

interface GuardResult {
  ok: boolean;
  error?: string;
  state: AppState;
}

interface MiniDrawerSyncPayload {
  open: boolean;
  direction: MiniPlacement;
}

export type AgentApiAction =
  | 'status'
  | 'enable'
  | 'disable'
  | 'reveal'
  | 'rotate'
  | 'enablewrite'
  | 'disablewrite'
  | 'revealwrite'
  | 'rotatewrite';

export interface AgentApiStatus {
  writeEnabled?: boolean;
  writeToken?: string;
  endpoint: string | null;
  token?: string;
  error?: string;
}

export interface FocusedAPI {
  editProject: (edit: ProjectEdit) => Promise<AppState>;
  maximizeWindow: (maximized?: boolean) => Promise<boolean>;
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
  updateTask: (id: string, patch: TaskPatch) => Promise<AppState>;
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
  setTimerConfig: (patch: TimerConfigPatch) => Promise<AppState>;

  // App Guard
  getRunningApps: () => Promise<RunningProcessInfo[]>;
  addGuardedApp: (payload: AddGuardedAppPayload) => Promise<GuardResult>;
  updateGuardedApp: (id: string, patch: GuardedAppPatch) => Promise<GuardResult>;
  deleteGuardedApp: (id: string) => Promise<GuardResult>;

  // Website Guard
  addGuardedSite: (payload: {
    name: string;
    domain: string;
    alwaysBlock?: boolean;
  }) => Promise<GuardResult>;
  updateGuardedSite: (id: string, patch: GuardedSitePatch) => Promise<GuardResult>;
  deleteGuardedSite: (id: string) => Promise<GuardResult>;
  syncHostsBlock: (
    mode: 'apply' | 'clear',
  ) => Promise<{ ok: boolean; message?: string; error?: string; state: AppState }>;

  // Lockdown
  startLockdown: (payload: { durationMinutes: number; strictMode: boolean }) => Promise<AppState>;
  stopLockdown: (payload?: { emergencyOverride?: boolean }) => Promise<GuardResult>;

  // Window & Settings
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppState>;
  setViewMode: (mode: ViewMode) => Promise<AppState>;
  setMiniExpanded: (expanded: boolean) => Promise<MiniPlacement>;
  getMiniPlacement: () => Promise<MiniPlacement>;
  onMiniPlacement: (cb: (direction: MiniPlacement) => void) => () => void;
  onMiniDrawerState: (cb: (payload: MiniDrawerSyncPayload) => void) => () => void;
  minimizeToTray: () => Promise<void>;
  quitApp: (force?: boolean) => Promise<{ ok: boolean; error?: string }>;
  installUpdate: (version: string) => Promise<{ error: string }>;
  openDataFolder: () => Promise<void>;
  setEditingTask: (id: string) => Promise<void>;
  controlAgentApi: (action: AgentApiAction) => Promise<AgentApiStatus>;

  // Cloud Sync
  getSyncConfig: () => Promise<SyncConfig>;
  setSyncConfig: (config: SyncConfig) => Promise<SyncConfig>;
  applySyncedState: (state: AppState) => Promise<AppState>;
}

declare global {
  interface Window {
    lockin: FocusedAPI;
  }
}
