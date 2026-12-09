import type { AddGuardedAppPayload, RunningProcessInfo } from '../../shared/types';
import { looksLikeWebsite } from './guardInput';

export type GuardPreset =
  | { kind: 'site'; name: string; domain: string }
  | {
      kind: 'app';
      name: string;
      processName: string;
      extraProcesses?: string[];
      skipIfRunning?: string[];
      safeNote?: string;
      limit: number;
    };

export const GUARD_PRESETS: GuardPreset[] = [
  { kind: 'site', name: 'X / Twitter', domain: 'x.com' },
  { kind: 'site', name: 'YouTube', domain: 'youtube.com' },
  { kind: 'site', name: 'Reddit', domain: 'reddit.com' },
  { kind: 'site', name: 'Instagram', domain: 'instagram.com' },
  { kind: 'site', name: 'TikTok', domain: 'tiktok.com' },
  {
    kind: 'app',
    name: 'Riot Client',
    processName: 'riotclientux.exe',
    extraProcesses: ['riotclientservices.exe', 'leagueclientux.exe', 'leagueclient.exe'],
    skipIfRunning: ['valorant-win64-shipping.exe', 'league of legends.exe'],
    safeNote: 'Safe launcher block — never touches Vanguard (vgc) and skips active matches.',
    limit: 30,
  },
  { kind: 'app', name: 'Discord', processName: 'discord.exe', limit: 45 },
  { kind: 'app', name: 'Steam', processName: 'steam.exe', limit: 30 },
  { kind: 'app', name: 'Spotify', processName: 'spotify.exe', limit: 60 },
];

export type GuardResolution =
  | { kind: 'site'; payload: { name: string; domain: string; alwaysBlock: boolean } }
  | { kind: 'app'; payload: AddGuardedAppPayload };

export function presetToResolution(preset: GuardPreset): GuardResolution {
  if (preset.kind === 'site') {
    return {
      kind: 'site',
      payload: { name: preset.name, domain: preset.domain, alwaysBlock: false },
    };
  }

  return {
    kind: 'app',
    payload: {
      name: preset.name,
      processName: preset.processName,
      extraProcesses: preset.extraProcesses,
      skipIfRunning: preset.skipIfRunning,
      safeNote: preset.safeNote,
      dailyLimitMinutes: preset.limit,
      blockDuringFocus: true,
    },
  };
}

export function resolveGuardQuery(raw: string, runningApps: RunningProcessInfo[]): GuardResolution {
  const lower = raw.toLowerCase();

  const preset = GUARD_PRESETS.find(p =>
    p.kind === 'site'
      ? p.name.toLowerCase() === lower || p.domain.toLowerCase() === lower
      : p.name.toLowerCase() === lower || p.processName.toLowerCase() === lower,
  );

  if (preset) return presetToResolution(preset);

  const running = runningApps.find(
    r => r.displayName.toLowerCase() === lower || r.processName.toLowerCase() === lower,
  );

  if (running) {
    return {
      kind: 'app',
      payload: {
        name: running.displayName,
        processName: running.processName,
        dailyLimitMinutes: null,
        blockDuringFocus: true,
      },
    };
  }

  if (looksLikeWebsite(raw)) {
    return { kind: 'site', payload: { name: '', domain: raw, alwaysBlock: false } };
  }

  return {
    kind: 'app',
    payload: {
      name: raw.replace(/\.exe$/i, ''),
      processName: raw,
      dailyLimitMinutes: null,
      blockDuringFocus: true,
    },
  };
}
