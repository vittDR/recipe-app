// Fetching pages and pictures the person pointed us at (a recipe site, an
// Instagram or TikTok post) without letting a link reach anything else.
//
//   - http(s) only, standard ports, no user:password@, no private or local
//     addresses: checked on the first address AND on every redirect, which is
//     followed by hand (a public page can redirect to an internal one);
//   - optionally, only some hosts (Instagram's and TikTok's own, their CDNs);
//   - optionally, what the host name resolves to must be public too;
//   - one deadline for the whole chain, a byte limit read as it streams (a
//     huge or endless response never fills memory), and the content types
//     expected.
// Platform-free: the edge functions pass Deno's fetch and DNS, tests a fake.

export type FetchErrorCode =
  | 'blocked_url' | 'too_many_redirects' | 'http_error' | 'timeout' | 'too_large' | 'bad_type' | 'network';

export class FetchError extends Error {
  readonly code: FetchErrorCode;
  /** The HTTP status, for 'http_error'. */
  readonly status: number | null;
  constructor(code: FetchErrorCode, status: number | null = null, detail = '') {
    super(`${code}${status ? `_${status}` : ''}${detail ? `: ${detail}` : ''}`);
    this.name = 'FetchError';
    this.code = code;
    this.status = status;
  }
}

/** An IPv4 address in a private, loopback, link-local, shared, multicast or reserved range. */
function isPrivateIPv4(h: string): boolean {
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) // carrier-grade NAT
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0)
    || (a === 198 && (b === 18 || b === 19));
}

/** An address (as DNS returns it) that isn't on the public internet. */
export function isPrivateAddress(ip: string): boolean {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (a.includes(':')) {
    const v4 = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4) return isPrivateIPv4(v4[1]);
    return a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || /^ff/.test(a);
  }
  return isPrivateIPv4(a);
}

/** A public http(s) address: no local or private host, no IP literal for IPv6, no credentials, standard ports. */
export function isPublicHttpUrl(s: unknown): s is string {
  let u: URL;
  try {
    u = new URL(String(s));
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== '80' && u.port !== '443') return false;
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!h.includes('.') || h.includes(':') || h.startsWith('[')) return false;
  if (h === 'localhost' || /\.(local|localhost|internal|intranet|lan|home|corp|arpa)$/.test(h)) return false;
  // The URL parser has already turned 2130706433, 0x7f.1 and 127.1 into 127.0.0.1.
  return !isPrivateIPv4(h);
}

export interface SafeFetchOptions {
  /** Hosts allowed, on the first address and every redirect. Default: any public host. */
  allowHost?: (host: string) => boolean;
  /** The whole chain, redirects and body included. */
  timeoutMs: number;
  maxBytes: number;
  /** Over maxBytes: keep the start (a page) instead of failing (a picture). */
  truncate?: boolean;
  /** Content types accepted; a missing one is accepted only with `allowMissingType`. */
  accept: RegExp;
  allowMissingType?: boolean;
  maxRedirects?: number;
  headers?: Record<string, string>;
  /** What a host name resolves to; any private address blocks the fetch. Failures to resolve don't. */
  resolve?: (host: string) => Promise<string[]>;
  fetchImpl?: typeof fetch;
}

export interface SafeResponse {
  /** Where the chain ended. */
  url: string;
  bytes: Uint8Array;
  contentType: string;
  truncated: boolean;
}

async function checkHost(url: URL, opts: SafeFetchOptions): Promise<void> {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!isPublicHttpUrl(url.href)) throw new FetchError('blocked_url', null, host);
  if (opts.allowHost && !opts.allowHost(host)) throw new FetchError('blocked_url', null, host);
  if (opts.resolve) {
    const addresses = await opts.resolve(host).catch(() => [] as string[]);
    if (addresses.some(isPrivateAddress)) throw new FetchError('blocked_url', null, `${host} resolves privately`);
  }
}

async function readCapped(res: Response, maxBytes: number, truncate: boolean): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const declared = Number(res.headers.get('content-length') ?? NaN);
  if (!truncate && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new FetchError('too_large');
  }
  if (!res.body) return { bytes: new Uint8Array(), truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > maxBytes) {
      await reader.cancel().catch(() => undefined);
      if (!truncate) throw new FetchError('too_large');
      chunks.push(value.subarray(0, maxBytes - size));
      size = maxBytes;
      truncated = true;
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return { bytes, truncated };
}

/** Fetches `url` under the rules above; throws a FetchError for anything else. */
export async function safeFetch(url: string, opts: SafeFetchOptions): Promise<SafeResponse> {
  const doFetch = opts.fetchImpl ?? fetch;
  const signal = AbortSignal.timeout(opts.timeoutMs);
  const maxRedirects = opts.maxRedirects ?? 5;
  let current: URL;
  try {
    current = new URL(url);
  } catch {
    throw new FetchError('blocked_url');
  }
  try {
    for (let hop = 0; ; hop++) {
      await checkHost(current, opts);
      const res = await doFetch(current.href, { redirect: 'manual', signal, headers: opts.headers });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => undefined);
        const location = res.headers.get('location');
        if (!location) throw new FetchError('http_error', res.status);
        if (hop >= maxRedirects) throw new FetchError('too_many_redirects');
        current = new URL(location, current);
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw new FetchError('http_error', res.status);
      }
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (contentType ? !opts.accept.test(contentType) : !opts.allowMissingType) {
        await res.body?.cancel().catch(() => undefined);
        throw new FetchError('bad_type', null, contentType);
      }
      const { bytes, truncated } = await readCapped(res, opts.maxBytes, !!opts.truncate);
      return { url: current.href, bytes, contentType, truncated };
    }
  } catch (e) {
    if (e instanceof FetchError) throw e;
    if (signal.aborted) throw new FetchError('timeout');
    throw new FetchError('network', null, e instanceof Error ? e.message : String(e));
  }
}

/** Follows redirects only, to learn where a short or share link leads; the last page isn't read. */
export async function resolveRedirects(url: string, opts: Omit<SafeFetchOptions, 'maxBytes' | 'accept'>): Promise<string> {
  return (await safeFetch(url, { ...opts, maxBytes: 1, truncate: true, accept: /./, allowMissingType: true })).url;
}

/** A page's text, in the charset it declares (UTF-8 otherwise). */
export function decodeText(res: SafeResponse): string {
  const charset = res.contentType.match(/charset=["']?([\w-]+)/)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(res.bytes);
  } catch {
    return new TextDecoder('utf-8').decode(res.bytes);
  }
}
