import type { Knex } from 'knex';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { authRepository, safeUser } from './repository.js';
import { HttpError } from '../../middleware/errors.js';

export function authService(db: Knex) {
  const repository = authRepository(db);
  const dummyHash = hashPassword('invalid-account-timing-comparison');
  return {
    async login(email: string, password: string) {
      const row = await repository.byEmail(email);
      const valid = await verifyPassword(password, row?.password_hash ?? (await dummyHash));
      if (!row || !valid || !row.active)
        throw new HttpError(401, 'Email or password is incorrect.');
      await repository.audit(row.id, 'auth.login');
      return safeUser(row);
    },
    async current(id: string) {
      const row = await repository.byId(id);
      return row?.active ? safeUser(row) : null;
    },
    audit: repository.audit,
  };
}
