export interface SubStep {
  text: string;
  done: boolean;
}

export function parseTaskNotes(raw: string): { body: string; steps: SubStep[] } {
  if (!raw) return { body: '', steps: [] };
  const lines = raw.split(/\r?\n/);
  const bodyLines: string[] = [];
  const steps: SubStep[] = [];

  let fence = '';

  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];

    if (fence || marker) {
      bodyLines.push(line);

      if (!fence) fence = marker ?? '';
      else if (marker?.startsWith(fence) && line.trim() === marker) fence = '';
      continue;
    }

    const match = line.match(/^\s*(?:-\s*)?\[([ xX])\]\s+(.*)$/);
    const checkMark = match?.[1];
    const stepText = match?.[2];

    if (checkMark !== undefined && stepText !== undefined) {
      steps.push({ done: checkMark.toLowerCase() === 'x', text: stepText });
    } else {
      bodyLines.push(line);
    }
  }

  return {
    body: bodyLines.join('\n').trimEnd(),
    steps,
  };
}

export function serializeTaskNotes(body: string, steps: SubStep[]): string {
  const parts: string[] = [];
  const trimmedBody = body.trimEnd();

  if (trimmedBody) parts.push(trimmedBody);

  for (const step of steps) {
    const trimmedText = step.text.trim();

    if (trimmedText) {
      parts.push(`[${step.done ? 'x' : ' '}] ${trimmedText}`);
    }
  }

  return parts.join('\n');
}

export function getSubstepKeys(steps: SubStep[]): string[] {
  const counts = new Map<string, number>();

  return steps.map(step => {
    const seen = (counts.get(step.text) ?? 0) + 1;
    counts.set(step.text, seen);

    return `${step.text}#${String(seen)}`;
  });
}

export function noteExcerpt(body: string) {
  return body
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .trim();
}
