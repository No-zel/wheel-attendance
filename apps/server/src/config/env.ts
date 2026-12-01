import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const root = fileURLToPath(new URL('../../../../', import.meta.url));
config({ path: `${root}/.env`, quiet: true });
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z
    .url()
    .refine(
      (value) => /^https?:/.test(value) && new URL(value).origin === value,
      'Use an exact HTTP(S) origin without a path or trailing slash',
    ),
  DATABASE_URL: z
    .url()
    .refine(
      (value) => new URL(value).protocol === 'postgresql:',
      'Use a postgresql:// connection URL',
    ),
  SESSION_SECRET: z
    .string()
    .min(32)
    .refine((s) => !s.startsWith('replace-'), 'Generate a unique session secret'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((s) => s === 'true'),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((s) => s === 'true'),
});
export function readEnv(input: NodeJS.ProcessEnv = process.env) {
  const env = schema.parse(input);
  if (env.COOKIE_SECURE && !env.APP_ORIGIN.startsWith('https://')) {
    throw new Error('Secure cookies require an HTTPS APP_ORIGIN');
  }
  return env;
}
export type Env = ReturnType<typeof readEnv>;
