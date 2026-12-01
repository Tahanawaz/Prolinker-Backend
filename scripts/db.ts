/**
 * Database tasks driven by backend/.env (DATABASE_URL). No Supabase CLI login
 * or project linking needed.
 *
 *   npm run db:push         apply pending migrations
 *   npm run db:push:seed    apply migrations + supabase/seed.sql
 *   npm run db:types        regenerate shared/src/types/database.types.ts
 *
 * The connection string (it contains the DB password) is passed straight to
 * the CLI process as an argument, never through a shell and never logged.
 */
import 'dotenv/config';

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES_FILE = join(BACKEND_DIR, 'shared', 'src', 'types', 'database.types.ts');

const env = z
  .object({
    DATABASE_URL: z
      .string({ error: 'DATABASE_URL is missing in backend/.env' })
      .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must start with postgresql://'),
  })
  .safeParse(process.env);

if (!env.success) {
  console.error(env.error.issues.map((issue) => `- ${issue.message}`).join('\n'));
  console.error('Get it from Supabase → Connect → "Session pooler" connection string.');
  process.exit(1);
}

const dbUrl = env.data.DATABASE_URL;
const require = createRequire(import.meta.url);
const supabaseCli = join(dirname(require.resolve('supabase/package.json')), 'dist', 'supabase.js');

/** Run the Supabase CLI with Node directly (no shell, so no quoting/injection issues). */
function cli(args: string[], captureStdout = false): string {
  const result = spawnSync(process.execPath, [supabaseCli, ...args], {
    cwd: BACKEND_DIR, // the CLI finds ./supabase/migrations from here
    stdio: ['inherit', captureStdout ? 'pipe' : 'inherit', 'inherit'],
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    console.error(`Supabase CLI exited with code ${String(result.status)}`);
    process.exit(result.status ?? 1);
  }
  return captureStdout ? result.stdout : '';
}

const task = process.argv[2];

switch (task) {
  case 'push':
    cli(['db', 'push', '--db-url', dbUrl]);
    break;
  case 'push:seed':
    cli(['db', 'push', '--db-url', dbUrl, '--include-seed']);
    break;
  case 'types': {
    const types = cli(
      ['gen', 'types', 'typescript', '--db-url', dbUrl, '--schema', 'public'],
      true,
    );
    writeFileSync(TYPES_FILE, types);
    console.log(`Wrote ${TYPES_FILE}`);
    break;
  }
  default:
    console.error('Usage: tsx scripts/db.ts <push | push:seed | types>');
    process.exit(1);
}
