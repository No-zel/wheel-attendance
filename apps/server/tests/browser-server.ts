import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readEnv, root } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
const schema = process.env.BROWSER_SCHEMA,
  url = process.env.TEST_DATABASE_URL;
if (
  !schema ||
  !/^wheel_browser_[a-f0-9]{32}$/.test(schema) ||
  !url ||
  !new URL(url).pathname.endsWith('_test') ||
  url === process.env.DATABASE_URL
)
  throw new Error('Browser tests require an isolated schema in a dedicated _test database.');
const owner = createDb(url);
await owner.raw(`CREATE SCHEMA ${schema}`);
const scoped = new URL(url);
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString());
const production = process.env.PLAYWRIGHT_PRODUCTION === 'true',
  origin = production ? 'http://localhost:3100' : 'http://localhost:5174';
await db.migrate.latest(migrationConfig);
await seedDevelopment(db, { ...process.env, NODE_ENV: 'test' }, 300);
const application = createApplication(
  readEnv({
    ...process.env,
    NODE_ENV: production ? 'production' : 'test',
    DATABASE_URL: scoped.toString(),
    APP_ORIGIN: origin,
    SESSION_SECRET: randomBytes(48).toString('hex'),
    COOKIE_SECURE: 'false',
    TRUST_PROXY: 'false',
  }),
  db,
);
await new Promise<void>((resolve) => application.server.listen(3100, '127.0.0.1', resolve));
const vite = production
  ? null
  : spawn(
      process.execPath,
      [
        `${root}/node_modules/vite/bin/vite.js`,
        `${root}/apps/client`,
        '--host',
        '127.0.0.1',
        '--port',
        '5174',
        '--strictPort',
      ],
      {
        stdio: 'inherit',
        windowsHide: true,
        env: { ...process.env, API_PROXY_TARGET: 'http://127.0.0.1:3100' },
      },
    );
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  vite?.kill();
  await application.close();
  await db.destroy();
  await owner.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await owner.destroy();
}
process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
