import { describe, expect, it } from 'bun:test';
import * as fc from 'fast-check';
import {
  noteExcerpt,
  getSubstepKeys,
  parseTaskNotes,
  serializeTaskNotes,
  type SubStep,
} from './taskNotes';

describe('taskNotes', () => {
  it('previews note content separately from the step counter', () => {
    const { body, steps } = parseTaskNotes('## Plan\n**Ship** on Friday\n[x] Review');
    expect(noteExcerpt(body)).toBe('Plan\nShip on Friday');
    expect(steps).toHaveLength(1);
  });

  it('preserves fenced examples when extracting real steps', () => {
    const body = '~~~md\n[x] example\n~~~';

    expect(parseTaskNotes(body + '\n[ ] action')).toEqual({
      body,
      steps: [{ text: 'action', done: false }],
    });
  });

  it('parses mixed notes body and markdown checkboxes with CRLF and dashes', () => {
    const raw =
      'Context line\r\n[ ] First step\r\n- [x] Done step\r\n  - [X] Uppercase done\r\nTrailing note';

    const parsed = parseTaskNotes(raw);
    expect(parsed.body).toBe('Context line\nTrailing note');

    expect(parsed.steps).toEqual([
      { text: 'First step', done: false },
      { text: 'Done step', done: true },
      { text: 'Uppercase done', done: true },
    ]);
  });

  it('drops blank sub-steps when serializing', () => {
    const serialized = serializeTaskNotes('Notes  ', [
      { text: '   ', done: false },
      { text: 'Ship tests', done: true },
    ]);

    expect(serialized).toBe('Notes\n[x] Ship tests');
  });

  it('is idempotent across parse -> serialize -> parse for arbitrary inputs', () => {
    const stepArb: fc.Arbitrary<SubStep> = fc.record({
      text: fc
        .string({ minLength: 1, maxLength: 40 })
        .filter(s => !s.includes('\n') && !s.includes('\r') && s.trim().length > 0),
      done: fc.boolean(),
    });

    const bodyLineArb = fc
      .string({ maxLength: 40 })
      .filter(s => !s.includes('\n') && !s.includes('\r') && !/^\s*(?:-\s*)?\[[ xX]\]\s+/.test(s));

    fc.assert(
      fc.property(
        fc.array(bodyLineArb, { maxLength: 5 }).map(lines => lines.join('\n')),
        fc.array(stepArb, { maxLength: 6 }),
        (body, steps) => {
          const first = serializeTaskNotes(body, steps);
          const reparsed = parseTaskNotes(first);
          const second = serializeTaskNotes(reparsed.body, reparsed.steps);
          expect(second).toBe(first);
          expect(reparsed.steps).toEqual(steps.map(s => ({ text: s.text.trim(), done: s.done })));
        },
      ),
    );
  });

  it('generates stable unique substep keys even for duplicate labels', () => {
    expect(
      getSubstepKeys([
        { text: 'Review', done: false },
        { text: 'Ship', done: true },
        { text: 'Review', done: false },
      ]),
    ).toEqual(['Review#1', 'Ship#1', 'Review#2']);
  });
});
