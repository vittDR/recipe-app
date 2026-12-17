// Where the back office connects, and what it may do there.
//
// The environment (dev or prod) is never a setting you type: it comes from the
// database address. A local database, or a Supabase project listed as "dev" in
// environments.json, is dev. Anything else is prod, so a new production
// project is treated as prod from its first connection, even with a .env
// copied from dev.
//
//   dev   browse, edit by the table rules, accounts, SQL console
//   prod  browse only; edits by the table rules when BACKOFFICE_PROD_WRITES=1;
//         never accounts or the SQL console

import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export type Env = 'dev' | 'prod';

export interface Config {
  databaseUrl: string;
  /** What the header shows: the project ref, or the local database's host/name. */
  target: string;
  env: Env;
  /** Writes allowed at all (always in dev; in prod only with BACKOFFICE_PROD_WRITES=1). */
  writes: boolean;
  /** Accounts and the SQL console: dev only. */
  devTools: boolean;
  port: number;
  token: string;
  /** CA certificate (PEM) to verify the database's TLS certificate with. */
  ca?: string;
  auditFile: string;
  /** Dashboard: Supabase Management API token (service health, error logs). Optional. */
  supabaseAccessToken?: string;
  /** Dashboard: the plan whose limits the database and storage are measured against. */
  supabasePlan: 'free' | 'pro';
  /** Dashboard: Cloudflare API access (R2 and Pages). Optional. */
  cloudflare?: { token: string; accountId: string; pagesProject: string; bucket: string };
  /** Dashboard › Usage: emails ("a@b.c") and domains ("@b.c") of people who build the app, left out of the counts. */
  devEmails: string[];
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '']);

/** The Supabase project ref in a connection string (direct or pooler), or null. */
export function projectRef(url: URL): string | null {
  const direct = url.hostname.match(/^db\.([a-z0-9]{20})\.supabase\.co$/);
  if (direct) return direct[1];
  const pooler = decodeURIComponent(url.username).match(/^postgres\.([a-z0-9]{20})$/);
  if (pooler && url.hostname.endsWith('.supabase.com')) return pooler[1];
  return null;
}

/** dev or prod, from the address alone (see the top of this file). */
export function envFor(databaseUrl: string, knownProjects: Record<string, string>): { env: Env; target: string } {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid postgresql:// address.');
  }
  const ref = projectRef(url);
  if (ref) return { env: knownProjects[ref] === 'dev' ? 'dev' : 'prod', target: ref };
  // A socket path (?host=/var/run/postgresql) or a local host: a database on this machine.
  const host = url.searchParams.get('host') ?? url.hostname;
  const local = LOCAL_HOSTS.has(host) || host.startsWith('/');
  return { env: local ? 'dev' : 'prod', target: `${local ? 'local' : host}${url.pathname}` };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('Set DATABASE_URL (see backoffice/README.md): copy .env.example to .env and fill it in.');
  }
  const known = JSON.parse(readFileSync(new URL('../environments.json', import.meta.url), 'utf8')) as {
    projects: Record<string, string>;
  };
  const { env: which, target } = envFor(databaseUrl, known.projects);
  const caPath = env.BACKOFFICE_DB_CA;
  return {
    databaseUrl,
    target,
    env: which,
    writes: which === 'dev' || env.BACKOFFICE_PROD_WRITES === '1',
    devTools: which === 'dev',
    port: Number(env.PORT ?? 4400),
    token: env.BACKOFFICE_TOKEN || randomBytes(18).toString('base64url'),
    ca: caPath ? readFileSync(caPath, 'utf8') : undefined,
    auditFile: env.BACKOFFICE_AUDIT_FILE ?? new URL('../audit.jsonl', import.meta.url).pathname,
    supabaseAccessToken: env.SUPABASE_ACCESS_TOKEN || undefined,
    supabasePlan: env.SUPABASE_PLAN === 'pro' ? 'pro' : 'free',
    cloudflare: env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID ? {
      token: env.CLOUDFLARE_API_TOKEN,
      accountId: env.CLOUDFLARE_ACCOUNT_ID,
      pagesProject: env.CLOUDFLARE_PAGES_PROJECT || 'dineamite',
      bucket: env.R2_BUCKET || 'dineamite-photos',
    } : undefined,
    devEmails: (env.BACKOFFICE_DEV_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  };
}
