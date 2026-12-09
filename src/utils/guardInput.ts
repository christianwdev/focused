export function formatDurationLabel(mins: number): string {
  if (mins >= 60 && mins % 60 === 0) return `${String(mins / 60)}h`;

  return `${String(mins)}m`;
}

export function looksLikeWebsite(raw: string): boolean {
  const lower = raw.trim().toLowerCase();

  if (lower.endsWith('.exe')) return false;

  if (lower.startsWith('http://') || lower.startsWith('https://')) return true;

  return lower.includes('.');
}
