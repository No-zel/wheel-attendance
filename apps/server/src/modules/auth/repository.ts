import type { Knex } from 'knex';
import type { User } from '@wheel/shared';
export interface UserRow {
  id: string;
  email: string;
  name: string;
  role: User['role'];
  active: boolean;
  password_hash: string;
}
export function authRepository(db: Knex) {
  return {
    byEmail: (email: string) => db<UserRow>('users').where({ email: email.toLowerCase() }).first(),
    byId: (id: string) => db<UserRow>('users').where({ id }).first(),
    audit: (actor: string, action: string) =>
      db('audit_logs').insert({ actor_id: actor, action, entity_type: 'user', entity_id: actor }),
  };
}
export function safeUser(row: UserRow): User {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}
