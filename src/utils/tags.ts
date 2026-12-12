const TAG_PALETTE = ['#38bdf8', '#a78bfa', '#f5a524', '#2dd4a0', '#fb7185', '#60a5fa'] as const;

export function getTagColor(tag: string): string {
  const status = tag.trim().toLowerCase();

  if (!status) return '#91abcf';

  if (['in progress', 'doing', 'active'].includes(status)) return '#af99ff';

  if (['review', 'in review', 'waiting'].includes(status)) return '#ffc16b';

  if (['done', 'complete', 'shipped'].includes(status)) return '#54dbab';

  if (['urgent', 'blocked'].includes(status)) return '#ff8095';

  let hash = 0;

  for (let i = 0; i < tag.length; i++) {
    hash = (hash * 31 + tag.charCodeAt(i)) | 0;
  }

  return TAG_PALETTE[Math.abs(hash) % TAG_PALETTE.length] ?? TAG_PALETTE[0];
}

export function parseTrailingHash(text: string): { query: string; startIndex: number } | null {
  const match = text.match(/(?:^|\s)#([a-zA-Z0-9_-]*)$/);
  const query = match?.[1];

  if (query === undefined) return null;
  const hashPos = text.lastIndexOf('#');

  return { query: query.toLowerCase(), startIndex: hashPos };
}

export function extractInlineHashTag(text: string): {
  cleanTitle: string;
  extractedTag: string | null;
} {
  const match = text.match(/(?:^|\s)#([a-zA-Z0-9_-]{1,24})(?=\s|$)/);
  const fullMatch = match?.[0];
  const extractedTag = match?.[1];

  if (fullMatch === undefined || extractedTag === undefined) {
    return { cleanTitle: text.trim(), extractedTag: null };
  }

  const cleanTitle = text.replace(fullMatch, ' ').replace(/\s+/g, ' ').trim();

  return { cleanTitle, extractedTag };
}
