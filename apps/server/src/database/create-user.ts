import { z } from 'zod';
import { roleSchema } from '@wheel/shared';
import { readEnv } from '../config/env.js';
import { createDb } from './db.js';
import { hashPassword } from '../utils/password.js';
import { audit } from '../utils/audit.js';
const db = createDb(readEnv().DATABASE_URL);
try {
  const input = z
      .object({
        CREATE_USER_EMAIL: z.email(),
        CREATE_USER_NAME: z.string().trim().min(1).max(100),
        CREATE_USER_ROLE: roleSchema,
        CREATE_USER_PASSWORD: z.string().min(12).max(256),
      })
      .parse(process.env),
    hash = await hashPassword(input.CREATE_USER_PASSWORD);
  await db.transaction(async (tx) => {
    const [user] = await tx('users')
      .insert({
        email: input.CREATE_USER_EMAIL.toLowerCase(),
        name: input.CREATE_USER_NAME,
        role: input.CREATE_USER_ROLE,
        password_hash: hash,
      })
      .returning('id');
    await audit(tx, null, null, 'user.provisioned', 'user', user.id, {
      email: input.CREATE_USER_EMAIL.toLowerCase(),
      role: input.CREATE_USER_ROLE,
    });
  });
  console.log('Account created. Remove CREATE_USER_PASSWORD from your environment.');
} catch (error) {
  console.error(
    error instanceof z.ZodError
      ? 'Set CREATE_USER_EMAIL, CREATE_USER_NAME, CREATE_USER_ROLE, and a password of at least 12 characters.'
      : error instanceof Error && 'code' in error && error.code === '23505'
        ? 'This email already has an account.'
        : 'Could not create the account. Check database access and configuration.',
  );
  process.exitCode = 1;
} finally {
  await db.destroy();
}
