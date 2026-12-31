import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WORD_SYNC_MODEL_ID,
  WORD_SYNC_ENGINE_VERSION,
  type WordSyncEnvironmentStatus,
  type WordSyncModelSpec,
  type WordSyncModelStatus,
  type WordSyncProgressEvent,
} from '../src/audio/lyricSyncTypes.js';
import { getGpuLockOwner } from './gpuLock.js';

const INSTALLER_DIR = path.dirname(fileURLToPath(import.meta.url));

export const MMS_300M_REVISION = '49402e9577b1158620820667c218cd494cc44486';
const MMS_300M_BASE_URL = `https://huggingface.co/MahmoudAshraf/mms-300m-1130-forced-aligner/resolve/${MMS_300M_REVISION}`;

/**
 * Verified HuggingFace model registry (live API + HEAD verified on 2026-12-30).
 * Renderer passes ONLY `modelId`; URLs, revisions, sizes, and SHA-256 digests are allowlisted here.
 */
export const WORD_SYNC_MODEL_REGISTRY: readonly WordSyncModelSpec[] = [
  {
    id: DEFAULT_WORD_SYNC_MODEL_ID,
    name: 'MMS-300M CTC Forced Aligner',
    repoId: 'MahmoudAshraf/mms-300m-1130-forced-aligner',
    revision: MMS_300M_REVISION,
    license: 'CC-BY-NC 4.0',
    description:
      'Multilingual Wav2Vec2/MMS-300M forced aligner tuned for crisp word boundaries on slang, ad-libs, and long studio sessions. Zero sox/uroman needed.',
    recommended: true,
    totalBytes: 1261934082,
    files: [
      {
        filename: 'config.json',
        sizeBytes: 2076,
        url: `${MMS_300M_BASE_URL}/config.json`,
      },
      {
        filename: 'preprocessor_config.json',
        sizeBytes: 211,
        url: `${MMS_300M_BASE_URL}/preprocessor_config.json`,
      },
      {
        filename: 'vocab.json',
        sizeBytes: 286,
        url: `${MMS_300M_BASE_URL}/vocab.json`,
      },
      {
        filename: 'tokenizer_config.json',
        sizeBytes: 1047,
        url: `${MMS_300M_BASE_URL}/tokenizer_config.json`,
      },
      {
        filename: 'special_tokens_map.json',
        sizeBytes: 74,
        url: `${MMS_300M_BASE_URL}/special_tokens_map.json`,
      },
      {
        filename: 'model.safetensors',
        sizeBytes: 1261930388,
        url: `${MMS_300M_BASE_URL}/model.safetensors`,
        sha256: '9aa5229a1af4d7714285cfa14bcaab6af2a39a9e810b475722b24975d5cb1dab',
      },
    ],
  },
] as const;

export const MIN_DISK_BYTES_ROCM = 6 * 1024 * 1024 * 1024; // 6 GB
export const MIN_DISK_BYTES_CPU = 2.5 * 1024 * 1024 * 1024; // 2.5 GB

export interface WordSyncPaths {
  configDir: string;
  venvDir: string;
  venvPython: string;
  modelsDir: string;
  manifestPath: string;
  cacheDir: string;
  aiStemsVenvDir: string;
}

export interface EngineManifest {
  engineVersion: number;
  backend: 'rocm' | 'cuda' | 'cpu';
  gpuActive: boolean;
  gpuName: string | null;
  runtimeLabel: string | null;
  pythonVersion: string;
  selfTestOk: boolean;
  installedAt: number;
  activeModelId: string;
  rocmSeries?: string | null;
}

export function getWordSyncPaths(overrides?: {
  configDir?: string;
  cacheDir?: string;
  aiStemsVenvDir?: string;
}): WordSyncPaths {
  const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  const xdgCache = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
  const configDir = overrides?.configDir ?? path.join(xdgConfig, '999-vault-linux');
  const venvDir = path.join(configDir, 'word-sync-venv');
  const modelsDir = path.join(configDir, 'word-sync-models');
  const binDir = process.platform === 'win32' ? 'Scripts' : 'bin';
  const ext = process.platform === 'win32' ? '.exe' : '';
  return {
    configDir,
    venvDir,
    venvPython: path.join(venvDir, binDir, `python${ext}`),
    modelsDir,
    manifestPath: path.join(venvDir, 'engine-manifest.json'),
    cacheDir: overrides?.cacheDir ?? path.join(xdgCache, '999-vault', 'lyric-sync'),
    aiStemsVenvDir: overrides?.aiStemsVenvDir ?? path.join(configDir, 'venv'),
  };
}

export function getModelSpecById(modelId: string | undefined | null): WordSyncModelSpec | null {
  if (!modelId || typeof modelId !== 'string') return null;
  return WORD_SYNC_MODEL_REGISTRY.find((m) => m.id === modelId.trim()) ?? null;
}

/**
 * Canonical containment check strictly appending `path.sep` so sibling prefix attacks
 * (e.g. `/config/word-sync-models-evil/...`) and `../` escapes are always rejected.
 */
export async function assertContainedInRoot(targetPath: string, rootPath: string): Promise<string> {
  const absRoot = path.resolve(rootPath);
  let realRoot: string;
  try {
    realRoot = await fsp.realpath(absRoot);
  } catch {
    realRoot = absRoot;
  }

  const absTarget = path.resolve(targetPath);
  let realTarget: string;
  try {
    realTarget = await fsp.realpath(absTarget);
  } catch {
    // Target may not exist yet: canonicalize its closest existing parent
    let probe = absTarget;
    const tail: string[] = [];
    while (probe !== path.dirname(probe)) {
      tail.unshift(path.basename(probe));
      probe = path.dirname(probe);
      try {
        const parentReal = await fsp.realpath(probe);
        realTarget = path.join(parentReal, ...tail);
        break;
      } catch {
        // climb up
      }
    }
    realTarget = realTarget! ?? absTarget;
  }

  if (realTarget === realRoot) {
    return realTarget;
  }
  if (!realTarget.startsWith(realRoot + path.sep)) {
    throw new Error(`Path escapes allowed directory: ${targetPath}`);
  }
  return realTarget;
}

