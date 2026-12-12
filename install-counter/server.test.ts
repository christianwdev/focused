import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { counter } from './server';
test('count one installation across retries and upgrades and reject extra fields', async () => {
  const db = new Database(':memory:');
  const send = counter(db);
  const post = (data: unknown) =>
    send(
      new Request('https://test.invalid/installs', { method: 'POST', body: JSON.stringify(data) }),
    );
  const id = crypto.randomUUID();
  for (const version of ['2.2.0', '2.2.0', '2.3.0'])
    expect((await post({ id, version })).status).toBe(204);
  expect((await post({ id, version: '2.3.0', email: 'private' })).status).toBe(400);
  expect((await post({ id: 'bad', version: '2.3.0' })).status).toBe(400);
  const rows = db.query('SELECT * FROM installs').all();
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain(id);
  expect(rows[0]).toMatchObject({ version: '2.3.0' });
  db.close();
});
