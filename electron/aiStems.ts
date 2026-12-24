import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WebContents } from 'electron';
import { encodeVaultAudioUrl } from './protocol.js';
import type {
  CachedStemsResult,
  StemModelOption,
  StemsEngineStatus,
  StemsJobProgress,
  StemsSetupProgress,
} from './types.js';

export const AVAILABLE_STEM_MODELS: StemModelOption[] = [
  {
    id: 'bs-roformer-viperx-1297',
    filename: 'model_bs_roformer_ep_317_sdr_12.9755.ckpt',
    name: 'BS-RoFormer ViperX 1297',
    architecture: 'BS-RoFormer',
    description: 'Studio-grade 2-stem vocal/instrumental separation (SDR 12.98 dB). Best clarity for Juice WRLD vocals & 808s.',
    approxSizeMB: 640,
    recommended: true,
  },
  {
    id: 'mel-band-roformer-karaoke',
    filename: 'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt',
    name: 'Mel-Band RoFormer Karaoke',
    architecture: 'Mel-Band RoFormer',
    description: 'Mel-Band RoFormer tuned for crisp lead vocal isolation with minimal backing bleed.',
    approxSizeMB: 450,
  },
  {
    id: 'mel-band-roformer-kimberley',
    filename: 'model_mel_band_roformer_ep_3005_sdr_11.4360.ckpt',
    name: 'Mel-Band RoFormer Kimberley',
    architecture: 'Mel-Band RoFormer',
    description: 'Fast, lightweight Mel-Band RoFormer model ideal for CPU systems and quick previews.',
    approxSizeMB: 435,
  },
];

export const DEFAULT_STEM_MODEL = AVAILABLE_STEM_MODELS[0]!.filename;

interface PersistedStemsConfig {
  selectedModel: string;
  cacheLimitGb: number;
}

interface StemCacheMeta {
  trackHash: string;
  modelFilename: string;
  vocalsFile: string;
  instrumentalFile: string;
  createdAt: number;
  lastAccessedAt: number;
  totalBytes: number;
}

export function getAiStemsPaths(): {
  configDir: string;
  venvDir: string;
  modelsDir: string;
  cacheDir: string;
  configPath: string;
  venvPython: string;
  venvPip: string;
  venvSeparator: string;
} {
  const home = os.homedir();
  const configDir = path.join(home, '.config', '999-vault-linux');
  const venvDir = path.join(configDir, 'venv');
  const modelsDir = path.join(configDir, 'models');
  const cacheDir = path.join(home, '.cache', '999-vault', 'stems');
  const binDir = process.platform === 'win32' ? 'Scripts' : 'bin';
  const ext = process.platform === 'win32' ? '.exe' : '';
  return {
    configDir,
    venvDir,
    modelsDir,
    cacheDir,
    configPath: path.join(configDir, 'ai-stems-config.json'),
    venvPython: path.join(venvDir, binDir, `python${ext}`),
    venvPip: path.join(venvDir, binDir, `pip${ext}`),
    venvSeparator: path.join(venvDir, binDir, `audio-separator${ext}`),
  };
}

