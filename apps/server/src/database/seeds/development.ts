import type { Knex } from 'knex';
import { z } from 'zod';
import { hashPassword } from '../../utils/password.js';

const seedConfig = z.object({
  SEED_ADMIN_EMAIL: z.email(),
  SEED_ADMIN_PASSWORD: z.string().min(12).max(256),
  SEED_STAFF_EMAIL: z.email(),
  SEED_STAFF_PASSWORD: z.string().min(12).max(256),
});

export async function seedDevelopment(db: Knex, input = process.env, count = 300): Promise<void> {
  if (input.NODE_ENV !== 'development' && input.NODE_ENV !== 'test')
    throw new Error('Seeding is development/test only');
  const env = seedConfig.parse(input);
  if (env.SEED_ADMIN_EMAIL.toLowerCase() === env.SEED_STAFF_EMAIL.toLowerCase())
    throw new Error('Seed accounts must differ');
  const hashes = await Promise.all([
    hashPassword(env.SEED_ADMIN_PASSWORD),
    hashPassword(env.SEED_STAFF_PASSWORD),
  ]);
  await db.transaction(async (tx) => {
    if ((await tx('users').first()) || (await tx('events').first()))
      throw new Error('Seed requires an empty database; no records were changed');
    const users = await tx('users')
      .insert([
        {
          email: env.SEED_ADMIN_EMAIL.toLowerCase(),
          password_hash: hashes[0],
          name: 'Event Administrator',
          role: 'admin',
        },
        {
          email: env.SEED_STAFF_EMAIL.toLowerCase(),
          password_hash: hashes[1],
          name: 'Registration Team',
          role: 'registration_staff',
        },
      ])
      .returning('id');
    const [event] = await tx('events')
      .insert({
        code: 'christmas-2026',
        name: 'A Christmas to Remember',
        starts_at: '2026-12-18T18:00:00+08:00',
        venue: 'The Grand Ballroom',
        description: 'An evening of gratitude, celebration, and a little Christmas magic.',
        status: 'active',
        registration_open: false,
        self_service_enabled: false,
      })
      .returning('id');
    const departments = await tx('departments')
      .insert(
        ['Operations', 'Finance', 'People & Culture', 'Technology', 'Sales', 'Marketing'].map(
          (name) => ({ name }),
        ),
      )
      .returning(['id', 'name']);
    const [station] = await tx('stations')
      .insert({ event_id: event.id, name: 'Welcome desk 01' })
      .returning('id');
    const firstNames = [
      'Alex',
      'Jamie',
      'Morgan',
      'Taylor',
      'Jordan',
      'Casey',
      'Robin',
      'Avery',
      'Sam',
      'Riley',
    ];
    const lastNames = [
      'Santos',
      'Reyes',
      'Cruz',
      'Garcia',
      'Mendoza',
      'Torres',
      'Flores',
      'Ramos',
      'Lim',
      'Rivera',
    ];
    const participants = await tx('participants')
      .insert(
        Array.from({ length: count }, (_, i) => ({
          employee_id: `DEMO-${String(i + 1).padStart(4, '0')}`,
          first_name: firstNames[i % 10],
          last_name: `${lastNames[Math.floor(i / 10) % 10]} ${String(i + 1).padStart(3, '0')}`,
          department_id: departments[i % departments.length]!.id,
          position: 'Team member',
        })),
      )
      .returning('id');
    await tx('event_participants').insert(
      participants.map((p) => ({ event_id: event.id, participant_id: p.id })),
    );
    await tx('attendance').insert(
      participants.slice(0, Math.floor(count * 0.72)).map((p, i) => ({
        event_id: event.id,
        participant_id: p.id,
        method: 'staff_assisted',
        recorded_by: users[1]!.id,
        station_id: station.id,
        checked_in_at: new Date(Date.now() - (count - i) * 45000),
      })),
    );
    await tx('prizes').insert([
      {
        event_id: event.id,
        name: 'Holiday gift hamper',
        category: 'Minor Prize',
        quantity: 12,
        draw_order: 1,
      },
      {
        event_id: event.id,
        name: 'Weekend getaway',
        category: 'Major Prize',
        quantity: 3,
        draw_order: 2,
      },
      {
        event_id: event.id,
        name: 'The grand Christmas surprise',
        category: 'Grand Prize',
        quantity: 1,
        draw_order: 3,
      },
    ]);
    await tx('audit_logs').insert({
      actor_id: users[0]!.id,
      event_id: event.id,
      action: 'development.seed',
      entity_type: 'event',
      entity_id: event.id,
      details: JSON.stringify({ fictionalParticipants: count }),
    });
  });
}