/**
 * Resolves `python/word_aligner.py` across dev checkout, `asarUnpack`, and `extraResources`.
 */
// Scar from commit `f9d3019`: ESM main bundle has NO `__dirname`, AND
// once electron-builder packs everything into `app.asar`, Python cannot
// execute a script trapped inside an asar archive like a genie in a bottle.
// Derive from `import.meta.url` and prefer `app.asar.unpacked` — or enjoy
// "works in dev, explodes instantaneously in packaged build".
export function resolveWordAlignerScriptPath(opts?: {
  appPath?: string;
  resourcesPath?: string;
  existsSyncFn?: (p: string) => boolean;
}): string {
  const exists = opts?.existsSyncFn ?? ((p: string) => fs.existsSync(p));
  const candidates: string[] = [];
  const runtimeResourcesPath =
    opts?.resourcesPath ??
    (opts?.appPath ? undefined : (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath);

  if (opts?.appPath) {
    if (opts.appPath.includes("app.asar") && !opts.appPath.includes("app.asar.unpacked")) {
      const unpackedAppPath = opts.appPath.endsWith("app.asar")
        ? `${opts.appPath}.unpacked`
        : opts.appPath.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
      candidates.push(path.join(unpackedAppPath, "python", "word_aligner.py"));
    }
    candidates.push(path.join(opts.appPath, "python", "word_aligner.py"));
  }
  if (runtimeResourcesPath) {
    candidates.push(path.join(runtimeResourcesPath, "app.asar.unpacked", "python", "word_aligner.py"));
    candidates.push(path.join(runtimeResourcesPath, "python", "word_aligner.py"));
  }

  // Fallback relative to cwd / compiled dist-electron directory (prefer unpacked outside app.asar)
  candidates.push(path.resolve(process.cwd(), "python", "word_aligner.py"));
  const installerFallback = path.resolve(INSTALLER_DIR, "..", "python", "word_aligner.py");
  if (installerFallback.includes(`${path.sep}app.asar${path.sep}`)) {
    candidates.push(installerFallback.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`));
  }
  candidates.push(installerFallback);

  for (const cand of candidates) {
    if (exists(cand)) return cand;
  }
  return candidates[0] ?? path.resolve("python", "word_aligner.py");
}

function isAllowedDefaultDownloadUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const h = parsed.hostname.toLowerCase();
  return h === 'huggingface.co' || h.endsWith('.huggingface.co') || h.endsWith('.hf.co');
}

export interface HardenedDownloadOptions {
  url: string;
  destPath: string;
  allowedRootDir: string;
  expectedSizeBytes?: number;
  expectedSha256?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxRetries?: number;
  maxRedirects?: number;
  onProgress?: (info: { downloadedBytes: number; totalBytes: number; speedBps: number; etaSec: number | null }) => void;
  /** Test-only host allowlist predicate (never wired from renderer IPC!). */
  urlAllowlistFn?: (url: string) => boolean;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Download cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Download cancelled'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function parseContentRangeStart(header: string | undefined): number | null {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+|\*)\/(\d+|\*)$/i.exec(header.trim());
  if (!match) return null;
  const start = parseInt(match[1]!, 10);
  return Number.isFinite(start) ? start : null;
}

function parseRetryAfterSec(header: string | undefined): number {
  if (!header) return 2;
  const trimmed = header.trim();
  const num = parseInt(trimmed, 10);
  if (Number.isFinite(num) && /^\d+$/.test(trimmed)) {
    return Math.max(1, Math.min(60, num));
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
    return Math.max(1, Math.min(60, diffSec));
  }
  return 2;
}

/**
 * Hardened streaming file downloader with:
 * - Strict initial URL + redirect host allowlisting (max 8 hops)
 * - `Accept-Encoding: identity`
 * - `<dest>.part` + HTTP `Range` resume (`206` Content-Range verification, `200` restart, `416` check/restart once)
 * - `429 Retry-After` honoring (clamped 1..60s) + transient `5xx`/network exponential backoff
 * - Final size & SHA-256 verification + `fsync` + atomic `rename`
 * - Cancel deletes `.part` cleanly
 */
export async function downloadFileHardened(opts: HardenedDownloadOptions): Promise<{
  bytesWritten: number;
  sha256: string;
}> {
  const allowUrl = opts.urlAllowlistFn ?? isAllowedDefaultDownloadUrl;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const maxRetries = opts.maxRetries ?? 3;
  const maxRedirects = opts.maxRedirects ?? 8;

  await assertContainedInRoot(opts.destPath, opts.allowedRootDir);
  await fsp.mkdir(path.dirname(opts.destPath), { recursive: true });
  const partPath = `${opts.destPath}.part`;
  await assertContainedInRoot(partPath, opts.allowedRootDir);

  if (!allowUrl(opts.url)) {
    throw new Error(`Disallowed download URL: ${opts.url}`);
  }

  let retried416 = false;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (opts.signal?.aborted) {
      await fsp.unlink(partPath).catch(() => {});
      throw new Error('Download cancelled');
    }

    try {
      let existingOffset = 0;
      try {
        const st = await fsp.stat(partPath);
        if (st.isFile() && st.size > 0) existingOffset = st.size;
      } catch {
        existingOffset = 0;
      }

      if (opts.expectedSizeBytes && existingOffset === opts.expectedSizeBytes && !retried416) {
        // Already completely present in .part — jump straight to integrity verification
        const sha = await computeFileSha256(partPath);
        if (!opts.expectedSha256 || sha === opts.expectedSha256.toLowerCase()) {
          const fh = await fsp.open(partPath, 'r+');
          await fh.sync();
          await fh.close();
          await fsp.rename(partPath, opts.destPath);
          return { bytesWritten: existingOffset, sha256: sha };
        }
        await fsp.unlink(partPath).catch(() => {});
        existingOffset = 0;
      }

      let currentUrl = opts.url;
      let hop = 0;

      const outcome = await new Promise<
        | { kind: 'done'; bytes: number }
        | { kind: 'retry_after'; waitMs: number; reason: string }
        | { kind: 'restart_from_zero'; reason: string }
        | { kind: 'verify_existing' }
      >((resolve, reject) => {
        let reqRef: http.ClientRequest | null = null;
        let finished = false;

        const onAbort = () => {
          if (finished) return;
          finished = true;
          try {
            reqRef?.destroy(new Error('Download cancelled'));
          } catch {
            // ignore
          }
          reject(new Error('Download cancelled'));
        };
        opts.signal?.addEventListener('abort', onAbort, { once: true });

        const cleanupAbort = () => opts.signal?.removeEventListener('abort', onAbort);

        const doRequest = (targetUrl: string): void => {
          if (!allowUrl(targetUrl)) {
            finished = true;
            cleanupAbort();
            reject(new Error(`Disallowed redirect host: ${targetUrl}`));
            return;
          }

          const parsed = new URL(targetUrl);
          const client = parsed.protocol === 'http:' ? http : https;
          const headers: Record<string, string> = {
            'Accept-Encoding': 'identity',
            'User-Agent': '999VaultLinux/1.3 (+local-word-sync)',
          };
          if (existingOffset > 0) {
            headers.Range = `bytes=${existingOffset}-`;
          }

          const req = client.request(parsed, { method: 'GET', headers }, (res) => {
            const status = res.statusCode ?? 0;

            if (status === 301 || status === 302 || status === 307 || status === 308) {
              res.resume();
              const location = res.headers.location;
              if (!location) {
                finished = true;
                cleanupAbort();
                reject(new Error(`HTTP ${status} redirect missing Location header`));
                return;
              }
              hop += 1;
              if (hop > maxRedirects) {
                finished = true;
                cleanupAbort();
                reject(new Error(`Exceeded max redirects (${maxRedirects})`));
                return;
              }
              let nextUrl: string;
              try {
                nextUrl = new URL(location, targetUrl).toString();
              } catch {
                finished = true;
                cleanupAbort();
                reject(new Error(`Malformed redirect Location: ${location}`));
                return;
              }
              currentUrl = nextUrl;
              doRequest(currentUrl);
              return;
            }

            if (status === 429) {
              res.resume();
              const waitSec = parseRetryAfterSec(res.headers['retry-after']);
              finished = true;
              cleanupAbort();
              resolve({
                kind: 'retry_after',
                waitMs: waitSec * 1000,
                reason: `HTTP 429 Too Many Requests (Retry-After ${waitSec}s)`,
              });
              return;
            }

            if (status === 416) {
              res.resume();
              finished = true;
              cleanupAbort();
              if (opts.expectedSizeBytes && existingOffset === opts.expectedSizeBytes) {
                resolve({ kind: 'verify_existing' });
              } else {
                resolve({ kind: 'restart_from_zero', reason: 'HTTP 416 range not satisfiable' });
              }
              return;
            }

            if (status >= 500 && status <= 599) {
              res.resume();
              finished = true;
              cleanupAbort();
              resolve({
                kind: 'retry_after',
                waitMs: Math.min(8000, 750 * Math.pow(2, attempt)),
                reason: `HTTP ${status} server error`,
              });
              return;
            }

            if (status !== 200 && status !== 206) {
              res.resume();
              finished = true;
              cleanupAbort();
              reject(new Error(`HTTP ${status} downloading ${path.basename(opts.destPath)}`));
              return;
            }

            let appendMode = false;
            let bytesNow = 0;

            if (status === 206) {
              const rangeStart = parseContentRangeStart(res.headers['content-range']);
              if (existingOffset > 0 && rangeStart !== existingOffset) {
                res.resume();
                finished = true;
                cleanupAbort();
                resolve({
                  kind: 'restart_from_zero',
                  reason: `Content-Range mismatch (got ${rangeStart}, expected ${existingOffset})`,
                });
                return;
              }
              appendMode = existingOffset > 0;
              bytesNow = existingOffset;
            } else {
              // 200 OK always starts cleanly from byte 0
              appendMode = false;
              bytesNow = 0;
            }

            const contentLen = parseInt(String(res.headers['content-length'] ?? '0'), 10);
            const totalBytes =
              opts.expectedSizeBytes ||
              (Number.isFinite(contentLen) && contentLen > 0 ? bytesNow + contentLen : 0);

            const writeStream = fs.createWriteStream(partPath, { flags: appendMode ? 'a' : 'w' });
            const startTime = Date.now();
            const startBytes = bytesNow;
            let lastReportAt = 0;

            const reportProgress = (force = false) => {
              if (!opts.onProgress) return;
              const now = Date.now();
              if (!force && now - lastReportAt < 100) return;
              lastReportAt = now;
              const elapsedSec = Math.max(0.05, (now - startTime) / 1000);
              const speedBps = Math.max(0, (bytesNow - startBytes) / elapsedSec);
              const remaining = totalBytes > 0 ? Math.max(0, totalBytes - bytesNow) : 0;
              const etaSec = speedBps > 100 && totalBytes > 0 ? Math.round(remaining / speedBps) : null;
              opts.onProgress({ downloadedBytes: bytesNow, totalBytes, speedBps, etaSec });
            };

            res.on('data', (chunk: Buffer) => {
              bytesNow += chunk.length;
              reportProgress(false);
            });

            res.on('error', (err) => {
              writeStream.destroy();
              if (finished) return;
              finished = true;
              cleanupAbort();
              reject(err);
            });

            writeStream.on('error', (err) => {
              res.destroy();
              if (finished) return;
              finished = true;
              cleanupAbort();
              reject(err);
            });

            writeStream.on('finish', () => {
              if (finished) return;
              reportProgress(true);
              finished = true;
              cleanupAbort();
              resolve({ kind: 'done', bytes: bytesNow });
            });

            res.pipe(writeStream);
          });

          reqRef = req;
          req.setTimeout(timeoutMs, () => {
            req.destroy(new Error(`Socket timeout after ${timeoutMs}ms`));
          });
          req.on('error', (err) => {
            if (finished) return;
            finished = true;
            cleanupAbort();
            reject(err);
          });
          req.end();
        };

        doRequest(currentUrl);
      });

      if (outcome.kind === 'retry_after') {
        lastError = new Error(outcome.reason);
        if (attempt < maxRetries) {
          await sleepAbortable(outcome.waitMs, opts.signal);
          continue;
        }
        throw lastError;
      }

      if (outcome.kind === 'restart_from_zero') {
        await fsp.unlink(partPath).catch(() => {});
        if (outcome.reason.includes('416')) {
          if (retried416) throw new Error(outcome.reason);
          retried416 = true;
        }
        lastError = new Error(outcome.reason);
        continue;
      }

      // Verify size & optional SHA-256 before fsync + atomic rename
      const st = await fsp.stat(partPath);
      if (opts.expectedSizeBytes && st.size !== opts.expectedSizeBytes) {
        await fsp.unlink(partPath).catch(() => {});
        throw new Error(`Size mismatch for ${path.basename(opts.destPath)}: got ${st.size}, expected ${opts.expectedSizeBytes}`);
      }

      const sha256 = await computeFileSha256(partPath);
      if (opts.expectedSha256 && sha256.toLowerCase() !== opts.expectedSha256.toLowerCase()) {
        await fsp.unlink(partPath).catch(() => {});
        throw new Error(`SHA-256 mismatch for ${path.basename(opts.destPath)}`);
      }

      const fh = await fsp.open(partPath, 'r+');
      try {
        await fh.sync();
      } finally {
        await fh.close();
      }
      await fsp.rename(partPath, opts.destPath);
      return { bytesWritten: st.size, sha256 };
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      if (opts.signal?.aborted || /cancelled/i.test(e.message) || /Disallowed|mismatch|HTTP 404|HTTP 403/i.test(e.message)) {
        if (opts.signal?.aborted || /cancelled/i.test(e.message)) {
          await fsp.unlink(partPath).catch(() => {});
        }
        throw e;
      }
      lastError = e;
      if (attempt < maxRetries) {
        await sleepAbortable(Math.min(8000, 600 * Math.pow(2, attempt)), opts.signal);
        continue;
      }
      throw e;
    }
  }

  throw lastError ?? new Error(`Failed to download ${path.basename(opts.destPath)}`);
}

async function runSimpleCapture(
  cmd: string,
  args: string[],
  timeoutMs = 5000,
  env?: NodeJS.ProcessEnv
): Promise<{ ok: boolean; stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, { shell: false, env: env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: String(err), code: -1 });
      return;
    }
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve({ ok: false, stdout, stderr: `${stderr}\nTimed out`, code: -1 });
      }
    }, timeoutMs);
    child.stdout?.on('data', (c: Buffer) => (stdout += c.toString('utf8')));
    child.stderr?.on('data', (c: Buffer) => (stderr += c.toString('utf8')));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: err.message, code: -1 });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout: stdout.trim(), stderr: stderr.trim(), code });
    });
  });
}

export async function inspectAiStemsEnvironmentReadOnly(aiStemsVenvDir: string): Promise<{
  detected: boolean;
  basePythonExecutable: string | null;
  pythonVersion: string | null;
  torchVersion: string | null;
  hipVersion: string | null;
  rocmSeries: string | null;
}> {
  const cfgPath = path.join(aiStemsVenvDir, 'pyvenv.cfg');
  let basePythonExecutable: string | null = null;
  let detected = false;

  try {
    const cfgRaw = await fsp.readFile(cfgPath, 'utf8');
    detected = true;
    for (const line of cfgRaw.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim().toLowerCase();
      const val = line.slice(idx + 1).trim();
      if (key === 'executable' || key === 'base-executable') {
        basePythonExecutable = val;
        break;
      }
      if (key === 'home' && !basePythonExecutable && val) {
        const cand = path.join(val, 'python3');
        if (fs.existsSync(cand)) basePythonExecutable = cand;
      }
    }
  } catch {
    return {
      detected: false,
      basePythonExecutable: null,
      pythonVersion: null,
      torchVersion: null,
      hipVersion: null,
      rocmSeries: null,
    };
  }

  const pyBin = path.join(aiStemsVenvDir, process.platform === 'win32' ? 'Scripts' : 'bin', 'python');
  if (!fs.existsSync(pyBin)) {
    return {
      detected,
      basePythonExecutable,
      pythonVersion: null,
      torchVersion: null,
      hipVersion: null,
      rocmSeries: null,
    };
  }

  // Strictly read-only probe of Python / torch / hip version
  const res = await runSimpleCapture(
    pyBin,
    [
      '-c',
      'import sys,json; d={"py":f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}","torch":None,"hip":None};\n' +
        'try:\n import torch; d["torch"]=torch.__version__; d["hip"]=getattr(torch.version,"hip",None)\n' +
        'except Exception:\n pass\n' +
        'print(json.dumps(d))',
    ],
    6000
  );
  if (!res.ok) {
    return {
      detected,
      basePythonExecutable,
      pythonVersion: null,
      torchVersion: null,
      hipVersion: null,
      rocmSeries: null,
    };
  }
  try {
    const parsed = JSON.parse(res.stdout) as { py?: string; torch?: string | null; hip?: string | null };
    let rocmSeries: string | null = null;
    if (parsed.hip) {
      const m = /^(\d+\.\d+)/.exec(parsed.hip);
      if (m) rocmSeries = `rocm${m[1]}`;
    } else if (parsed.torch && parsed.torch.includes('+rocm')) {
      const m = /\+rocm(\d+\.\d+)/.exec(parsed.torch);
      if (m) rocmSeries = `rocm${m[1]}`;
    }
    return {
      detected,
      basePythonExecutable,
      pythonVersion: parsed.py ?? null,
      torchVersion: parsed.torch ?? null,
      hipVersion: parsed.hip ?? null,
      rocmSeries,
    };
  } catch {
    return {
      detected,
      basePythonExecutable,
      pythonVersion: null,
      torchVersion: null,
      hipVersion: null,
      rocmSeries: null,
    };
  }
}

export async function checkDiskSpaceBytes(targetDir: string, requiredBytes: number): Promise<void> {
  await fsp.mkdir(targetDir, { recursive: true });
  const statfsFn = (fsp as unknown as {
    statfs?: (p: string) => Promise<{ bavail: number; bsize: number }>;
  }).statfs;
  if (!statfsFn) return;
  const st = await statfsFn(targetDir);
  const availBytes = Number(st.bavail) * Number(st.bsize);
  if (Number.isFinite(availBytes) && availBytes > 0 && availBytes < requiredBytes) {
    const reqGb = (requiredBytes / (1024 ** 3)).toFixed(1);
    const avGb = (availBytes / (1024 ** 3)).toFixed(1);
    throw new Error(`Insufficient disk space: ${reqGb} GB required, ${avGb} GB available in ${targetDir}.`);
  }
}

function killProcessGroup(child: ChildProcess | null, graceMs = 1500): void {
  if (!child || !child.pid) return;
  const pid = child.pid;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  const timer = setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        if (!child.killed) child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }, graceMs);
  timer.unref?.();
  child.once('close', () => clearTimeout(timer));
}

async function computeDirStats(dir: string): Promise<{ count: number; bytes: number }> {
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    let count = 0;
    let bytes = 0;
    for (const ent of entries) {
      if (!ent.isFile() || !ent.name.endsWith('.json')) continue;
      const st = await fsp.stat(path.join(dir, ent.name)).catch(() => null);
      if (st?.isFile()) {
        count += 1;
        bytes += st.size;
      }
    }
    return { count, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

async function isModelFilesPresent(modelDir: string, spec: WordSyncModelSpec): Promise<{
  downloaded: boolean;
  partialBytes: number;
}> {
  let allPresent = true;
  let partialBytes = 0;
  for (const f of spec.files) {
    const fp = path.join(modelDir, f.filename);
    const partPath = `${fp}.part`;
    const st = await fsp.stat(fp).catch(() => null);
    if (st && st.isFile() && st.size === f.sizeBytes) {
      continue;
    }
    allPresent = false;
    const pst = await fsp.stat(partPath).catch(() => null);
    if (pst && pst.isFile()) {
      partialBytes += pst.size;
    }
  }
  return { downloaded: allPresent, partialBytes };
}

export async function readEngineManifest(manifestPath: string): Promise<EngineManifest | null> {
  try {
    const raw = await fsp.readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(raw) as EngineManifest;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeEngineManifestAtomic(
  manifestPath: string,
  allowedRoot: string,
  manifest: EngineManifest
): Promise<void> {
  await assertContainedInRoot(manifestPath, allowedRoot);
  await fsp.mkdir(path.dirname(manifestPath), { recursive: true });
  const tmp = `${manifestPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fh = await fsp.open(tmp, 'w');
  try {
    await fh.writeFile(JSON.stringify(manifest, null, 2), 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fsp.rename(tmp, manifestPath);
}

class LyricSyncInstaller {
  private activeChild: ChildProcess | null = null;
  private activeAbort: AbortController | null = null;
  private busy = false;
  private activeModelId = DEFAULT_WORD_SYNC_MODEL_ID;
  private lastError: string | null = null;
  private canFallbackToCpu = false;

  public setActiveModelId(modelId: string): boolean {
    const spec = getModelSpecById(modelId);
    if (!spec) return false;
    this.activeModelId = spec.id;
    return true;
  }

  public getActiveModelId(): string {
    return this.activeModelId;
  }

  public cancelActiveJob(): boolean {
    let cancelled = false;
    if (this.activeAbort) {
      this.activeAbort.abort();
      cancelled = true;
    }
    if (this.activeChild) {
      killProcessGroup(this.activeChild, 1200);
      cancelled = true;
    }
    return cancelled;
  }

  public async getEnvironment(opts?: {
    pathsOverride?: WordSyncPaths;
    warmWorkerLoaded?: boolean;
  }): Promise<WordSyncEnvironmentStatus> {
    const paths = opts?.pathsOverride ?? getWordSyncPaths();
    const manifest = await readEngineManifest(paths.manifestPath);
    const venvPyExists = fs.existsSync(paths.venvPython);
    const ffmpegRes = await runSimpleCapture('ffmpeg', ['-version'], 3000);
    const aiStems = await inspectAiStemsEnvironmentReadOnly(paths.aiStemsVenvDir);

    const models: WordSyncModelStatus[] = [];
    for (const spec of WORD_SYNC_MODEL_REGISTRY) {
      const modelDir = path.join(paths.modelsDir, spec.id);
      const { downloaded, partialBytes } = await isModelFilesPresent(modelDir, spec);
      models.push({
        id: spec.id,
        name: spec.name,
        repoId: spec.repoId,
        revision: spec.revision,
        license: spec.license,
        description: spec.description,
        recommended: spec.recommended,
        totalBytes: spec.totalBytes,
        downloaded,
        partialBytes,
        isActive: spec.id === this.activeModelId,
      });
    }

    const activeModel = models.find((m) => m.id === this.activeModelId) ?? models[0];
    const activeModelReady = Boolean(activeModel?.downloaded);
    const manifestOk = Boolean(
      manifest &&
        manifest.engineVersion === WORD_SYNC_ENGINE_VERSION &&
        manifest.selfTestOk === true
    );
    const installed = Boolean(manifestOk && venvPyExists);
    const ready = Boolean(installed && activeModelReady && ffmpegRes.ok);
    const cacheStats = await computeDirStats(paths.cacheDir);

    return {
      installed,
      ready,
      engineVersion: WORD_SYNC_ENGINE_VERSION,
      manifestVersion: manifest?.engineVersion ?? null,
      selfTestOk: Boolean(manifest?.selfTestOk),
      backend: manifest?.backend ?? null,
      gpuActive: Boolean(manifest?.gpuActive && manifestOk),
      gpuName: manifest?.gpuName ?? null,
      runtimeLabel: manifest?.runtimeLabel ?? null,
      pythonVersion: manifest?.pythonVersion ?? null,
      ffmpegFound: ffmpegRes.ok,
      venvDir: paths.venvDir,
      modelsDir: paths.modelsDir,
      cacheDir: paths.cacheDir,
      activeModelId: activeModel?.id ?? DEFAULT_WORD_SYNC_MODEL_ID,
      activeModelReady,
      models,
      cacheTrackCount: cacheStats.count,
      cacheBytes: cacheStats.bytes,
      warmWorkerLoaded: Boolean(opts?.warmWorkerLoaded),
      gpuLockOwner: getGpuLockOwner(),
      canFallbackToCpu: this.canFallbackToCpu,
      aiStemsVenvDetected: aiStems.detected,
      aiStemsPythonVersion: aiStems.pythonVersion,
      aiStemsTorchVersion: aiStems.torchVersion,
      error: this.lastError,
    };
  }

  private async spawnStreamingDetached(
    cmd: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    onLine: (line: string) => void
  ): Promise<{ ok: boolean; code: number | null; stdoutLines: string[]; stderrLines: string[] }> {
    return new Promise((resolve) => {
      const stdoutLines: string[] = [];
      const stderrLines: string[] = [];
      let outBuf = '';
      let errBuf = '';

      let child: ChildProcess;
      try {
        child = spawn(cmd, args, {
          shell: false,
          detached: true,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (err) {
        resolve({ ok: false, code: -1, stdoutLines, stderrLines: [String(err)] });
        return;
      }

      this.activeChild = child;

      const drain = (chunk: string, isErr: boolean) => {
        if (isErr) errBuf += chunk;
        else outBuf += chunk;
        const buf = isErr ? errBuf : outBuf;
        const lines = buf.split(/\r?\n/);
        const rest = lines.pop() ?? '';
        if (isErr) errBuf = rest;
        else outBuf = rest;
        for (const ln of lines) {
          if (!ln.trim()) continue;
          if (isErr) stderrLines.push(ln);
          else stdoutLines.push(ln);
          if (stderrLines.length > 200) stderrLines.shift();
          if (stdoutLines.length > 200) stdoutLines.shift();
          onLine(ln);
        }
      };

      child.stdout?.on('data', (c: Buffer) => drain(c.toString('utf8'), false));
      child.stderr?.on('data', (c: Buffer) => drain(c.toString('utf8'), true));
      child.on('error', (err) => {
        if (this.activeChild === child) this.activeChild = null;
        stderrLines.push(err.message);
        resolve({ ok: false, code: -1, stdoutLines, stderrLines });
      });
      child.on('close', (code) => {
        if (this.activeChild === child) this.activeChild = null;
        if (outBuf.trim()) {
          stdoutLines.push(outBuf.trim());
          onLine(outBuf.trim());
        }
        if (errBuf.trim()) {
          stderrLines.push(errBuf.trim());
          onLine(errBuf.trim());
        }
        resolve({ ok: code === 0, code, stdoutLines, stderrLines });
      });
    });
  }

  public async downloadModel(
    modelId: string,
    onProgress: (ev: WordSyncProgressEvent) => void,
    opts?: {
      pathsOverride?: WordSyncPaths;
      urlAllowlistFn?: (url: string) => boolean;
      overrideSpec?: WordSyncModelSpec;
    }
  ): Promise<{ ok: boolean; error?: string }> {
    const spec = opts?.overrideSpec ?? getModelSpecById(modelId);
    if (!spec) {
      return { ok: false, error: `Unknown alignment model ID: ${modelId}` };
    }
    const paths = opts?.pathsOverride ?? getWordSyncPaths();
    const modelDir = path.join(paths.modelsDir, spec.id);
    await assertContainedInRoot(modelDir, paths.modelsDir);
    await fsp.mkdir(modelDir, { recursive: true });

    const abort = new AbortController();
    this.activeAbort = abort;
    let bytesDoneBefore = 0;

    try {
      for (const file of spec.files) {
        const destPath = path.join(modelDir, file.filename);
        await assertContainedInRoot(destPath, modelDir);

        const existing = await fsp.stat(destPath).catch(() => null);
        if (existing && existing.isFile() && existing.size === file.sizeBytes) {
          bytesDoneBefore += file.sizeBytes;
          onProgress({
            kind: 'download',
            status: 'downloading',
            modelId: spec.id,
            stageIndex: 3,
            stageTotal: 4,
            stageLabel: `Verified cached ${file.filename}`,
            percent: Math.min(100, Math.round((bytesDoneBefore / Math.max(1, spec.totalBytes)) * 100)),
            downloadedBytes: bytesDoneBefore,
            totalBytes: spec.totalBytes,
          });
          continue;
        }

        const dl = await downloadFileHardened({
          url: file.url,
          destPath,
          allowedRootDir: modelDir,
          expectedSizeBytes: file.sizeBytes,
          expectedSha256: file.sha256,
          signal: abort.signal,
          urlAllowlistFn: opts?.urlAllowlistFn,
          onProgress: ({ downloadedBytes, speedBps, etaSec }) => {
            const totalDone = bytesDoneBefore + downloadedBytes;
            const pct = Math.min(100, Math.round((totalDone / Math.max(1, spec.totalBytes)) * 100));
            onProgress({
              kind: 'download',
              status: 'downloading',
              modelId: spec.id,
              stageIndex: 3,
              stageTotal: 4,
              stageLabel: `Downloading ${file.filename}…`,
              percent: pct,
              downloadedBytes: totalDone,
              totalBytes: spec.totalBytes,
              speedBps,
              etaSec,
            });
          },
        });
        bytesDoneBefore += dl.bytesWritten;
      }

      onProgress({
        kind: 'download',
        status: 'ready',
        modelId: spec.id,
        stageIndex: 3,
        stageTotal: 4,
        stageLabel: `${spec.name} downloaded & verified`,
        percent: 100,
        downloadedBytes: spec.totalBytes,
        totalBytes: spec.totalBytes,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isCancel = abort.signal.aborted || /cancelled/i.test(msg);
      this.lastError = isCancel ? null : msg;
      onProgress({
        kind: 'download',
        status: isCancel ? 'cancelled' : 'error',
        modelId: spec.id,
        percent: 0,
        stageLabel: isCancel ? 'Download cancelled' : 'Model download failed',
        error: isCancel ? null : msg,
      });
      return { ok: false, error: msg };
    } finally {
      if (this.activeAbort === abort) this.activeAbort = null;
    }
  }

  public async deleteModel(modelId: string, pathsOverride?: WordSyncPaths): Promise<{ ok: boolean; error?: string }> {
    const spec = getModelSpecById(modelId);
    if (!spec) return { ok: false, error: `Unknown model ID: ${modelId}` };
    const paths = pathsOverride ?? getWordSyncPaths();
    const modelDir = path.join(paths.modelsDir, spec.id);
    await assertContainedInRoot(modelDir, paths.modelsDir);
    await fsp.rm(modelDir, { recursive: true, force: true });
    return { ok: true };
  }

  public async uninstallEngine(pathsOverride?: WordSyncPaths): Promise<{ ok: boolean }> {
    this.cancelActiveJob();
    const paths = pathsOverride ?? getWordSyncPaths();
    // Strictly remove ONLY sibling word-sync-venv & word-sync-models — NEVER touch AI Stems venv!
    await assertContainedInRoot(paths.venvDir, paths.configDir);
    await assertContainedInRoot(paths.modelsDir, paths.configDir);
    await fsp.rm(paths.venvDir, { recursive: true, force: true });
    await fsp.rm(paths.modelsDir, { recursive: true, force: true });
    this.lastError = null;
    this.canFallbackToCpu = false;
    return { ok: true };
  }

  public async installEngine(opts: {
    backend?: 'auto' | 'rocm' | 'cpu';
    modelId?: string;
    onProgress: (ev: WordSyncProgressEvent) => void;
    pathsOverride?: WordSyncPaths;
  }): Promise<{ ok: boolean; error?: string; canFallbackToCpu?: boolean }> {
    if (this.busy) {
      return { ok: false, error: 'AI Word-Sync installation is already running.' };
    }
    const spec = getModelSpecById(opts.modelId ?? this.activeModelId);
    if (!spec) {
      return { ok: false, error: `Unknown model ID: ${opts.modelId}` };
    }

    this.busy = true;
    this.lastError = null;
    this.canFallbackToCpu = false;
    const paths = opts.pathsOverride ?? getWordSyncPaths();
    const emit = opts.onProgress;
    const abort = new AbortController();
    this.activeAbort = abort;

    try {
      const requestedBackend = opts.backend ?? 'auto';
      const hasKfd = fs.existsSync('/dev/kfd');
      const wantsRocm = requestedBackend === 'rocm' || (requestedBackend === 'auto' && hasKfd);
      const requiredDisk = wantsRocm ? MIN_DISK_BYTES_ROCM : MIN_DISK_BYTES_CPU;

      emit({
        kind: 'setup',
        status: 'installing',
        stageIndex: 1,
        stageTotal: 4,
        stageLabel: 'Checking disk space & compatible Python…',
        percent: 5,
        logLine: `Target venv: ${paths.venvDir} (separate from AI Stems)`,
      });

      await checkDiskSpaceBytes(paths.configDir, requiredDisk);
      const aiStems = await inspectAiStemsEnvironmentReadOnly(paths.aiStemsVenvDir);

      // Prefer Python 3.12 / 3.11 / AI Stems base executable (avoid 3.13/3.14 lacking ROCm wheels)
      const candidates: string[] = ['python3.12', 'python3.11'];
      if (aiStems.basePythonExecutable) candidates.push(aiStems.basePythonExecutable);
      candidates.push('python3.10', 'python3');

      let chosenPy: string | null = null;
      let pyVersion = '';
      for (const cand of candidates) {
        const ver = await runSimpleCapture(cand, ['--version'], 3500);
        if (!ver.ok) continue;
        const ens = await runSimpleCapture(cand, ['-c', 'import ensurepip, venv'], 3500);
        if (ens.ok) {
          chosenPy = cand;
          pyVersion = (ver.stdout || ver.stderr).replace(/^Python\s+/i, '').trim();
          break;
        }
      }
      if (!chosenPy) {
        throw new Error(
          'No compatible Python 3 with ensurepip/venv was found. Install python3.12 and python3-venv and retry.'
        );
      }

      emit({
        kind: 'setup',
        status: 'installing',
        stageIndex: 1,
        stageTotal: 4,
        stageLabel: `Creating isolated venv (Python ${pyVersion})…`,
        percent: 12,
        logLine: `Selected interpreter: ${chosenPy} (Python ${pyVersion})`,
      });

      await fsp.mkdir(paths.configDir, { recursive: true });
      await fsp.mkdir(paths.modelsDir, { recursive: true });
      await fsp.mkdir(paths.cacheDir, { recursive: true });

      const baseEnv: NodeJS.ProcessEnv = {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONUTF8: '1',
        PIP_DISABLE_PIP_VERSION_CHECK: '1',
      };

      const venvRes = await this.spawnStreamingDetached(
        chosenPy,
        ['-m', 'venv', paths.venvDir],
        baseEnv,
        (ln) =>
          emit({
            kind: 'setup',
            status: 'installing',
            stageIndex: 1,
            stageTotal: 4,
            stageLabel: 'Creating isolated word-sync-venv…',
            percent: 16,
            logLine: ln,
          })
      );
      if (!venvRes.ok || !fs.existsSync(paths.venvPython)) {
        throw new Error(`Failed creating sibling venv: ${venvRes.stderrLines.slice(-2).join(' ')}`);
      }

      // Stage 2: Install pinned torch + transformers + safetensors + numpy (--no-cache-dir)
      emit({
        kind: 'setup',
        status: 'installing',
        stageIndex: 2,
        stageTotal: 4,
        stageLabel: wantsRocm
          ? 'Installing PyTorch (ROCm) & transformers…'
          : 'Installing PyTorch (CPU) & transformers…',
        percent: 24,
        logLine: `pip install --no-cache-dir (backend=${wantsRocm ? 'rocm' : 'cpu'})`,
      });

      const rocmSeries = aiStems.rocmSeries || 'rocm7.2';
      const torchIndexUrl = wantsRocm
        ? `https://download.pytorch.org/whl/${rocmSeries}`
        : 'https://download.pytorch.org/whl/cpu';

      const torchRes = await this.spawnStreamingDetached(
        paths.venvPython,
        ['-m', 'pip', 'install', '--no-cache-dir', 'torch', '--index-url', torchIndexUrl],
        baseEnv,
        (ln) =>
          emit({
            kind: 'setup',
            status: 'installing',
            stageIndex: 2,
            stageTotal: 4,
            stageLabel: wantsRocm ? `Installing PyTorch (${rocmSeries})…` : 'Installing PyTorch (CPU)…',
            percent: 42,
            logLine: ln,
          })
      );
      if (!torchRes.ok) {
        if (wantsRocm) this.canFallbackToCpu = true;
        throw new Error(
          `PyTorch (${wantsRocm ? rocmSeries : 'CPU'}) install failed: ${torchRes.stderrLines.slice(-3).join(' | ')}`
        );
      }

      const depsRes = await this.spawnStreamingDetached(
        paths.venvPython,
        ['-m', 'pip', 'install', '--no-cache-dir', 'transformers>=4.40,<5', 'safetensors>=0.4', 'numpy>=1.26,<3'],
        baseEnv,
        (ln) =>
          emit({
            kind: 'setup',
            status: 'installing',
            stageIndex: 2,
            stageTotal: 4,
            stageLabel: 'Installing transformers, safetensors & numpy…',
            percent: 58,
            logLine: ln,
          })
      );
      if (!depsRes.ok) {
        throw new Error(`Dependency install failed: ${depsRes.stderrLines.slice(-3).join(' | ')}`);
      }

      // Stage 3: Download verified model files
      const dlRes = await this.downloadModel(
        spec.id,
        (dlEv) =>
          emit({
            ...dlEv,
            stageIndex: 3,
            stageTotal: 4,
            percent: 60 + Math.round((dlEv.percent / 100) * 30),
          }),
        { pathsOverride: paths }
      );
      if (!dlRes.ok) {
        throw new Error(dlRes.error || 'Model download failed');
      }

      // Stage 4: Mandatory offline --self-test (manifest written ONLY if this exits 0!)
      emit({
        kind: 'setup',
        status: 'self_testing',
        stageIndex: 4,
        stageTotal: 4,
        stageLabel: 'Running offline self-test (model load + GPU/CPU kernel)…',
        percent: 93,
      });

      const scriptPath = resolveWordAlignerScriptPath();
      const modelDir = path.join(paths.modelsDir, spec.id);
      const testEnv: NodeJS.ProcessEnv = {
        ...baseEnv,
        HF_HUB_OFFLINE: '1',
        TRANSFORMERS_OFFLINE: '1',
        HF_HUB_DISABLE_TELEMETRY: '1',
        DO_NOT_TRACK: '1',
      };
      if (wantsRocm) {
        testEnv.MIOPEN_FIND_MODE = 'FAST';
        testEnv.PYTORCH_TUNABLEOP_ENABLED = '0';
        testEnv.PYTORCH_HIP_ALLOC_CONF = 'expandable_segments:True';
      }

      const selfTest = await this.spawnStreamingDetached(
        paths.venvPython,
        ['-u', scriptPath, '--model-dir', modelDir, '--device', wantsRocm ? 'rocm' : 'cpu', '--self-test'],
        testEnv,
        (ln) =>
          emit({
            kind: 'setup',
            status: 'self_testing',
            stageIndex: 4,
            stageTotal: 4,
            stageLabel: 'Verifying offline CTC forward pass…',
            percent: 96,
            logLine: ln,
          })
      );

      const okLine = selfTest.stdoutLines.find((l) => l.includes('"self_test_ok"'));
      if (!selfTest.ok || !okLine) {
        if (wantsRocm) this.canFallbackToCpu = true;
        throw new Error(
          `Offline self-test failed: ${selfTest.stderrLines.slice(-3).join(' | ') || 'no self_test_ok emitted'}`
        );
      }

      const parsed = JSON.parse(okLine) as { device?: string; backend?: 'rocm' | 'cuda' | 'cpu' };
      const finalBackend: 'rocm' | 'cuda' | 'cpu' =
        parsed.backend === 'rocm' || parsed.backend === 'cuda' ? parsed.backend : 'cpu';
      const gpuActive = finalBackend === 'rocm' || finalBackend === 'cuda';

      await writeEngineManifestAtomic(paths.manifestPath, paths.venvDir, {
        engineVersion: WORD_SYNC_ENGINE_VERSION,
        backend: finalBackend,
        gpuActive,
        gpuName: gpuActive ? (wantsRocm ? 'AMD ROCm GPU' : 'CUDA GPU') : null,
        runtimeLabel: gpuActive ? `${finalBackend.toUpperCase()} (${rocmSeries})` : 'CPU',
        pythonVersion: pyVersion,
        selfTestOk: true,
        installedAt: Date.now(),
        activeModelId: spec.id,
        rocmSeries: wantsRocm ? rocmSeries : null,
      });

      this.activeModelId = spec.id;
      emit({
        kind: 'setup',
        status: 'ready',
        stageIndex: 4,
        stageTotal: 4,
        stageLabel: `AI Word-Sync ready (${gpuActive ? finalBackend.toUpperCase() : 'CPU'})`,
        percent: 100,
        logLine: `Engine manifest written to ${paths.manifestPath}`,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isCancel = abort.signal.aborted || /cancelled/i.test(msg);
      this.lastError = isCancel ? null : msg;
      emit({
        kind: 'setup',
        status: isCancel ? 'cancelled' : 'error',
        percent: 0,
        stageLabel: isCancel ? 'Installation cancelled' : 'Installation failed',
        error: isCancel ? null : msg,
        canFallbackToCpu: this.canFallbackToCpu,
      });
      return { ok: false, error: msg, canFallbackToCpu: this.canFallbackToCpu };
    } finally {
      this.busy = false;
      if (this.activeAbort === abort) this.activeAbort = null;
    }
  }
}

export const lyricSyncInstaller = new LyricSyncInstaller();
