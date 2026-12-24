import { readApiCache, writeApiCache, saveCoverBuffer, hashKey } from './diskCache.js';
import type { ApiProxyRequest, ApiProxyResponse, CoverSaveResult } from './types.js';

const ALLOWED_HOSTS = new Set([
  'juicewrld.io',
  'api.genius.com',
  'images.genius.com',
  'images.rapgenius.com',
]);

// Polite rate limiter for juicewrld.io (API limit is 120/min; cap client at 100/min)
let jwNextAllowedAt = 0;
let jwRemaining = 120;
let jwResetAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForJuiceWrldSlot(): Promise<void> {
  const now = Date.now();
  if (jwRemaining <= 5 && jwResetAt > now) {
    await sleep(Math.min(15000, jwResetAt - now + 250));
  }
  const waitMs = jwNextAllowedAt - Date.now();
  if (waitMs > 0) {
    await sleep(waitMs);
  }
  jwNextAllowedAt = Date.now() + 620;
}

export async function proxyApiRequest(req: ApiProxyRequest): Promise<ApiProxyResponse> {
  let parsed: URL;
  try {
    parsed = new URL(req.url);
  } catch {
    return {
      ok: false,
      status: 400,
      statusText: 'Bad URL',
      contentType: 'text/plain',
      body: '',
      fromCache: false,
      etag: null,
      rateLimitRemaining: null,
      rateLimitReset: null,
      error: 'Invalid URL',
    };
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    return {
      ok: false,
      status: 403,
      statusText: 'Forbidden host',
      contentType: 'text/plain',
      body: '',
      fromCache: false,
      etag: null,
      rateLimitRemaining: null,
      rateLimitReset: null,
      error: `Host ${parsed.hostname} is not allowed`,
    };
  }

  const cacheKey = req.url;
  const cached = !req.bypassCache ? await readApiCache(cacheKey) : null;
  const now = Date.now();

  if (cached && cached.expiresAt > now) {
    return {
      ok: true,
      status: 200,
      statusText: 'OK (cached)',
      contentType: cached.contentType,
      body: cached.body,
      fromCache: true,
      etag: cached.etag,
      rateLimitRemaining: parsed.hostname === 'juicewrld.io' ? jwRemaining : null,
      rateLimitReset: parsed.hostname === 'juicewrld.io' ? jwResetAt : null,
    };
  }

  if (parsed.hostname === 'juicewrld.io') {
    await waitForJuiceWrldSlot();
  }

  const headers: Record<string, string> = {
    'User-Agent': '999VaultLinux/1.0 (+local-desktop-player)',
    Accept: 'application/json, text/plain, */*',
    ...(req.headers ?? {}),
  };

  if (cached?.etag) {
    headers['If-None-Match'] = cached.etag;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 14000);
    const res = await fetch(req.url, { headers, signal: controller.signal });
    clearTimeout(timeout);

    const remRaw = res.headers.get('ratelimit-remaining');
    const resetRaw = res.headers.get('ratelimit-reset');
    if (remRaw !== null && parsed.hostname === 'juicewrld.io') {
      const rem = parseInt(remRaw, 10);
      if (!Number.isNaN(rem)) jwRemaining = rem;
    }
    if (resetRaw !== null && parsed.hostname === 'juicewrld.io') {
      const rst = parseInt(resetRaw, 10);
      if (!Number.isNaN(rst)) {
        jwResetAt = rst > 1_000_000_000 ? rst * 1000 : Date.now() + rst * 1000;
      }
    }

    if (res.status === 304 && cached) {
      const ttlMs = req.ttlMs ?? 5 * 60 * 1000;
      await writeApiCache(cacheKey, { ...cached, expiresAt: Date.now() + ttlMs });
      return {
        ok: true,
        status: 200,
        statusText: 'Not Modified (cache refreshed)',
        contentType: cached.contentType,
        body: cached.body,
        fromCache: true,
        etag: cached.etag,
        rateLimitRemaining: parsed.hostname === 'juicewrld.io' ? jwRemaining : null,
        rateLimitReset: parsed.hostname === 'juicewrld.io' ? jwResetAt : null,
      };
    }

    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get('retry-after') ?? '5', 10);
      const wait = Math.max(1, Number.isNaN(retryAfter) ? 5 : retryAfter);
      if (parsed.hostname === 'juicewrld.io') {
        jwNextAllowedAt = Date.now() + wait * 1000;
      }
      return {
        ok: false,
        status: 429,
        statusText: 'Rate Limited',
        contentType: 'application/json',
        body: await res.text().catch(() => ''),
        fromCache: false,
        etag: null,
        rateLimitRemaining: 0,
        rateLimitReset: Date.now() + wait * 1000,
        error: `Rate limited. Retry after ${wait}s`,
      };
    }

    const body = await res.text();
    const contentType = res.headers.get('content-type') ?? 'application/json';
    const etag = res.headers.get('etag');

    if (res.ok) {
      const ttlMs = req.ttlMs ?? 10 * 60 * 1000;
      await writeApiCache(cacheKey, {
        etag,
        expiresAt: Date.now() + ttlMs,
        storedAt: Date.now(),
        contentType,
        body,
      });
    }

    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      contentType,
      body,
      fromCache: false,
      etag,
      rateLimitRemaining: parsed.hostname === 'juicewrld.io' ? jwRemaining : null,
      rateLimitReset: parsed.hostname === 'juicewrld.io' ? jwResetAt : null,
      error: res.ok ? undefined : `HTTP ${res.status}: ${res.statusText}`,
    };
  } catch (err) {
    // Graceful stale cache fallback when offline
    if (cached) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK (offline stale cache)',
        contentType: cached.contentType,
        body: cached.body,
        fromCache: true,
        etag: cached.etag,
        rateLimitRemaining: null,
        rateLimitReset: null,
      };
    }
    return {
      ok: false,
      status: 0,
      statusText: 'Network Error',
      contentType: 'text/plain',
      body: '',
      fromCache: false,
      etag: null,
      rateLimitRemaining: null,
      rateLimitReset: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function downloadRemoteCover(url: string): Promise<CoverSaveResult> {
  const parsed = new URL(url);
  const hostAllowed = ALLOWED_HOSTS.has(parsed.hostname) || parsed.hostname.endsWith('.juicewrld.io');
  if (parsed.protocol !== 'https:' || !hostAllowed) {
    throw new Error(`Cover host not allowed: ${parsed.hostname}`);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  const res = await fetch(url, {
    headers: { 'User-Agent': '999VaultLinux/1.0' },
    signal: controller.signal,
  });
  clearTimeout(timeout);
  if (!res.ok) {
    throw new Error(`Failed downloading cover: HTTP ${res.status}`);
  }
  const arr = await res.arrayBuffer();
  const buf = Buffer.from(arr);
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
  const cacheKey = await saveCoverBuffer(buf, ext, `remote_${hashKey(url)}`);
  const { resolveCoverFilePath } = await import('./diskCache.js');
  const filePath = (await resolveCoverFilePath(cacheKey)) ?? '';
  return {
    cacheKey,
    mediaUrl: `vault-media://art/${cacheKey}`,
    filePath,
  };
}
