// The dashboard's settings, set from Dashboard › Settings in the page (or in
// .env, used when the page has set nothing).
//
// Tokens go to the macOS Keychain (the `security` tool, as mac/launch.sh does
// for the database password), never to a file in the repository or to the
// database, and are never sent back to the page: it only learns whether one
// is set and its last four characters. Elsewhere than on a Mac (CI, Linux)
// they go to a git-ignored file readable by you only. The other settings go to
// backoffice/settings.local.json (git-ignored).

import { execFile } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import type { Config } from './config.ts';
import { UserError } from './browse.ts';

const run = promisify(execFile);

export const SECRET_KEYS = ['supabaseAccessToken', 'cloudflareApiToken'] as const;
export const PLAIN_KEYS = ['supabasePlan', 'cloudflareAccountId', 'cloudflarePagesProject', 'r2Bucket', 'devEmails'] as const;
type SecretKey = (typeof SECRET_KEYS)[number];
type PlainKey = (typeof PLAIN_KEYS)[number];
export type SettingKey = SecretKey | PlainKey;

/** Where the tokens are kept. */
export interface SecretStore {
  kind: 'keychain' | 'file';
  get(name: SecretKey): Promise<string | null>;
  set(name: SecretKey, value: string): Promise<void>;
  remove(name: SecretKey): Promise<void>;
}

const SERVICE = 'Dineamite back office settings';

export function keychainStore(): SecretStore {
  return {
    kind: 'keychain',
    async get(name) {
      try {
        const { stdout } = await run('security', ['find-generic-password', '-s', SERVICE, '-a', name, '-w']);
        return stdout.replace(/\n$/, '') || null;
      } catch {
        return null; // not in the Keychain
      }
    },
    async set(name, value) {
      await run('security', ['add-generic-password', '-U', '-s', SERVICE, '-a', name, '-l', `${SERVICE} (${name})`, '-w', value]);
    },
    async remove(name) {
      await run('security', ['delete-generic-password', '-s', SERVICE, '-a', name]).catch(() => {});
    },
  };
}

/** A JSON file only you can read (chmod 600), for machines without a Keychain. */
export function fileStore(path: string): SecretStore {
  const read = (): Record<string, string> => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {});
  const write = (data: Record<string, string>) => {
    writeFileSync(path, JSON.stringify(data, null, 2), { mode: 0o600 });
    chmodSync(path, 0o600);
  };
  return {
    kind: 'file',
    async get(name) {
      return read()[name] ?? null;
    },
    async set(name, value) {
      write({ ...read(), [name]: value });
    },
    async remove(name) {
      const data = read();
      delete data[name];
      write(data);
    },
  };
}

export function defaultSecretStore(dir: URL): SecretStore {
  return process.platform === 'darwin' ? keychainStore() : fileStore(new URL('secrets.local.json', dir).pathname);
}

/** What .env says, kept so a setting removed in the page falls back to it. */
export interface EnvDefaults {
  supabaseAccessToken?: string;
  cloudflareApiToken?: string;
  supabasePlan?: string;
  cloudflareAccountId?: string;
  cloudflarePagesProject?: string;
  r2Bucket?: string;
  devEmails?: string;
}

export function envDefaults(env: NodeJS.ProcessEnv): EnvDefaults {
  return {
    supabaseAccessToken: env.SUPABASE_ACCESS_TOKEN || undefined,
    cloudflareApiToken: env.CLOUDFLARE_API_TOKEN || undefined,
    supabasePlan: env.SUPABASE_PLAN || undefined,
    cloudflareAccountId: env.CLOUDFLARE_ACCOUNT_ID || undefined,
    cloudflarePagesProject: env.CLOUDFLARE_PAGES_PROJECT || undefined,
    r2Bucket: env.R2_BUCKET || undefined,
    devEmails: env.BACKOFFICE_DEV_EMAILS || undefined,
  };
}

