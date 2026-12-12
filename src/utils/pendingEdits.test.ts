import { expect, it } from 'bun:test';
import { createPendingEdits } from './pendingEdits';

it('commits the latest draft and each pending completion once when leaving a view', () => {
  const edits = createPendingEdits();
  const saved: string[] = [];
  edits.schedule('notes', 360, () => saved.push('old'));
  edits.schedule('a', 500, () => saved.push('a'));
  edits.schedule('b', 500, () => saved.push('b'));
  edits.schedule('notes', 360, () => saved.push('new'));
  edits.flush();
  edits.flush();
  expect(saved).toEqual(['a', 'b', 'new']);
});

it('does not replay edits already saved on blur or by the timer', async () => {
  const edits = createPendingEdits();
  const saved: string[] = [];
  edits.schedule('notes', 360, () => saved.push('old'));
  edits.cancel('notes');

  await new Promise<void>(resolve => {
    edits.schedule('task', 0, () => {
      saved.push('task');
      resolve();
    });
  });

  edits.flush();
  expect(saved).toEqual(['task']);
});
