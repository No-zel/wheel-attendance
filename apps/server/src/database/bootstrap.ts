import { z } from 'zod';
import { readEnv } from '../config/env.js';
import { createDb } from './db.js';
import { hashPassword } from '../utils/password.js';
const env = readEnv();
const db = createDb(env.DATABASE_URL);
try {
  const input = z
    .object({
      BOOTSTRAP_ADMIN_EMAIL: z.email(),
      BOOTSTRAP_ADMIN_NAME: z.string().min(1).max(100),
      BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12).max(256),
    })
    .parse(process.env);
  const passwordHash = await hashPassword(input.BOOTSTRAP_ADMIN_PASSWORD);
  await db.transaction(async (tx) => {
    await tx.raw("select pg_advisory_xact_lock(hashtext('wheel.bootstrap'))");
    if (await tx('users').where({ role: 'admin' }).first())
      throw new Error('An administrator already exists. Bootstrap is first-install only.');
    const [user] = await tx('users')
      .insert({
        email: input.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(),
        name: input.BOOTSTRAP_ADMIN_NAME,
        role: 'admin',
        password_hash: passwordHash,
      })
      .returning('id');
    await tx('audit_logs').insert({
      actor_id: user.id,
      action: 'auth.bootstrap',
      entity_type: 'user',
      entity_id: user.id,
    });
  });
  console.log('Administrator created. Remove BOOTSTRAP_ADMIN_PASSWORD from your environment.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Bootstrap failed');
  process.exitCode = 1;
} finally {
  await db.destroy();
}
