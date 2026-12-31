import { protocol } from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { parseFile } from 'music-metadata';
import { resolveCoverFilePath, saveCoverBuffer } from './diskCache.js';

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.opus']);
const IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

function detectImageMime(buffer: Buffer, fallbackExt: string): string {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).toString('ascii') === 'GIF') {
    return 'image/gif';
  }
  return IMAGE_MIME[fallbackExt.toLowerCase()] ?? 'image/jpeg';
}

const AUDIO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
};

const allowedRoots = new Set<string>();
const allowedExtraFiles = new Set<string>();
const STEMS_CACHE_ROOT = path.resolve(path.join(os.homedir(), '.cache', '999-vault', 'stems'));

export function setAllowedLibraryRoots(roots: string[]): void {
  allowedRoots.clear();
  for (const r of roots) {
    if (r) allowedRoots.add(path.resolve(r));
  }
}

export function allowExtraAudioFile(filePath: string): void {
  allowedExtraFiles.add(path.resolve(filePath));
}

// =========================================================================
//  PATH ALLOWLIST — BECAUSE `decodeURIComponent` CANNOT BE TRUSTED
// =========================================================================
//  Track filenames in the wild contain `%25`, literal `?`, `#fragments`,
//  parentheses, apostrophes, emoji, and occasionally someone's attempt at
//  path traversal (`../../etc/passwd`).
//
//  Always resolve against `allowedRoots`, `allowedExtraFiles`, or the read-only
//  `STEMS_CACHE_ROOT` with a trailing `path.sep` check — otherwise a sibling
//  directory like `/home/user/Music-evil` matches `/home/user/Music` via
//  naive `startsWith()` and everyone has a very bad afternoon.
// =========================================================================
export function isPathAllowed(targetPath: string): boolean {
  const resolved = path.resolve(targetPath);
  if (allowedExtraFiles.has(resolved)) return true;
  if (resolved === STEMS_CACHE_ROOT || resolved.startsWith(STEMS_CACHE_ROOT + path.sep)) {
    return true;
  }
  if (allowedRoots.size === 0) return false;
  for (const root of allowedRoots) {
    if (resolved === root || resolved.startsWith(root + path.sep)) {
      return true;
    }
  }
  return false;
}

export function decodeBase64UrlPath(encoded: string): string {
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function encodeBase64UrlPath(filePath: string): string {
  return Buffer.from(filePath, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function encodeVaultAudioUrl(filePath: string): string {
  return `vault-audio://stream?path=${encodeURIComponent(filePath)}`;
}

export function getAudioMimeType(filePath: string): string {
  return AUDIO_MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

// MUST execute BEFORE `app.whenReady()`. Call this too late and Electron
// treats `vault-audio://` as an opaque untrusted origin — cue CORS failures,
// broken `Range` seeking, and Web Audio refusing to read a single sample.
export function registerVaultScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'vault-audio',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
      },
    },
    {
      scheme: 'vault-media',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
      },
    },
  ]);
}

// Convert Node ReadStream (512KB highWaterMark) to Web ReadableStream AND wire
// `AbortSignal` cleanup. Chromium fires and aborts dozens of byte-range
// probes every time you scrub a track — forget to `destroy()` the underlying
// Node stream on abort and Linux quietly leaks file descriptors until your
// process hits `EMFILE` and refuses to play anything at all.
function createAbortableWebStream(
  filePath: string,
  options: { start?: number; end?: number },
  signal?: AbortSignal
): ReadableStream<Uint8Array> {
  const nodeStream = fs.createReadStream(filePath, {
    ...options,
    highWaterMark: 512 * 1024,
  });

  const cleanup = () => {
    if (!nodeStream.destroyed) nodeStream.destroy();
  };

  if (signal) {
    if (signal.aborted) {
      cleanup();
    } else {
      signal.addEventListener('abort', cleanup, { once: true });
      nodeStream.once('close', () => signal.removeEventListener('abort', cleanup));
    }
  }

  return Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
}

