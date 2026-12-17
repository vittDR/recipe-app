// Dashboard › System health › Cloudflare: the photo bucket (R2) and the web
// app (Pages), from Cloudflare's API. Needs CLOUDFLARE_API_TOKEN (Account
// Analytics: Read, Cloudflare Pages: Read) and CLOUDFLARE_ACCOUNT_ID.

import type { Config } from './config.ts';
import { cached } from './health.ts';

const API = 'https://api.cloudflare.com/client/v4';

/** R2's free allowance per month (beyond it, billed). */
export const R2_FREE = { storageBytes: 10 * 1024 ** 3, classA: 1_000_000, classB: 10_000_000 };

// developers.cloudflare.com/r2/pricing: which operations are Class A (writes, lists) and
// Class B (reads); the others (deletes, aborts) are free.
const CLASS_A = new Set([
  'ListBuckets', 'PutBucket', 'ListObjects', 'PutObject', 'CopyObject', 'CompleteMultipartUpload', 'CreateMultipartUpload',
  'LifecycleStorageTierTransition', 'ListMultipartUploads', 'UploadPart', 'UploadPartCopy', 'ListParts', 'PutBucketEncryption',
  'PutBucketCors', 'PutBucketLifecycleConfiguration',
]);
const CLASS_B = new Set([
  'HeadBucket', 'HeadObject', 'GetObject', 'UsageSummary', 'GetBucketEncryption', 'GetBucketLocation', 'GetBucketCors',
  'GetBucketLifecycleConfiguration',
]);
export const opClass = (action: string) => (CLASS_A.has(action) ? 'A' : CLASS_B.has(action) ? 'B' : 'free');

async function call(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as { success?: boolean; errors?: { message: string }[]; result?: unknown; data?: unknown } | null;
  const errors = body?.errors?.map((e) => e.message).join('; ');
  if (!res.ok || !body || body.success === false || (errors && !body.data)) {
    throw new Error(`Cloudflare API ${res.status}${errors ? `: ${errors}` : ''}`);
  }
  return body;
}

const R2_QUERY = `query($account: String!, $bucket: String!, $monthStart: Time!, $weekStart: Time!, $now: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    storage: r2StorageAdaptiveGroups(limit: 6, filter: { bucketName: $bucket, datetime_geq: $weekStart, datetime_leq: $now }, orderBy: [datetime_DESC]) {
      max { objectCount payloadSize metadataSize } dimensions { datetime }
    }
    month: r2OperationsAdaptiveGroups(limit: 200, filter: { datetime_geq: $monthStart, datetime_leq: $now }) {
      sum { requests } dimensions { actionType actionStatus bucketName }
    }
    week: r2OperationsAdaptiveGroups(limit: 1000, filter: { bucketName: $bucket, datetime_geq: $weekStart, datetime_leq: $now }) {
      sum { requests } dimensions { date actionType actionStatus }
    }
  } }
}`;

interface OpRow { sum: { requests: number }; dimensions: { actionType: string; actionStatus: string; bucketName?: string; date?: string } }

export async function cloudflareHealth(config: Config) {
  const cf = config.cloudflare;
  if (!cf) return { configured: false, why: 'Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in backoffice/.env.' };
  return cached(`cloudflare:${cf.accountId}`, async () => {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const weekStart = new Date(now.getTime() - 7 * 86_400_000);
    const settle = async <T>(p: Promise<T>) => {
      try { return { ok: true as const, value: await p }; } catch (e) { return { ok: false as const, error: (e as Error).message }; }
    };
    const [r2, pages] = await Promise.all([
      settle((async () => {
        const body = await call(cf.token, '/graphql', {
          method: 'POST',
          body: JSON.stringify({
            query: R2_QUERY,
            variables: { account: cf.accountId, bucket: cf.bucket, monthStart: monthStart.toISOString(), weekStart: weekStart.toISOString(), now: now.toISOString() },
          }),
        });
        const acc = (body.data as { viewer: { accounts: Record<string, unknown>[] } }).viewer.accounts[0];
        if (!acc) throw new Error('No analytics for this account (check CLOUDFLARE_ACCOUNT_ID and the token’s Account Analytics permission).');
        // The newest sample can be partial (0 objects) while Cloudflare is still counting: the newest non-empty one.
        const samples = acc.storage as { max: Record<string, number>; dimensions: { datetime: string } }[];
        const storage = samples.find((s) => s.max.objectCount > 0) ?? samples[0] ?? null;
        // The allowance is per account, so every bucket's operations count.
        const month = { A: 0, B: 0, free: 0 };
        for (const r of acc.month as OpRow[]) month[opClass(r.dimensions.actionType)] += r.sum.requests;
        const days = new Map<string, { date: string; requests: number; errors: number }>();
        const failures = new Map<string, { action: string; status: string; requests: number }>();
        for (const r of acc.week as OpRow[]) {
          const d = r.dimensions.date!;
          const day = days.get(d) ?? { date: d, requests: 0, errors: 0 };
          day.requests += r.sum.requests;
          if (r.dimensions.actionStatus !== 'success') {
            day.errors += r.sum.requests;
            const k = `${r.dimensions.actionType} ${r.dimensions.actionStatus}`;
            const f = failures.get(k) ?? { action: r.dimensions.actionType, status: r.dimensions.actionStatus, requests: 0 };
            f.requests += r.sum.requests;
            failures.set(k, f);
          }
          days.set(d, day);
        }
        return {
          bucket: cf.bucket,
          storage: storage && { objects: storage.max.objectCount, bytes: storage.max.payloadSize + (storage.max.metadataSize ?? 0), at: storage.dimensions.datetime },
          month: { since: monthStart.toISOString(), classA: month.A, classB: month.B, free: month.free },
          limits: R2_FREE,
          days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
          failures: [...failures.values()].sort((a, b) => b.requests - a.requests),
        };
      })()),
      settle((async () => {
        const base = `/accounts/${cf.accountId}/pages/projects/${encodeURIComponent(cf.pagesProject)}`;
        const [project, deployments] = await Promise.all([call(cf.token, base), call(cf.token, `${base}/deployments?per_page=8`)]);
        const p = project.result as { name: string; subdomain: string; domains?: string[]; production_branch?: string };
        type Dep = {
          id: string; environment: string; created_on: string; url: string;
          latest_stage?: { name: string; status: string; ended_on: string | null };
          deployment_trigger?: { metadata?: { branch?: string; commit_hash?: string; commit_message?: string } };
        };
        return {
          project: p.name, domains: p.domains ?? [p.subdomain], productionBranch: p.production_branch ?? null,
          deployments: (deployments.result as Dep[]).map((d) => ({
            id: d.id.slice(0, 8), environment: d.environment, created: d.created_on, url: d.url,
            stage: d.latest_stage?.name ?? null, status: d.latest_stage?.status ?? null,
            branch: d.deployment_trigger?.metadata?.branch ?? null,
            commit: d.deployment_trigger?.metadata?.commit_hash?.slice(0, 7) ?? null,
            message: d.deployment_trigger?.metadata?.commit_message?.split('\n')[0] ?? null,
          })),
        };
      })()),
    ]);
    return { configured: true, at: now.toISOString(), r2, pages };
  });
}
