import { config } from 'dotenv';
import pg from 'pg';
config({ quiet: true });
const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== '127.0.0.1' || url.port !== '55432' || url.pathname !== '/wheel_attendance')
  throw new Error('This helper only supports the isolated local cluster on 127.0.0.1:55432.');
url.pathname = '/postgres';
const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
try {
  for (const name of ['wheel_attendance', 'wheel_attendance_test']) {
    const result = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (!result.rowCount) await client.query(`CREATE DATABASE "${name}"`);
  }
  console.log('Local development and test databases ready.');
} finally {
  await client.end();
}