async function handleAudioFileStream(
  filePath: string,
  request: Request,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const ext = path.extname(filePath).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(ext) || !isPathAllowed(filePath)) {
    return new Response('Forbidden audio path', { status: 403, headers: corsHeaders });
  }

  let stat: fs.Stats;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return new Response('Audio file not found', { status: 404, headers: corsHeaders });
  }
  if (!stat.isFile()) {
    return new Response('Audio file not found', { status: 404, headers: corsHeaders });
  }

  const totalSize = stat.size;
  const mimeType = getAudioMimeType(filePath);
  const rangeHeader = request.headers.get('range');

  if (request.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': mimeType,
        'Content-Length': String(totalSize),
        'Accept-Ranges': 'bytes',
      },
    });
  }

  // =========================================================================
  //  RFC 7233 HTTP `Range: bytes=start-end` — OFF BY ONE = DEAD SEEKBAR
  // =========================================================================
  //  Get this wrong by even ONE byte and Chromium either refuses to seek
  //  completely, hangs buffering at 0:00, or reads past EOF into silence:
  //    - `end` is INCLUSIVE, so `chunkSize = end - start + 1` (NOT end - start).
  //    - Status MUST be `206` for partial slices and `200` for full files.
  //    - Out-of-bounds slices MUST return `416` with `bytes */${totalSize}`.
  //    - Always send `Accept-Ranges: bytes` or seeking gets disabled silently.
  //
  //  Test seeking to 99% of a massive WAV before ever claiming this works.
  // =========================================================================
  if (rangeHeader) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const requestedEnd = match[2] ? parseInt(match[2], 10) : totalSize - 1;
      const end = Math.min(requestedEnd, totalSize - 1);

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        return new Response(null, {
          status: 416,
          headers: {
            ...corsHeaders,
            'Content-Range': `bytes */${totalSize}`,
          },
        });
      }

      const chunkSize = end - start + 1;
      const stream = createAbortableWebStream(filePath, { start, end }, request.signal);
      return new Response(stream, {
        status: 206,
        headers: {
          ...corsHeaders,
          'Content-Type': mimeType,
          'Content-Length': String(chunkSize),
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, max-age=60',
        },
      });
    }
  }

  const stream = createAbortableWebStream(filePath, {}, request.signal);
  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': mimeType,
      'Content-Length': String(totalSize),
      'Accept-Ranges': 'bytes',
    },
  });
}

// Prefer `?path=` query param over raw pathname because Linux filenames
// regularly contain `#`, `?`, spaces, brackets, and Unicode that `new URL()`
// otherwise eats as fragments or query delimiters. Keep the legacy pathname
// fallback strictly for older cached URLs.
export function extractVaultAudioPath(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === 'stream') {
      const qPath = parsed.searchParams.get('path');
      return qPath ? qPath : null;
    }
    // Support vault-audio://file/<encoded-path> and legacy vault-audio://<encoded-path>
    const rawPath = parsed.pathname.replace(/^\/+/, '');
    if (!rawPath) return null;
    const decoded = decodeURIComponent(rawPath);
    return decoded.startsWith('/') ? decoded : `/${decoded}`;
  } catch {
    return null;
  }
}