export function computeStemTrackHash(
  filePath: string,
  fileSize: number,
  mtimeMs: number,
  modelFilename: string
): string {
  const normalized = path.resolve(filePath);
  const raw = `${normalized}|${Math.round(fileSize)}|${Math.round(mtimeMs)}|${modelFilename}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 20);
}

export function resolveValidModelFilename(requested?: string | null): string {
  if (!requested) return DEFAULT_STEM_MODEL;
  const match = AVAILABLE_STEM_MODELS.find((m) => m.filename === requested || m.id === requested);
  return match ? match.filename : DEFAULT_STEM_MODEL;
}

export function parseWorkerProgressLine(line: string): { pct?: number; stage?: string } {
  const trimmed = line.trim();
  if (!trimmed) return {};

  // Match tqdm progress bars e.g. " 64%|██████▍   | 32/50" or "Downloading: 42%"
  const pctMatch = trimmed.match(/(?:^|\s|[:|])(\d{1,3})%(?:\||\s|$)/);
  const pct = pctMatch ? Math.max(0, Math.min(100, parseInt(pctMatch[1]!, 10))) : undefined;

  const lower = trimmed.toLowerCase();
  if (lower.includes('downloading') || lower.includes('fetching')) {
    return { pct, stage: 'Downloading RoFormer model weights...' };
  }
  if (lower.includes('loading model') || lower.includes('load_model')) {
    return { pct: pct ?? 12, stage: 'Loading RoFormer neural network...' };
  }
  if (lower.includes('separating') || lower.includes('processing') || lower.includes('inference')) {
    return { pct, stage: 'Separating Vocals & Instrumental...' };
  }
  if (lower.includes('saving') || lower.includes('writing') || lower.includes('ffmpeg')) {
    return { pct: pct ?? 94, stage: 'Encoding isolated stems...' };
  }
  if (pct !== undefined) {
    return { pct };
  }
  return {};
}

export function normalizeAudioSeparatorVersion(raw: string): string {
  const firstLine = raw.split('\n')[0]?.trim() || '';
  const cleaned = firstLine.replace(/^audio[-_\s]?separator\s+/i, '').trim();
  return cleaned || 'installed';
}

/**
 * Python 3.14 (PEP 649) breaks @beartype on BSRoformer/MelBandRoformer.__init__
 * (`collections.abc.Callable | None` union annotation). Patching beartype before
 * importing audio_separator lets RoFormer models load & separate cleanly on
 * rolling Linux distros (Arch, CachyOS, Fedora) without downgrading Python.
 */
export function buildBeartypeCompatPrelude(): string {
  return [
    'import sys',
    'try:',
    '    import beartype as _bt',
    '    _orig_bt = _bt.beartype',
    '    _py314_plus = sys.version_info >= (3, 14)',
    '    def _safe_beartype(obj=None, *args, **kwargs):',
    '        if _py314_plus:',
    '            return obj if obj is not None else (lambda target: target)',
    '        if obj is not None:',
    '            try:',
    '                return _orig_bt(obj, *args, **kwargs)',
    '            except Exception:',
    '                return obj',
    '        def _dec(target):',
    '            try:',
    '                return _orig_bt(*args, **kwargs)(target)',
    '            except Exception:',
    '                return target',
    '        return _dec',
    '    _bt.beartype = _safe_beartype',
    '    try:',
    '        import beartype._decor.decorcache as _bt_dc',
    '        _bt_dc.beartype = _safe_beartype',
    '    except Exception:',
    '        pass',
    'except Exception:',
    '    pass',
  ].join('\n');
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function runCommandCapture(
  cmd: string,
  args: string[],
  timeoutMs = 8000
): Promise<{ ok: boolean; code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(cmd, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        resolve({ ok: false, code: null, stdout, stderr: `${stderr}\nTimed out` });
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ ok: false, code: null, stdout, stderr: err.message });
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ ok: code === 0, code, stdout: stdout.trim(), stderr: stderr.trim() });
      }
    });
  });
}

class AiStemsManager {
  private config: PersistedStemsConfig = {
    selectedModel: DEFAULT_STEM_MODEL,
    cacheLimitGb: 5,
  };
  private configLoaded = false;
  private setupChild: ChildProcess | null = null;
  private installing = false;
  private downloadingModel = false;
  private activeJob: { trackId: string; trackHash: string; child: ChildProcess } | null = null;
  private cachedGpu: { backend: 'cuda' | 'rocm' | 'cpu'; name: string | null } | null = null;
  private setupProgress: StemsSetupProgress = {
    active: false,
    kind: 'idle',
    pct: 0,
    step: '',
    detail: '',
    error: null,
  };

  private async ensureConfig(): Promise<PersistedStemsConfig> {
    if (this.configLoaded) return this.config;
    const { configDir, modelsDir, cacheDir, configPath } = getAiStemsPaths();
    await fs.mkdir(configDir, { recursive: true }).catch(() => {});
    await fs.mkdir(modelsDir, { recursive: true }).catch(() => {});
    await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
    try {
      const raw = await fs.readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStemsConfig>;
      this.config = {
        selectedModel: resolveValidModelFilename(parsed.selectedModel),
        cacheLimitGb:
          typeof parsed.cacheLimitGb === 'number' && parsed.cacheLimitGb >= 0 && parsed.cacheLimitGb <= 100
            ? parsed.cacheLimitGb
            : 5,
      };
    } catch {
      // use defaults
    }
    this.configLoaded = true;
    return this.config;
  }

  private async saveConfig(): Promise<void> {
    const { configDir, configPath } = getAiStemsPaths();
    await fs.mkdir(configDir, { recursive: true }).catch(() => {});
    await fs.writeFile(configPath, JSON.stringify(this.config, null, 2), 'utf8').catch(() => {});
  }

  private emitSetup(sender: WebContents | null, patch: Partial<StemsSetupProgress>): void {
    this.setupProgress = { ...this.setupProgress, ...patch };
    if (sender && !sender.isDestroyed()) {
      sender.send('stems:setupProgress', this.setupProgress);
    }
  }

  private emitJob(sender: WebContents | null, payload: StemsJobProgress): void {
    if (sender && !sender.isDestroyed()) {
      sender.send('stems:jobProgress', payload);
    }
  }

  private async detectGpu(): Promise<{ backend: 'cuda' | 'rocm' | 'cpu'; name: string | null }> {
    if (this.cachedGpu) return this.cachedGpu;

    // 1. NVIDIA CUDA
    const nv = await runCommandCapture('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], 3500);
    if (nv.ok && nv.stdout) {
      const gpuName = nv.stdout.split('\n')[0]?.trim() || 'NVIDIA CUDA GPU';
      this.cachedGpu = { backend: 'cuda', name: gpuName };
      return this.cachedGpu;
    }

    // 2. AMD ROCm presence check (Linux /dev/kfd)
    if (await fileExists('/dev/kfd')) {
      const rocm = await runCommandCapture('rocminfo', [], 3500);
      const nameMatch = rocm.stdout.match(/Marketing Name:\s*(.+)/i);
      this.cachedGpu = {
        backend: 'rocm',
        name: nameMatch?.[1]?.trim() || 'AMD ROCm GPU (CPU-safe fallback)',
      };
      return this.cachedGpu;
    }

    const cpus = os.cpus();
    const cpuModel = cpus[0]?.model?.trim() || 'Multi-core CPU';
    this.cachedGpu = { backend: 'cpu', name: `${cpuModel} (${cpus.length} threads)` };
    return this.cachedGpu;
  }

  private async scanModelsDir(): Promise<string[]> {
    const { modelsDir } = getAiStemsPaths();
    try {
      const entries = await fs.readdir(modelsDir);
      return AVAILABLE_STEM_MODELS.filter((m) =>
        entries.some((f) => f === m.filename || f.includes(m.filename.replace(/\.[^.]+$/, '')))
      ).map((m) => m.filename);
    } catch {
      return [];
    }
  }

  private async measureCache(): Promise<{
    totalBytes: number;
    count: number;
    entries: Array<{ hash: string; dir: string; bytes: number; lastAccessedAt: number }>;
  }> {
    const { cacheDir } = getAiStemsPaths();
    await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
    const entries: Array<{ hash: string; dir: string; bytes: number; lastAccessedAt: number }> = [];
    let totalBytes = 0;

    let subdirs: string[] = [];
    try {
      subdirs = await fs.readdir(cacheDir);
    } catch {
      return { totalBytes: 0, count: 0, entries: [] };
    }

    for (const name of subdirs) {
      if (!/^[a-f0-9]{12,40}$/i.test(name)) continue;
      const dir = path.join(cacheDir, name);
      try {
        const st = await fs.stat(dir);
        if (!st.isDirectory()) continue;
        const files = await fs.readdir(dir);
        let dirBytes = 0;
        let lastAccessedAt = st.mtimeMs;
        for (const f of files) {
          const fst = await fs.stat(path.join(dir, f)).catch(() => null);
          if (fst?.isFile()) dirBytes += fst.size;
        }
        try {
          const metaRaw = await fs.readFile(path.join(dir, 'meta.json'), 'utf8');
          const meta = JSON.parse(metaRaw) as Partial<StemCacheMeta>;
          if (typeof meta.lastAccessedAt === 'number') {
            lastAccessedAt = Math.max(lastAccessedAt, meta.lastAccessedAt);
          }
        } catch {
          // ignore missing meta
        }
        totalBytes += dirBytes;
        entries.push({ hash: name, dir, bytes: dirBytes, lastAccessedAt });
      } catch {
        // skip
      }
    }

    return { totalBytes, count: entries.length, entries };
  }

  private async enforceCacheLimit(protectHash?: string): Promise<number> {
    const cfg = await this.ensureConfig();
    if (cfg.cacheLimitGb <= 0) return 0; // 0 = unlimited
    const limitBytes = Math.round(cfg.cacheLimitGb * 1024 * 1024 * 1024);
    const { totalBytes, entries } = await this.measureCache();
    if (totalBytes <= limitBytes) return 0;

    const sorted = [...entries].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
    let current = totalBytes;
    let freed = 0;

    for (const item of sorted) {
      if (current <= limitBytes) break;
      if (protectHash && item.hash === protectHash) continue;
      if (this.activeJob && this.activeJob.trackHash === item.hash) continue;
      try {
        await fs.rm(item.dir, { recursive: true, force: true });
        current -= item.bytes;
        freed += item.bytes;
      } catch {
        // ignore
      }
    }
    return freed;
  }

  public async getStatus(): Promise<StemsEngineStatus> {
    const cfg = await this.ensureConfig();
    const paths = getAiStemsPaths();
    const gpu = await this.detectGpu();
    const hasSepBin = await fileExists(paths.venvSeparator);
    const hasPython = await fileExists(paths.venvPython);

    let pythonVersion: string | null = null;
    let audioSeparatorVersion: string | null = null;
    let installed = false;

    if (hasPython) {
      const pyRes = await runCommandCapture(paths.venvPython, ['--version'], 3000);
      if (pyRes.ok) pythonVersion = (pyRes.stdout || pyRes.stderr).replace(/^Python\s+/i, '').trim();
    } else {
      const sysPy = await runCommandCapture('python3', ['--version'], 3000);
      if (sysPy.ok) pythonVersion = (sysPy.stdout || sysPy.stderr).replace(/^Python\s+/i, '').trim();
    }

    if (hasSepBin) {
      const sepRes = await runCommandCapture(paths.venvSeparator, ['--version'], 5000);
      if (sepRes.ok) {
        installed = true;
        audioSeparatorVersion = normalizeAudioSeparatorVersion(sepRes.stdout || sepRes.stderr);
      } else if (hasPython) {
        // Fallback check via python module import
        const modRes = await runCommandCapture(
          paths.venvPython,
          ['-c', 'import audio_separator; print(getattr(audio_separator, "__version__", "installed"))'],
          5000
        );
        if (modRes.ok) {
          installed = true;
          audioSeparatorVersion = normalizeAudioSeparatorVersion(modRes.stdout);
        }
      }
    }

    const ffmpegCheck = await runCommandCapture('ffmpeg', ['-version'], 3000);
    const downloadedModels = await this.scanModelsDir();
    const cache = await this.measureCache();

    return {
      installed,
      installing: this.installing,
      downloadingModel: this.downloadingModel,
      gpuBackend: gpu.backend,
      gpuName: gpu.name,
      pythonVersion,
      audioSeparatorVersion,
      ffmpegFound: ffmpegCheck.ok,
      venvDir: paths.venvDir,
      modelsDir: paths.modelsDir,
      cacheDir: paths.cacheDir,
      selectedModel: cfg.selectedModel,
      downloadedModels,
      availableModels: AVAILABLE_STEM_MODELS,
      cacheBytes: cache.totalBytes,
      cacheCount: cache.count,
      cacheLimitGb: cfg.cacheLimitGb,
      error: this.setupProgress.error ?? null,
    };
  }

  public async setConfig(patch: { selectedModel?: string; cacheLimitGb?: number }): Promise<StemsEngineStatus> {
    await this.ensureConfig();
    if (patch.selectedModel) {
      this.config.selectedModel = resolveValidModelFilename(patch.selectedModel);
    }
    if (typeof patch.cacheLimitGb === 'number' && Number.isFinite(patch.cacheLimitGb)) {
      this.config.cacheLimitGb = Math.max(0, Math.min(100, patch.cacheLimitGb));
      await this.enforceCacheLimit();
    }
    await this.saveConfig();
    return this.getStatus();
  }

  public async clearCache(): Promise<{ freedBytes: number; status: StemsEngineStatus }> {
    const before = await this.measureCache();
    const { cacheDir } = getAiStemsPaths();
    for (const entry of before.entries) {
      if (this.activeJob && this.activeJob.trackHash === entry.hash) continue;
      await fs.rm(entry.dir, { recursive: true, force: true }).catch(() => {});
    }
    await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
    const after = await this.measureCache();
    return {
      freedBytes: Math.max(0, before.totalBytes - after.totalBytes),
      status: await this.getStatus(),
    };
  }

  private spawnStreaming(
    cmd: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    onLine: (line: string) => void
  ): Promise<{ ok: boolean; code: number | null; lastLines: string[] }> {
    return new Promise((resolve) => {
      const child = spawn(cmd, args, {
        shell: false,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.setupChild = child;

      const tail: string[] = [];
      let buffer = '';

      const handleChunk = (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const parts = buffer.split(/[\r\n]+/);
        buffer = parts.pop() ?? '';
        for (const p of parts) {
          const clean = p.trim();
          if (!clean) continue;
          tail.push(clean);
          if (tail.length > 24) tail.shift();
          onLine(clean);
        }
      };

      child.stdout?.on('data', handleChunk);
      child.stderr?.on('data', handleChunk);

      child.on('error', (err) => {
        if (this.setupChild === child) this.setupChild = null;
        resolve({ ok: false, code: null, lastLines: [...tail, err.message] });
      });

      child.on('close', (code) => {
        if (buffer.trim()) {
          tail.push(buffer.trim());
          onLine(buffer.trim());
        }
        if (this.setupChild === child) this.setupChild = null;
        resolve({ ok: code === 0, code, lastLines: tail });
      });
    });
  }

  public async installEngine(sender: WebContents | null): Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }> {
    if (this.installing) {
      return { ok: false, error: 'Installation is already in progress.', status: await this.getStatus() };
    }
    this.installing = true;
    const paths = getAiStemsPaths();
    await this.ensureConfig();

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PIP_DISABLE_PIP_VERSION_CHECK: '1',
    };

    try {
      this.emitSetup(sender, {
        active: true,
        kind: 'install',
        pct: 5,
        step: 'Sprawdzanie Python 3 i środowiska Linux...',
        detail: 'Wykrywanie python3 oraz akceleracji GPU/CPU',
        error: null,
      });

      // Prefer battle-tested Python 3.12/3.11/3.13 if installed alongside system python3 (e.g. Python 3.14 on Arch)
      const pyCandidates = ['python3.12', 'python3.11', 'python3.13', 'python3.10', 'python3'];
      let chosenPython: string | null = null;
      let chosenVersion = '';
      for (const candidate of pyCandidates) {
        const pyCheck = await runCommandCapture(candidate, ['--version'], 3500);
        if (pyCheck.ok) {
          const venvCheck = await runCommandCapture(candidate, ['-m', 'venv', '--help'], 3500);
          if (venvCheck.ok) {
            chosenPython = candidate;
            chosenVersion = (pyCheck.stdout || pyCheck.stderr).trim();
            break;
          }
          if (!chosenPython) {
            chosenPython = candidate;
            chosenVersion = (pyCheck.stdout || pyCheck.stderr).trim();
          }
        }
      }
      if (!chosenPython) {
        throw new Error('Nie znaleziono Python 3 (python3). Zainstaluj pakiet python3 oraz python3-venv w systemie Linux.');
      }

      const gpu = await this.detectGpu();
      this.emitSetup(sender, {
        pct: 14,
        step: gpu.backend === 'cuda' ? `Wykryto GPU CUDA: ${gpu.name}` : `Tryb wielowątkowy CPU: ${gpu.name}`,
        detail: `${chosenVersion} · Tworzenie izolowanego środowiska venv w ${paths.venvDir}`,
      });

      await fs.mkdir(paths.configDir, { recursive: true });
      await fs.mkdir(paths.modelsDir, { recursive: true });
      await fs.mkdir(paths.cacheDir, { recursive: true });

      if (!(await fileExists(paths.venvPython))) {
        const venvRes = await this.spawnStreaming(chosenPython, ['-m', 'venv', paths.venvDir], env, (line) => {
          this.emitSetup(sender, { detail: line.slice(0, 120) });
        });
        if (!venvRes.ok) {
          throw new Error(
            `Nie udało się utworzyć venv (zainstaluj python3-venv). ${venvRes.lastLines.slice(-2).join(' ')}`
          );
        }
      }

      this.emitSetup(sender, {
        pct: 28,
        step: 'Aktualizowanie pip i narzędzi budowania w venv...',
        detail: 'Izolowane środowisko ~/.config/999-vault-linux/venv',
      });

      await this.spawnStreaming(
        paths.venvPython,
        ['-m', 'pip', 'install', '--upgrade', 'pip', 'wheel', 'setuptools'],
        env,
        (line) => {
          if (line.includes('Collecting') || line.includes('Downloading') || line.includes('Installing')) {
            this.emitSetup(sender, { detail: line.slice(0, 120) });
          }
        }
      );

      const targetPkg = gpu.backend === 'cuda' ? 'audio-separator[gpu]' : 'audio-separator[cpu]';
      this.emitSetup(sender, {
        pct: 42,
        step: `Instalowanie ${targetPkg}...`,
        detail: 'Pobieranie PyTorch, ONNX Runtime oraz audio-separator (może potrwać 1–3 min)',
      });

      let installPct = 42;
      const onPipLine = (line: string) => {
        const lower = line.toLowerCase();
        if (lower.includes('collecting ')) {
          installPct = Math.min(68, installPct + 1.5);
        } else if (lower.includes('downloading ')) {
          installPct = Math.min(82, installPct + 1.2);
        } else if (lower.includes('installing collected')) {
          installPct = 86;
        } else if (lower.includes('successfully installed')) {
          installPct = 94;
        }
        this.emitSetup(sender, {
          pct: Math.round(installPct),
          detail: line.slice(0, 120),
        });
      };

      let sepRes = await this.spawnStreaming(
        paths.venvPython,
        ['-m', 'pip', 'install', '--upgrade', targetPkg],
        env,
        onPipLine
      );

      // Graceful automatic CPU fallback if GPU wheel failed
      if (!sepRes.ok && targetPkg === 'audio-separator[gpu]') {
        this.emitSetup(sender, {
          pct: 55,
          step: 'Fallback na wersję wielowątkową CPU (audio-separator[cpu])...',
          detail: 'Sterowniki CUDA niedostępne dla pakietu GPU — instaluję stabilny wariant CPU',
        });
        installPct = 58;
        sepRes = await this.spawnStreaming(
          paths.venvPython,
          ['-m', 'pip', 'install', '--upgrade', 'audio-separator[cpu]'],
          env,
          onPipLine
        );
      }

      if (!sepRes.ok) {
        throw new Error(`Instalacja audio-separator nie powiodła się: ${sepRes.lastLines.slice(-3).join(' | ')}`);
      }

      this.emitSetup(sender, {
        pct: 96,
        step: 'Weryfikacja silnika AI Stems...',
        detail: 'Sprawdzanie audio-separator CLI',
      });

      const verify = await runCommandCapture(paths.venvSeparator, ['--version'], 6000);
      if (!verify.ok) {
        throw new Error('Silnik zainstalowany, ale nie udało się uruchomić audio-separator --version.');
      }

      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 100,
        step: 'Silnik AI gotowy!',
        detail: verify.stdout || 'audio-separator zainstalowany pomyślnie',
        error: null,
      });

      return { ok: true, status: await this.getStatus() };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 0,
        step: 'Błąd instalacji silnika AI',
        detail: message,
        error: message,
      });
      return { ok: false, error: message, status: await this.getStatus() };
    } finally {
      this.installing = false;
    }
  }

  public async downloadModel(
    sender: WebContents | null,
    requestedModel?: string
  ): Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }> {
    if (this.downloadingModel || this.installing) {
      return { ok: false, error: 'Inna operacja instalacji jest już w toku.', status: await this.getStatus() };
    }
    const cfg = await this.ensureConfig();
    const modelFilename = resolveValidModelFilename(requestedModel ?? cfg.selectedModel);
    const modelInfo = AVAILABLE_STEM_MODELS.find((m) => m.filename === modelFilename) ?? AVAILABLE_STEM_MODELS[0]!;
    const paths = getAiStemsPaths();

    if (!(await fileExists(paths.venvPython))) {
      return {
        ok: false,
        error: 'Najpierw kliknij "Zainstaluj silnik AI" w Settings → AI Stems.',
        status: await this.getStatus(),
      };
    }

    this.downloadingModel = true;
    await fs.mkdir(paths.modelsDir, { recursive: true }).catch(() => {});

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      OMP_NUM_THREADS: String(Math.max(2, os.cpus().length - 1)),
    };

    try {
      this.emitSetup(sender, {
        active: true,
        kind: 'model',
        pct: 6,
        step: `Pobieranie modelu ${modelInfo.name}...`,
        detail: `Cel: ${paths.modelsDir}/${modelFilename}`,
        error: null,
      });

      // Safe argv-passed Python loader using official audio_separator Separator API
      // with Python 3.14 @beartype compatibility shim applied before import
      const pyScript = [
        buildBeartypeCompatPrelude(),
        'from audio_separator.separator import Separator',
        'models_dir = sys.argv[1]',
        'model_name = sys.argv[2]',
        'print("Loading/downloading model:", model_name, flush=True)',
        'sep = Separator(model_file_dir=models_dir)',
        'sep.load_model(model_filename=model_name)',
        'print("MODEL_READY_OK", flush=True)',
      ].join('\n');

      let lastPct = 8;
      const res = await this.spawnStreaming(
        paths.venvPython,
        ['-c', pyScript, paths.modelsDir, modelFilename],
        env,
        (line) => {
          const parsed = parseWorkerProgressLine(line);
          if (typeof parsed.pct === 'number' && parsed.pct > 0) {
            lastPct = Math.max(lastPct, Math.min(98, parsed.pct));
          } else if (line.toLowerCase().includes('download')) {
            lastPct = Math.min(90, lastPct + 3);
          } else if (line.includes('MODEL_READY_OK')) {
            lastPct = 100;
          }
          this.emitSetup(sender, {
            pct: lastPct,
            step: `Pobieranie ${modelInfo.name} (${lastPct}%)`,
            detail: line.slice(0, 120),
          });
        }
      );

      if (!res.ok) {
        throw new Error(`Nie udało się pobrać modelu: ${res.lastLines.slice(-3).join(' | ')}`);
      }

      this.config.selectedModel = modelFilename;
      await this.saveConfig();

      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 100,
        step: `Model ${modelInfo.name} pobrany!`,
        detail: paths.modelsDir,
        error: null,
      });

      return { ok: true, status: await this.getStatus() };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 0,
        step: 'Błąd pobierania modelu',
        detail: message,
        error: message,
      });
      return { ok: false, error: message, status: await this.getStatus() };
    } finally {
      this.downloadingModel = false;
    }
  }

  public async checkCachedStems(
    filePath: string,
    fileSize: number,
    mtimeMs: number,
    requestedModel?: string
  ): Promise<CachedStemsResult> {
    const cfg = await this.ensureConfig();
    const modelFilename = resolveValidModelFilename(requestedModel ?? cfg.selectedModel);
    const trackHash = computeStemTrackHash(filePath, fileSize, mtimeMs, modelFilename);
    const { cacheDir } = getAiStemsPaths();
    const entryDir = path.join(cacheDir, trackHash);

    const candidates: Array<{ v: string; i: string }> = [
      { v: path.join(entryDir, 'vocals.flac'), i: path.join(entryDir, 'instrumental.flac') },
      { v: path.join(entryDir, 'vocals.wav'), i: path.join(entryDir, 'instrumental.wav') },
    ];

    for (const pair of candidates) {
      if ((await fileExists(pair.v)) && (await fileExists(pair.i))) {
        // Touch LRU timestamp asynchronously
        const metaPath = path.join(entryDir, 'meta.json');
        void fs
          .readFile(metaPath, 'utf8')
          .then((raw) => {
            const parsed = JSON.parse(raw) as StemCacheMeta;
            parsed.lastAccessedAt = Date.now();
            return fs.writeFile(metaPath, JSON.stringify(parsed, null, 2), 'utf8');
          })
          .catch(() => {});
        return {
          cached: true,
          trackHash,
          vocalsPath: pair.v,
          instrumentalPath: pair.i,
          vocalsUrl: encodeVaultAudioUrl(pair.v),
          instrumentalUrl: encodeVaultAudioUrl(pair.i),
          modelFilename,
        };
      }
    }

    return { cached: false, trackHash, modelFilename };
  }

  public cancelSeparation(trackId?: string): boolean {
    if (!this.activeJob) return false;
    if (trackId && this.activeJob.trackId !== trackId) return false;
    try {
      this.activeJob.child.kill('SIGTERM');
      const ref = this.activeJob.child;
      setTimeout(() => {
        if (!ref.killed) ref.kill('SIGKILL');
      }, 1500);
      return true;
    } catch {
      return false;
    }
  }

  public stopAllWorkers(): void {
    if (this.setupChild && !this.setupChild.killed) {
      this.setupChild.kill('SIGTERM');
      this.setupChild = null;
    }
    if (this.activeJob && !this.activeJob.child.killed) {
      this.activeJob.child.kill('SIGTERM');
      this.activeJob = null;
    }
  }

  public async separateTrack(
    sender: WebContents | null,
    payload: {
      trackId: string;
      filePath: string;
      fileSize: number;
      mtimeMs: number;
      modelFilename?: string;
    }
  ): Promise<StemsJobProgress> {
    const cfg = await this.ensureConfig();
    const modelFilename = resolveValidModelFilename(payload.modelFilename ?? cfg.selectedModel);
    const resolvedInput = path.resolve(payload.filePath);

    // 1. Instant cache hit check
    const cached = await this.checkCachedStems(resolvedInput, payload.fileSize, payload.mtimeMs, modelFilename);
    if (cached.cached && cached.vocalsPath && cached.instrumentalPath) {
      const done: StemsJobProgress = {
        trackId: payload.trackId,
        status: 'ready',
        pct: 100,
        stage: 'Loaded from local stems cache',
        cached: true,
        trackHash: cached.trackHash,
        vocalsPath: cached.vocalsPath,
        instrumentalPath: cached.instrumentalPath,
        vocalsUrl: cached.vocalsUrl,
        instrumentalUrl: cached.instrumentalUrl,
        modelFilename,
      };
      this.emitJob(sender, done);
      return done;
    }

    const paths = getAiStemsPaths();
    if (!(await fileExists(paths.venvPython)) || !(await fileExists(paths.venvSeparator))) {
      const errState: StemsJobProgress = {
        trackId: payload.trackId,
        status: 'error',
        pct: 0,
        stage: 'AI engine not installed',
        error: 'Silnik AI nie jest jeszcze zainstalowany. Otwórz Settings → AI Stems i kliknij "Zainstaluj silnik AI".',
      };
      this.emitJob(sender, errState);
      return errState;
    }

    if (!(await fileExists(resolvedInput))) {
      const errState: StemsJobProgress = {
        trackId: payload.trackId,
        status: 'error',
        pct: 0,
        stage: 'Audio file not found',
        error: 'Nie znaleziono pliku źródłowego audio na dysku.',
      };
      this.emitJob(sender, errState);
      return errState;
    }

    // Cancel previous background separation if user switched track separation
    if (this.activeJob) {
      this.cancelSeparation();
      await new Promise((r) => setTimeout(r, 250));
    }

    const trackHash = cached.trackHash;
    const finalDir = path.join(paths.cacheDir, trackHash);
    const tempDir = path.join(paths.cacheDir, `.tmp-${trackHash}-${Date.now()}`);
    await fs.mkdir(paths.modelsDir, { recursive: true });
    await fs.mkdir(tempDir, { recursive: true });

    const cpuCount = Math.max(2, os.cpus().length - 1);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      OMP_NUM_THREADS: String(cpuCount),
      MKL_NUM_THREADS: String(cpuCount),
      TORCH_NUM_THREADS: String(cpuCount),
    };

    const args = [
      resolvedInput,
      '--model_filename',
      modelFilename,
      '--model_file_dir',
      paths.modelsDir,
      '--output_dir',
      tempDir,
      '--output_format',
      'FLAC',
      '--normalization',
      '0.9',
    ];

    this.emitJob(sender, {
      trackId: payload.trackId,
      status: 'loading-model',
      pct: 4,
      stage: 'Loading RoFormer model...',
      trackHash,
      modelFilename,
    });

    // Launch audio-separator CLI via venv Python with Python 3.14 @beartype compatibility shim
    const sepRunnerScript = [
      buildBeartypeCompatPrelude(),
      'import importlib.metadata',
      'sys.argv = ["audio-separator", *sys.argv[1:]]',
      '_eps = importlib.metadata.entry_points(group="console_scripts")',
      '_ep = next((e for e in _eps if e.name == "audio-separator"), None)',
      'if _ep is not None:',
      '    _ret = _ep.load()()',
      '    sys.exit(_ret if isinstance(_ret, int) else 0)',
      'from audio_separator.utils.cli import main as _cli_main',
      '_ret = _cli_main()',
      'sys.exit(_ret if isinstance(_ret, int) else 0)',
    ].join('\n');

    return new Promise<StemsJobProgress>((resolve) => {
      const child = spawn(paths.venvPython, ['-c', sepRunnerScript, ...args], {
        shell: false,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.activeJob = { trackId: payload.trackId, trackHash, child };

      let currentPct = 4;
      let currentStage = 'Loading RoFormer model...';
      let currentStatus: StemsJobProgress['status'] = 'loading-model';
      let buffer = '';
      const tail: string[] = [];
      let cancelledByUser = false;

      // Gentle heartbeat progress during cold model load before tqdm prints first %
      const heartbeat = setInterval(() => {
        if (currentStatus === 'loading-model' && currentPct < 14) {
          currentPct += 1;
          this.emitJob(sender, {
            trackId: payload.trackId,
            status: currentStatus,
            pct: currentPct,
            stage: currentStage,
            trackHash,
            modelFilename,
          });
        }
      }, 1400);

      const handleChunk = (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const parts = buffer.split(/[\r\n]+/);
        buffer = parts.pop() ?? '';
        for (const rawLine of parts) {
          const line = rawLine.trim();
          if (!line) continue;
          tail.push(line);
          if (tail.length > 30) tail.shift();

          const parsed = parseWorkerProgressLine(line);
          let changed = false;

          if (parsed.stage) {
            currentStage = parsed.stage;
            if (parsed.stage.toLowerCase().includes('separat')) currentStatus = 'separating';
            else if (parsed.stage.toLowerCase().includes('encod')) currentStatus = 'saving';
            changed = true;
          }
          if (typeof parsed.pct === 'number') {
            // Map tqdm 0-100 inference into smooth 12-94% range so UI never jumps backwards
            const mapped =
              currentStage.toLowerCase().includes('download')
                ? Math.min(25, Math.round(5 + parsed.pct * 0.2))
                : Math.min(94, Math.round(12 + parsed.pct * 0.82));
            if (mapped > currentPct) {
              currentPct = mapped;
              if (currentStatus === 'loading-model' && mapped >= 14) {
                currentStatus = 'separating';
                currentStage = 'Separating Vocals...';
              }
              changed = true;
            }
          }

          if (changed) {
            this.emitJob(sender, {
              trackId: payload.trackId,
              status: currentStatus,
              pct: currentPct,
              stage: currentStage,
              trackHash,
              modelFilename,
            });
          }
        }
      };

      child.stdout?.on('data', handleChunk);
      child.stderr?.on('data', handleChunk);

      child.on('error', async (err) => {
        clearInterval(heartbeat);
        if (this.activeJob?.child === child) this.activeJob = null;
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        const fail: StemsJobProgress = {
          trackId: payload.trackId,
          status: 'error',
          pct: 0,
          stage: 'Worker failed',
          error: err.message,
        };
        this.emitJob(sender, fail);
        resolve(fail);
      });

      child.on('close', async (code, signal) => {
        clearInterval(heartbeat);
        if (this.activeJob?.child === child) this.activeJob = null;

        if (signal === 'SIGTERM' || signal === 'SIGKILL') {
          cancelledByUser = true;
        }

        if (cancelledByUser) {
          await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
          const cancelled: StemsJobProgress = {
            trackId: payload.trackId,
            status: 'cancelled',
            pct: 0,
            stage: 'Cancelled',
          };
          this.emitJob(sender, cancelled);
          resolve(cancelled);
          return;
        }

        if (code !== 0) {
          await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
          const errMsg = tail.slice(-3).join(' | ') || `audio-separator exited with code ${code}`;
          const fail: StemsJobProgress = {
            trackId: payload.trackId,
            status: 'error',
            pct: 0,
            stage: 'Separation failed',
            error: errMsg,
          };
          this.emitJob(sender, fail);
          resolve(fail);
          return;
        }

        try {
          this.emitJob(sender, {
            trackId: payload.trackId,
            status: 'saving',
            pct: 96,
            stage: 'Caching isolated stems...',
            trackHash,
            modelFilename,
          });

          const outFiles = await fs.readdir(tempDir);
          const audioFiles = outFiles.filter((f) => /\.(flac|wav|mp3|ogg)$/i.test(f));
          const vocalFile = audioFiles.find((f) => /\(vocals?\)/i.test(f) || /vocals/i.test(f));
          const instFile = audioFiles.find(
            (f) => /\(instrumental\)/i.test(f) || /instrumental|no[_\s-]?vocals|other/i.test(f)
          );

          if (!vocalFile || !instFile) {
            throw new Error(`Expected 2 output stem files (Vocals & Instrumental), found: ${audioFiles.join(', ') || 'none'}`);
          }

          await fs.rm(finalDir, { recursive: true, force: true }).catch(() => {});
          await fs.mkdir(finalDir, { recursive: true });

          const vocalExt = path.extname(vocalFile).toLowerCase() || '.flac';
          const instExt = path.extname(instFile).toLowerCase() || '.flac';
          const vocalsDest = path.join(finalDir, `vocals${vocalExt}`);
          const instDest = path.join(finalDir, `instrumental${instExt}`);

          await fs.rename(path.join(tempDir, vocalFile), vocalsDest);
          await fs.rename(path.join(tempDir, instFile), instDest);
          await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});

          const [vStat, iStat] = await Promise.all([fs.stat(vocalsDest), fs.stat(instDest)]);
          const meta: StemCacheMeta = {
            trackHash,
            modelFilename,
            vocalsFile: path.basename(vocalsDest),
            instrumentalFile: path.basename(instDest),
            createdAt: Date.now(),
            lastAccessedAt: Date.now(),
            totalBytes: vStat.size + iStat.size,
          };
          await fs.writeFile(path.join(finalDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

          // Evict oldest LRU entries if over user's cache limit
          await this.enforceCacheLimit(trackHash);

          const ready: StemsJobProgress = {
            trackId: payload.trackId,
            status: 'ready',
            pct: 100,
            stage: 'Stems Ready',
            cached: false,
            trackHash,
            vocalsPath: vocalsDest,
            instrumentalPath: instDest,
            vocalsUrl: encodeVaultAudioUrl(vocalsDest),
            instrumentalUrl: encodeVaultAudioUrl(instDest),
            modelFilename,
          };
          this.emitJob(sender, ready);
          resolve(ready);
        } catch (err) {
          await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
          const fail: StemsJobProgress = {
            trackId: payload.trackId,
            status: 'error',
            pct: 0,
            stage: 'Failed to finalize stems',
            error: err instanceof Error ? err.message : String(err),
          };
          this.emitJob(sender, fail);
          resolve(fail);
        }
      });
    });
  }
}

export const aiStemsManager = new AiStemsManager();
