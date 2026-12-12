import { describe, expect, it } from 'bun:test';
import * as fc from 'fast-check';
import {
  buildLast7Days,
  computeStreak,
  formatClock,
  formatDurationCompact,
  getTodayKey,
} from './format';
import { formatDurationLabel, looksLikeWebsite } from './guardInput';
import { resolveGuardQuery } from './guardPresets';
import { extractInlineHashTag, getTagColor, parseTrailingHash } from './tags';
import { compareOpenTasks, getModeClass, repeatLabel } from './tasks';

describe('format utilities', () => {
  it('labels repeat days in Monday-first order and recognizes preset schedules', () => {
    expect(repeatLabel(0)).toBe('');
    expect(repeatLabel(31)).toBe('Weekdays');
    expect(repeatLabel(96)).toBe('Weekends');
    expect(repeatLabel(127)).toBe('Daily');
    expect(repeatLabel(1 | 4 | 64)).toBe('Mon, Wed, Sun');
  });

  it('formats clocks accurately across minutes and hours', () => {
    expect(formatClock(-10)).toBe('00:00');
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(65)).toBe('01:05');
    expect(formatClock(3661)).toBe('01:01:01');
  });

  it('always produces valid HH:MM:SS or MM:SS clock output for any non-negative seconds', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 359_999 }), secs => {
        const out = formatClock(secs);
        expect(out).toMatch(/^(?:\d{2,}:)?\d{2}:\d{2}$/);
      }),
    );
  });

  it('formats compact durations with expected units', () => {
    expect(formatDurationCompact(0)).toBe('0s');
    expect(formatDurationCompact(59)).toBe('59s');
    expect(formatDurationCompact(60)).toBe('1m');
    expect(formatDurationCompact(3600)).toBe('1h');
    expect(formatDurationCompact(5400)).toBe('1h 30m');
  });

  it('computes streaks preserving yesterday when today has not yet reached 5m', () => {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const twoDaysAgo = new Date(today);
    twoDaysAgo.setDate(today.getDate() - 2);

    const streak = computeStreak({
      [getTodayKey(today)]: { workedSeconds: 120 },
      [getTodayKey(yesterday)]: { workedSeconds: 600 },
      [getTodayKey(twoDaysAgo)]: { workedSeconds: 1800 },
    });

    expect(streak).toBe(2);
  });

  it('builds 7 ordered day points ending with Today', () => {
    const base = new Date(2026, 3, 10, 12, 0, 0);

    const days = buildLast7Days(
      {
        [getTodayKey(base)]: { workedSeconds: 1800 },
      },
      base,
    );

    expect(days).toHaveLength(7);
    expect(days[6]?.isToday).toBe(true);
    expect(days[6]?.label).toBe('Today');
    expect(days[6]?.secs).toBe(1800);
    expect(days[0]?.isToday).toBe(false);
  });
});

describe('tag and guard input helpers', () => {
  it('distinguishes common board statuses without depending on capitalization', () => {
    const colors = ['', 'In progress', 'Review', 'Shipped', 'Blocked'].map(getTagColor);
    expect(new Set(colors).size).toBe(colors.length);
    expect(getTagColor('Review')).toBe(getTagColor('review'));
  });

  it('assigns deterministic colors for any tag string', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 32 }), tag => {
        const color = getTagColor(tag);
        expect(color).toMatch(/^#[0-9a-f]{6}$/);
        expect(getTagColor(tag)).toBe(color);
      }),
    );
  });

  it('extracts inline hashtags without leaving double spaces', () => {
    expect(extractInlineHashTag('Ship #infra CI pipeline')).toEqual({
      cleanTitle: 'Ship CI pipeline',
      extractedTag: 'infra',
    });

    expect(extractInlineHashTag('Plain task')).toEqual({
      cleanTitle: 'Plain task',
      extractedTag: null,
    });
  });

  it('parses trailing hash autocomplete tokens', () => {
    expect(parseTrailingHash('Write docs #Fo')).toEqual({ query: 'fo', startIndex: 11 });
    expect(parseTrailingHash('Write docs #')).toEqual({ query: '', startIndex: 11 });
    expect(parseTrailingHash('No hash here')).toBeNull();
  });

  it('distinguishes websites from Windows executables', () => {
    expect(looksLikeWebsite('x.com')).toBe(true);
    expect(looksLikeWebsite('https://youtube.com/watch?v=1')).toBe(true);
    expect(looksLikeWebsite('discord.exe')).toBe(false);
    expect(looksLikeWebsite('DISCORD.EXE')).toBe(false);
    expect(looksLikeWebsite('steam')).toBe(false);
    expect(formatDurationLabel(45)).toBe('45m');
    expect(formatDurationLabel(120)).toBe('2h');
  });

  it('resolves guard queries across presets, running apps, sites, and raw executables', () => {
    const running = [
      { processName: 'obs64.exe', displayName: 'OBS Studio', windowTitle: 'OBS 31' },
    ];

    expect(resolveGuardQuery('x.com', running)).toEqual({
      kind: 'site',
      payload: { name: 'X / Twitter', domain: 'x.com', alwaysBlock: false },
    });

    const riot = resolveGuardQuery('Riot Client', running);
    expect(riot.kind).toBe('app');

    if (riot.kind === 'app') {
      expect(riot.payload.processName).toBe('riotclientux.exe');
      expect(riot.payload.skipIfRunning).toContain('valorant-win64-shipping.exe');
    }

    expect(resolveGuardQuery('OBS Studio', running)).toEqual({
      kind: 'app',
      payload: {
        name: 'OBS Studio',
        processName: 'obs64.exe',
        dailyLimitMinutes: null,
        blockDuringFocus: true,
      },
    });

    expect(resolveGuardQuery('news.ycombinator.com', running)).toEqual({
      kind: 'site',
      payload: { name: '', domain: 'news.ycombinator.com', alwaysBlock: false },
    });
  });

  it('orders pinned tasks before unpinned tasks and computes mode classes', () => {
    const base = {
      tag: '',
      notes: '',
      completed: false,
      completedAt: null,
      daily: false,
      totalSeconds: 0,
      createdAt: '',
    };

    const sorted = [
      { ...base, id: 'a', title: 'A', pinned: false, order: 0 },
      { ...base, id: 'b', title: 'B', pinned: true, order: 5 },
      { ...base, id: 'c', title: 'C', pinned: true, order: 2 },
    ].toSorted(compareOpenTasks);

    expect(sorted.map(t => t.id)).toEqual(['c', 'b', 'a']);
    expect(getModeClass(true, true)).toBe('lockdown-mode');
    expect(getModeClass(false, true)).toBe('focus-mode');
    expect(getModeClass(false, false)).toBe('');
  });
});