async function handleCoverArtRequest(
  url: URL,
  request: Request,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const rawKey = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  let coverPath = await resolveCoverFilePath(rawKey);

  if (coverPath) {
    const ext = path.extname(coverPath).toLowerCase();
    const buf = await fsp.readFile(coverPath);
    const mime = detectImageMime(buf, ext);
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': mime,
        'Content-Length': String(buf.length),
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  // Self-healing fallback: if cover cache was pruned/evicted, re-extract from local audio file
  const trackPathParam = url.searchParams.get('trackPath');
  if (trackPathParam) {
    const trackPath = path.resolve(trackPathParam);
    if (isPathAllowed(trackPath) && AUDIO_EXTENSIONS.has(path.extname(trackPath).toLowerCase())) {
      try {
        const meta = await parseFile(trackPath, { duration: false, skipCovers: false });
        const pic = meta.common.picture?.[0];
        if (pic?.data && pic.data.length > 0) {
          const buf = Buffer.from(pic.data);
          const ext = pic.format?.includes('png')
            ? 'png'
            : pic.format?.includes('webp')
              ? 'webp'
              : pic.format?.includes('gif')
                ? 'gif'
                : 'jpg';
          const stem = rawKey.replace(/\.[^.]+$/, '') || undefined;
          await saveCoverBuffer(buf, ext, stem).catch(() => {});
          const mime = detectImageMime(buf, `.${ext}`);
          return new Response(new Uint8Array(buf), {
            status: 200,
            headers: {
              ...corsHeaders,
              'Content-Type': mime,
              'Content-Length': String(buf.length),
              'Cache-Control': 'public, max-age=86400',
            },
          });
        }
      } catch {
        // fall through to 404
      }
    }
  }

  void request;
  return new Response('Cover not found', { status: 404, headers: corsHeaders });
}

async function handleRemoteMediaProxy(
  url: URL,
  request: Request,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const rawTarget = url.searchParams.get('url');
  if (!rawTarget) {
    return new Response('Missing target url', { status: 400, headers: corsHeaders });
  }
  let target: URL;
  try {
    target = new URL(rawTarget);
  } catch {
    return new Response('Invalid target url', { status: 400, headers: corsHeaders });
  }

  const hostOk = target.hostname === 'juicewrld.io' || target.hostname.endsWith('.juicewrld.io');
  if (target.protocol !== 'https:' || !hostOk) {
    return new Response('Forbidden media proxy host', { status: 403, headers: corsHeaders });
  }

  const fwdHeaders: Record<string, string> = {
    'User-Agent': '999VaultLinux/1.0 (+local-desktop-player)',
    Referer: 'https://juicewrld.io/',
    Origin: 'https://juicewrld.io',
  };
  const range = request.headers.get('range');
  if (range) fwdHeaders.Range = range;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const onAbort = () => controller.abort();
  request.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const upstream = await fetch(target.toString(), {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: fwdHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onAbort);

    const outHeaders: Record<string, string> = {
      ...corsHeaders,
      'Cache-Control': 'public, max-age=3600',
    };
    const copyHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
    for (const h of copyHeaders) {
      const val = upstream.headers.get(h);
      if (val) outHeaders[h] = val;
    }

    return new Response(request.method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch (err) {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onAbort);
    const msg = err instanceof Error ? err.message : 'Upstream media proxy failed';
    return new Response(msg, { status: 502, headers: corsHeaders });
  }
}

export function registerVaultProtocolHandlers(): void {
  const corsHeaders: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };

  // Primary bulletproof local audio streaming protocol (+ art alias)
  protocol.handle('vault-audio', async (request) => {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders });
      }
      const url = new URL(request.url);
      if (url.hostname === 'art') {
        return handleCoverArtRequest(url, request, corsHeaders);
      }
      const filePath = extractVaultAudioPath(request.url);
      if (!filePath) {
        return new Response('Missing audio path', { status: 400, headers: corsHeaders });
      }
      return handleAudioFileStream(filePath, request, corsHeaders);
    } catch (err) {
      console.error('[protocol] vault-audio error:', err);
      return new Response('Audio stream error', { status: 500, headers: corsHeaders });
    }
  });

  // Artwork, remote media proxy & legacy audio streaming protocol
  protocol.handle('vault-media', async (request) => {
    try {
      const url = new URL(request.url);

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      if (url.hostname === 'art') {
        return handleCoverArtRequest(url, request, corsHeaders);
      }

      if (url.hostname === 'proxy') {
        return handleRemoteMediaProxy(url, request, corsHeaders);
      }

      if (url.hostname === 'audio') {
        const encoded = url.pathname.replace(/^\/+/, '');
        const filePath = decodeBase64UrlPath(encoded);
        return handleAudioFileStream(filePath, request, corsHeaders);
      }

      return new Response('Unknown vault-media resource', { status: 404, headers: corsHeaders });
    } catch (err) {
      console.error('[protocol] vault-media error:', err);
      return new Response('Media stream error', { status: 500, headers: corsHeaders });
    }
  });
}
