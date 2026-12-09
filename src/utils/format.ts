export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;

  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationCompact(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));

  if (s < 60) return `${s}s`;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);

  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }

  return `${mins}m`;
}

export function formatTimeOfDay(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function getTodayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');

  return `${y}-${m}-${d}`;
}

export interface DayWorkPoint {
  key: string;
  label: string;
  secs: number;
  isToday: boolean;
}

export function buildLast7Days(
  dailyStats: Record<string, { workedSeconds: number }>,
  now = new Date(),
): DayWorkPoint[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (6 - i));
    const key = getTodayKey(d);
    const secs = dailyStats[key]?.workedSeconds ?? 0;
    const label = i === 6 ? 'Today' : d.toLocaleDateString([], { weekday: 'short' });

    return { key, label, secs, isToday: i === 6 };
  });
}

export function computeStreak(dailyStats: Record<string, { workedSeconds: number }>): number {
  let streak = 0;
  const cursor = new Date();

  for (let i = 0; i < 365; i++) {
    const key = getTodayKey(cursor);
    const stat = dailyStats[key];

    if (stat && stat.workedSeconds >= 300) {
      streak += 1;
    } else if (i === 0) {
      // Today hasn't hit 5m yet; check yesterday so streak doesn't look lost mid-morning
    } else {
      break;
    }

    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}
