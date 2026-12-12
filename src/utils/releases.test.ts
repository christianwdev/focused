import { expect, test } from 'bun:test';
import { newerRelease } from './releases';

test('only offer a newer stable release with an uploaded installer', () => {
  const current = '2.9.8';
  const assets = [{ name: 'FocusedSetup.exe', state: 'uploaded' }];
  const next = { tag_name: 'v2.10.0', assets };
  expect(newerRelease(current, next)).toBe('v2.10.0');

  for (const tag of ['v2.9.8', 'v1.50.0', 'v2.9.7'])
    expect(newerRelease(current, { ...next, tag_name: tag })).toBeNull();
  expect(newerRelease(current, { ...next, prerelease: true })).toBeNull();
  expect(() => newerRelease(current, { ...next, assets: [] })).toThrow();

  expect(() =>
    newerRelease(current, { ...next, assets: [{ name: 'Focused.exe', state: 'uploaded' }] }),
  ).toThrow();

  expect(() => newerRelease(current, { ...next, tag_name: 'bogus' })).toThrow();
});
