import knex, { type Knex } from 'knex';
import * as foundation from './migrations/001_foundation.js';
import * as management from './migrations/002_management.js';
import * as raffle from './migrations/003_raffle.js';
import * as registration from './migrations/004_direct_registration.js';
export function createDb(url: string): Knex {
  return knex({
    client: 'pg',
    connection: url,
    pool: { min: 0, max: 10 },
    acquireConnectionTimeout: 10000,
  });
}
// Explicit migration source works identically with tsx and compiled JavaScript.
export const migrationConfig = {
  migrationSource: {
    getMigrations: async () => [
      '001_foundation',
      '002_management',
      '003_raffle',
      '004_direct_registration',
    ],
    getMigrationName: (name: string) => name,
    getMigration: async (name: string) =>
      name === '001_foundation'
        ? foundation
        : name === '002_management'
          ? management
          : name === '003_raffle'
            ? raffle
            : registration,
  },
};
