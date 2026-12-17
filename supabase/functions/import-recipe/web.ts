// Pure checks for what import-recipe fetches and stores: which addresses are
// on the public internet, how a page's bytes are decoded, which post a social
// link points at. No Deno APIs, so the logic tests run them under Node
// (_shared/logic/tests/importWeb.test.ts).

/** An IPv4 address written as one ("10.0.0.1"), as its four numbers. */
export function ipv4(h: string): number[] | null {
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** An IPv4 address that isn't a public unicast one (RFC 6890 special-purpose ranges). */
export function isPrivateIpv4([a, b, c]: number[]): boolean {
  return a === 0 // "this network"
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127) // carrier-grade NAT
    || (a === 169 && b === 254) // link-local, cloud metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && c === 0) // IETF protocol assignments
    || (a === 192 && b === 0 && c === 2) // TEST-NET-1
    || (a === 192 && b === 88 && c === 99) // 6to4 relay anycast
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19)) // benchmarking
    || (a === 198 && b === 51 && c === 100) // TEST-NET-2
    || (a === 203 && b === 0 && c === 113) // TEST-NET-3
    || a >= 224; // multicast, 240.0.0.0/4 reserved, 255.255.255.255 broadcast
}

/** An IPv6 address as its eight 16-bit words (with "::" and a dotted IPv4 tail expanded); null if malformed. */
export function ipv6Words(addr: string): number[] | null {
  let a = addr.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const tail = a.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const v4 = ipv4(tail[2]);
    if (!v4) return null;
    a = `${tail[1]}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = a.split('::');
  if (halves.length > 2) return null;
  const part = (s: string) => (s ? s.split(':') : []);
  const head = part(halves[0]);
  const rest = halves.length === 2 ? part(halves[1]) : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const words = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill('0'), ...rest];
  if (words.length !== 8 || !words.every((w) => /^[0-9a-f]{1,4}$/.test(w))) return null;
  return words.map((w) => parseInt(w, 16));
}

/**
 * An IPv6 address that isn't plainly on the public internet: unspecified,
 * loopback, IPv4-compatible or -mapped (judged by their IPv4), NAT64, 6to4
 * and Teredo (both tunnel to an IPv4 address of the sender's choosing),
 * documentation, discard, unique-local, link- and site-local, multicast.
 * Anything malformed counts as private.
 */
export function isPrivateIpv6(addr: string): boolean {
  const w = ipv6Words(addr);
  if (!w) return true;
  const v4 = (hi: number, lo: number) => [hi >> 8, hi & 255, lo >> 8, lo & 255];
  if (w.slice(0, 6).every((x) => x === 0)) return true; // ::, ::1, ::a.b.c.d
  if (w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) return isPrivateIpv4(v4(w[6], w[7])); // ::ffff:a.b.c.d
  if (w[0] === 0x64 && w[1] === 0xff9b) return w.slice(2, 6).some((x) => x !== 0) || isPrivateIpv4(v4(w[6], w[7])); // NAT64
  if (w[0] === 0x2002) return true; // 6to4
  if (w[0] === 0x2001 && w[1] === 0) return true; // Teredo
  if (w[0] === 0x2001 && w[1] === 0xdb8) return true; // documentation
  if (w[0] === 0x100 && w[1] === 0 && w[2] === 0 && w[3] === 0) return true; // discard
  return (w[0] & 0xfe00) === 0xfc00 // fc00::/7
    || (w[0] & 0xffc0) === 0xfe80 // fe80::/10
    || (w[0] & 0xffc0) === 0xfec0 // fec0::/10, site-local (deprecated)
    || (w[0] & 0xff00) === 0xff00; // multicast
}

/**
 * Public http(s) pages only: no localhost, internal names or private-network
 * addresses (the URL parser has already turned "0x7f.1" or "2130706433" into
 * 127.0.0.1). The name's addresses are checked separately, before each
 * request (resolvesPublic in index.ts).
 */
export function isPublicHttpUrl(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  try {
    const u = new URL(s.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase().replace(/\.$/, '');
    // No IPv6 literals at all (::1, fc00::/7, fe80::/10, ::ffff:10.0.0.1…): recipe sites have names.
    if (h.startsWith('[') || h.includes(':')) return false;
    const v4 = ipv4(h);
    if (v4) return !isPrivateIpv4(v4);
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
    return h.includes('.');
  } catch {
    return false;
  }
}

/** Whether the start of a body is an HTML page (for answers without a Content-Type). */
export function looksLikeHtml(head: Uint8Array): boolean {
  const text = new TextDecoder('latin1').decode(head.subarray(0, 1024)).replace(/^\uFEFF|^\u00EF\u00BB\u00BF/, '');
  return /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype\s+html|html|head|meta|title|body)\b/i.test(text);
}

/** A charset label TextDecoder knows, else null. */
function knownCharset(label: string | null | undefined): string | null {
  if (!label) return null;
  try {
    return new TextDecoder(label.trim().replace(/^["']|["']$/g, '')).encoding;
  } catch {
    return null;
  }
}

/**
 * The page as text, in the charset it declares: a byte-order mark first, then
 * the Content-Type header, then a <meta> in the first 4 KB; UTF-8 otherwise.
 */
export function decodeHtml(bytes: Uint8Array, contentType: string | null): string {
  let charset: string | null = null;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) charset = 'utf-8';
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) charset = 'utf-16be';
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) charset = 'utf-16le';
  charset ??= knownCharset(contentType?.match(/charset\s*=\s*("?)([^";,\s]+)\1/i)?.[2]);
  if (!charset) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
    charset = knownCharset(head.match(/<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i)?.[1]);
  }
  // A page can't be read as UTF-16 from a <meta> (it would have had to be ASCII to get there).
  if (!charset || (charset.startsWith('utf-16') && !(bytes[0] === 0xfe || bytes[0] === 0xff))) charset = 'utf-8';
  return new TextDecoder(charset).decode(bytes);
}

/** An address without query or fragment, its host lowercased without "www.", its path without a trailing slash. */
export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url.trim();
  }
}

/**
 * The post a social link points at, as a cache key: the Instagram shortcode,
 * the TikTok video id, else (share links, short links) the address without
 * its query, so "?utm=…" or "?x=1" can't make the same post a new one.
 */
export function postKey(platform: 'instagram' | 'tiktok', url: string): string {
  if (platform === 'instagram') {
    const m = url.match(/instagr(?:am\.com|\.am)\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)/i);
    if (m) return `instagram:${m[1]}`;
  } else {
    const m = url.match(/tiktok\.com\/(?:@[\w.-]+\/)?(?:video|photo|v)\/(\d+)/i);
    if (m) return `tiktok:${m[1]}`;
  }
  return `${platform}:${canonicalUrl(url)}`;
}

/** An absolute http(s) address (the shape only: stored links are opened by the app, never fetched here). */
export const isHttpUrl = (u: string) => /^https?:\/\/[^\s]+$/i.test(u);

/**
 * Where a photo may point: an http(s) address, a seed photo key, or a photo
 * this household uploaded (photo-upload's u/<household>/<uuid>.<webp|jpg>),
 * never another household's (no "..", no other prefix) nor a data:/file: URL.
 */
export function photoPathAllowed(path: string | null | undefined, householdId: string): boolean {
  if (!path) return true;
  if (isHttpUrl(path)) return true;
  if (path.includes('..') || path.includes('//')) return false;
  if (/^seed\/[\w./-]+$/.test(path)) return true;
  const own = path.match(/^u\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(webp|jpg)$/i);
  return !!own && own[1].toLowerCase() === householdId.toLowerCase();
}
