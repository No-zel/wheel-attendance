import { readEnv } from '../config/env.js';
import { createDb, migrationConfig } from './db.js';
import { seedDevelopment } from './seeds/development.js';
const env = readEnv();
const db = createDb(env.DATABASE_URL);
try {
  const command = process.argv[2];
  if (command === 'migrate') console.log(await db.migrate.latest(migrationConfig));
  else if (command === 'rollback') console.log(await db.migrate.rollback(migrationConfig));
  else if (command === 'seed') {
    await seedDevelopment(db);
    console.log('Development seed completed.');
  } else throw new Error('Expected migrate, rollback, or seed');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Database command failed');
  process.exitCode = 1;
} finally {
  await db.destroy();
}
