const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const envPath = path.join(root, '.env');
if (fs.existsSync(envPath)) {
  console.log(
    'Existing .env preserved. Local setup requires the documented 55432 development URL.',
  );
} else {
  const password = randomBytes(24).toString('hex');
  const admin = randomBytes(18).toString('base64url');
  const staff = randomBytes(18).toString('base64url');
  fs.mkdirSync(path.join(root, '.local'), { recursive: true });
  fs.writeFileSync(path.join(root, '.local', 'db-password.txt'), password, {
    flag: 'wx',
    mode: 0o600,
  });
  fs.writeFileSync(
    envPath,
    `NODE_ENV=development
HOST=0.0.0.0
PORT=3000
APP_ORIGIN=http://localhost:5173
DATABASE_URL=postgresql://wheel:${password}@127.0.0.1:55432/wheel_attendance
TEST_DATABASE_URL=postgresql://wheel:${password}@127.0.0.1:55432/wheel_attendance_test
SESSION_SECRET=${randomBytes(48).toString('hex')}
COOKIE_SECURE=false
TRUST_PROXY=false
SEED_ADMIN_EMAIL=admin@example.test
SEED_ADMIN_PASSWORD=${admin}
SEED_STAFF_EMAIL=staff@example.test
SEED_STAFF_PASSWORD=${staff}
`,
    { flag: 'wx', mode: 0o600 },
  );
  console.log('Created .env with unique development credentials. Read it locally to sign in.');
}
