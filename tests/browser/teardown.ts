import { config } from 'dotenv';
import pg from 'pg';
export default async function teardown() {
  config({ quiet: true });
  const schema = process.env.BROWSER_SCHEMA,
    url = process.env.TEST_DATABASE_URL;
  if (
    !schema ||
    !/^wheel_browser_[a-f0-9]{32}$/.test(schema) ||
    !url ||
    !new URL(url).pathname.endsWith('_test') ||
    url === process.env.DATABASE_URL
  )
    throw new Error('Refusing unsafe browser schema cleanup.');
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  } finally {
    await db.end();
  }
}