const parseEmails = (s: string) => s.split(/[,\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);

/** Checks one value from the page; returns it cleaned, or throws. */
function clean(key: SettingKey, raw: unknown): string {
  const v = String(raw ?? '').trim();
  if (!v) throw new UserError(`${key}: empty (use Remove to clear it)`);
  switch (key) {
    case 'supabaseAccessToken':
    case 'cloudflareApiToken':
      if (!/^[\x21-\x7e]{20,400}$/.test(v)) throw new UserError('That doesn’t look like a token (no spaces, 20 characters or more).');
      return v;
    case 'supabasePlan':
      if (v !== 'free' && v !== 'pro') throw new UserError('Plan: free or pro');
      return v;
    case 'cloudflareAccountId':
      if (!/^[0-9a-f]{32}$/.test(v)) throw new UserError('A Cloudflare account ID is 32 hexadecimal characters (Cloudflare dashboard › Account home).');
      return v;
    case 'cloudflarePagesProject':
    case 'r2Bucket':
      if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(v)) throw new UserError(`${key}: lowercase letters, digits and dashes`);
      return v;
    case 'devEmails': {
      const list = parseEmails(v);
      const bad = list.find((e) => !/^[^@\s]*@[^@\s]+\.[^@\s]+$/.test(e));
      if (bad) throw new UserError(`Not an email or @domain: ${bad}`);
      return list.join(',');
    }
  }
}

export class Settings {
  private plain: Partial<Record<PlainKey, string>> = {};
  private secrets: Partial<Record<SecretKey, string>> = {};

  private file: string;
  private store: SecretStore;
  private env: EnvDefaults;

  constructor(file: string, store: SecretStore, env: EnvDefaults) {
    this.file = file;
    this.store = store;
    this.env = env;
  }

  async load() {
    this.plain = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {};
    for (const k of SECRET_KEYS) {
      const v = await this.store.get(k);
      if (v) this.secrets[k] = v;
      else delete this.secrets[k];
    }
    return this;
  }

  /** A setting's value and where it comes from: the page, .env, or nowhere. */
  private value(k: SettingKey): { value: string | undefined; source: 'settings' | 'env' | null } {
    const saved = (SECRET_KEYS as readonly string[]).includes(k) ? this.secrets[k as SecretKey] : this.plain[k as PlainKey];
    if (saved) return { value: saved, source: 'settings' };
    const fromEnv = this.env[k];
    return fromEnv ? { value: fromEnv, source: 'env' } : { value: undefined, source: null };
  }

  /** Writes the dashboard's part of the config from the settings. */
  apply(config: Config) {
    const v = (k: SettingKey) => this.value(k).value;
    config.supabaseAccessToken = v('supabaseAccessToken');
    config.supabasePlan = v('supabasePlan') === 'pro' ? 'pro' : 'free';
    const token = v('cloudflareApiToken');
    const account = v('cloudflareAccountId');
    config.cloudflare = token && account ? {
      token, accountId: account,
      pagesProject: v('cloudflarePagesProject') || 'dineamite',
      bucket: v('r2Bucket') || 'dineamite-photos',
    } : undefined;
    config.devEmails = parseEmails(v('devEmails') ?? '');
  }

  /** What the page may see: never a token, only whether it's set and its end. */
  view() {
    const out: Record<string, unknown> = { store: this.store.kind };
    for (const k of SECRET_KEYS) {
      const { value, source } = this.value(k);
      out[k] = { set: !!value, source, hint: value ? `…${value.slice(-4)}` : null };
    }
    for (const k of PLAIN_KEYS) out[k] = this.value(k);
    return out;
  }

  /** Saves changes from the page: a string sets, null removes (back to .env, if it has one). */
  async save(changes: Record<string, unknown>) {
    const known = new Set<string>([...SECRET_KEYS, ...PLAIN_KEYS]);
    const unknown = Object.keys(changes).filter((k) => !known.has(k));
    if (unknown.length) throw new UserError(`Unknown setting: ${unknown.join(', ')}`);
    // Every value checked before anything is saved.
    const cleaned = Object.entries(changes).map(([k, v]) => [k as SettingKey, v == null ? null : clean(k as SettingKey, v)] as const);
    for (const [k, v] of cleaned) {
      if ((SECRET_KEYS as readonly string[]).includes(k)) {
        if (v == null) await this.store.remove(k as SecretKey);
        else await this.store.set(k as SecretKey, v);
      } else if (v == null) delete this.plain[k as PlainKey];
      else this.plain[k as PlainKey] = v;
    }
    writeFileSync(this.file, JSON.stringify(this.plain, null, 2));
    await this.load();
  }
}
