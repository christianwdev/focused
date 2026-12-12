import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';

const headers = {
  'Access-Control-Allow-Origin': 'http://focused.localhost',
  'Cache-Control': 'no-store',
};
export function counter(db: Database) {
  db.run(
    'CREATE TABLE IF NOT EXISTS installs (digest TEXT PRIMARY KEY, version TEXT NOT NULL) WITHOUT ROWID',
  );
  const record = db.prepare(
    'INSERT INTO installs VALUES (?, ?) ON CONFLICT(digest) DO UPDATE SET version=excluded.version',
  );
  return async (request: Request) => {
    if (new URL(request.url).pathname !== '/installs' || request.method !== 'POST')
      return new Response(null, { status: 404, headers });
    const origin = request.headers.get('origin');
    if (origin && origin !== headers['Access-Control-Allow-Origin'])
      return new Response(null, { status: 403 });
    let data: unknown;
    try {
      data = await request.json();
    } catch {
      return new Response(null, { status: 400, headers });
    }
    if (
      !data ||
      typeof data !== 'object' ||
      Object.keys(data).length !== 2 ||
      !('id' in data) ||
      typeof data.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.id) ||
      !('version' in data) ||
      typeof data.version !== 'string' ||
      !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(data.version)
    )
      return new Response(null, { status: 400, headers });
    record.run(createHash('sha256').update(data.id).digest('hex'), data.version);
    return new Response(null, { status: 204, headers });
  };
}

if (import.meta.main) {
  const db = new Database(process.env.INSTALL_DB || 'installs.sqlite');
  const fetch = counter(db);
  if (Bun.argv.includes('--counts')) {
    console.table(
      db.query('SELECT version, COUNT(*) AS installs FROM installs GROUP BY version').all(),
    );
    db.close();
  } else {
    Bun.serve({
      hostname: '127.0.0.1',
      port: Number(process.env.PORT ?? 47901),
      maxRequestBodySize: 512,
      fetch,
    });
  }
}
