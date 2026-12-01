import { readEnv } from './config/env.js';
import { createDb } from './database/db.js';
import { createApplication } from './app.js';
const env = readEnv();
const db = createDb(env.DATABASE_URL);
try {
  await db.raw('select 1');
  if (!(await db.schema.hasTable('users')))
    throw new Error('Database is not migrated. Run npm run db:migrate.');
  const application = createApplication(env, db);
  application.server.listen(env.PORT, env.HOST, () =>
    application.logger.info({ host: env.HOST, port: env.PORT }, 'Wheel-attendance ready'),
  );
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    const timeout = setTimeout(() => process.exit(1), 10000).unref();
    await application.close();
    await db.destroy();
    clearTimeout(timeout);
  };
  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
  application.server.on('error', async (error) => {
    application.logger.error({ err: error }, 'Server failed');
    await shutdown();
    process.exitCode = 1;
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Startup failed');
  await db.destroy();
  process.exitCode = 1;
}
