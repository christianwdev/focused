import { expect, test } from 'bun:test';
import { Glob } from 'bun';

test('renderer dropdowns use themed controls', async () => {
  const files = new Glob('**/*.tsx');
  const native = [];

  for await (const path of files.scan({ cwd: 'src' })) {
    const source = await Bun.file('src/' + path).text();

    if (/<(?:select|datalist)\b/.test(source)) native.push(path);
  }

  expect(native).toEqual([]);
});
