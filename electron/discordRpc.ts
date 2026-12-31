import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { DiscordStatePayload, DiscordStatus } from './types.js';

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

const SOCKET_CONNECT_TIMEOUT_MS = 2400;

export function validateDiscordClientId(clientId: string): {
  valid: boolean;
  cleaned: string;
  error: string | null;
} {
  const cleaned = (clientId ?? '').trim();
  if (!cleaned) {
    return { valid: false, cleaned, error: 'Enter a Discord Application ID' };
  }
  if (!/^\d{17,21}$/.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Invalid Application ID (must be 17–21 digits from Discord Developer Portal)',
    };
  }
  return { valid: true, cleaned, error: null };
}

function encodePacket(op: number, payload: unknown): Buffer {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

function isUnixSocket(sockPath: string): boolean {
  try {
    return fs.statSync(sockPath).isSocket();
  } catch {
    return false;
  }
}

// =========================================================================
//  DISCORD RPC — THE WORLD'S NEEDIEST IPC SOCKET
// =========================================================================
//  Half the time Discord isn't running. The other half of the time it's
//  sandboxed behind Flatpak/Snap hiding `discord-ipc-0` in a completely
//  different galaxy under `$XDG_RUNTIME_DIR`.
//
//  Wire framing reminder (every single packet over the Unix socket):
//    [4 bytes u32le opcode] [4 bytes u32le payload byte length] [UTF-8 JSON]
//    Forget little-endian or miscount multi-byte UTF-8 chars vs `.length`
//    and Discord slams the socket shut without saying a goddamn word.
//
//  GOLDEN RULE: Never, EVER let Discord RPC crash, block, or stall audio
//  playback just because the chat app decided to reboot itself for the
//  fourth time today or shipped another Flatpak socket path change.
// =========================================================================

export function findDiscordSocketPaths(): string[] {
  const xdg =
    process.env.XDG_RUNTIME_DIR ||
    (typeof process.getuid === 'function' ? `/run/user/${process.getuid()}` : undefined);

  const candidates = [
    // Native Discord / Vesktop / arRPC directly in XDG_RUNTIME_DIR
    xdg,
    // Flatpak Discord (Stable, Canary, PTB)
    xdg ? path.join(xdg, 'app', 'com.discordapp.Discord') : undefined,
    xdg ? path.join(xdg, 'app', 'com.discordapp.DiscordCanary') : undefined,
    xdg ? path.join(xdg, 'app', 'com.discordapp.DiscordPTB') : undefined,
    // Flatpak Vesktop / Equibop / ArmCord
    xdg ? path.join(xdg, 'app', 'dev.vencord.Vesktop') : undefined,
    xdg ? path.join(xdg, 'app', 'io.github.equicord.equibop') : undefined,
    xdg ? path.join(xdg, 'app', 'xyz.armcord.ArmCord') : undefined,
    // Flatpak xdg-run sandbox bridges
    xdg ? path.join(xdg, '.flatpak', 'com.discordapp.Discord', 'xdg-run') : undefined,
    xdg ? path.join(xdg, '.flatpak', 'dev.vencord.Vesktop', 'xdg-run') : undefined,
    xdg ? path.join(xdg, '.flatpak', 'io.github.equicord.equibop', 'xdg-run') : undefined,
    // Snap Discord variants
    xdg ? path.join(xdg, 'snap.discord') : undefined,
    xdg ? path.join(xdg, 'snap.discord-canary') : undefined,
    xdg ? path.join(xdg, 'snap.discord-ptb') : undefined,
    // Fallback tmp dirs
    process.env.TMPDIR,
    process.env.TMP,
    process.env.TEMP,
    '/tmp',
  ].filter((d): d is string => Boolean(d));

  const seenDirs = new Set<string>();
  const found: string[] = [];
  const seenSockets = new Set<string>();

  for (const dir of candidates) {
    const resolvedDir = path.resolve(dir);
    if (seenDirs.has(resolvedDir)) continue;
    seenDirs.add(resolvedDir);

    for (let i = 0; i < 10; i++) {
      const sock = path.join(resolvedDir, `discord-ipc-${i}`);
      if (!seenSockets.has(sock) && isUnixSocket(sock)) {
        seenSockets.add(sock);
        found.push(sock);
      }
    }
  }
  return found;
}

// Discord RPC field limits are absurdly unforgiving:
//   - > 128 chars (6-tag session-edit filename): silently dropped on the floor.
//   - 1 single char (yes, single-letter tracks exist): rejected with zero error
//     text, so we pad a trailing space strictly to keep the API happy.
//   - Empty/whitespace: fall back to `'999 Vault'` so presence stays valid.
function clampRpcText(text: string, maxLen = 128): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return '999 Vault';
  if (trimmed.length === 1) return `${trimmed} `;
  return trimmed.slice(0, maxLen);
}

// Guard against NaN/negative/Infinity durations during initial stream load
// and switch to `H:MM:SS` once a studio session rolls past the 60-minute mark.
export function formatRpcDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function normalizeDiscordImageUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (trimmed.startsWith('/')) {
    normalized = `https://juicewrld.io${trimmed}`;
  }
  if (!/^https:\/\//i.test(normalized)) return null;
  // Discord RPC enforces a 256-character cap on external image asset URLs
  if (normalized.length > 256) return null;
  return normalized;
}

function isGenericAlbumLabel(label?: string | null): boolean {
  if (!label) return true;
  const norm = label.trim().toLowerCase();
  return (
    norm.length === 0 ||
    norm === 'local vault' ||
    norm === 'unknown' ||
    norm === 'unknown album' ||
    norm === '999 vault'
  );
}

function formatDiscordMixMode(state: DiscordStatePayload): string {
  switch (state.mixMode) {
    case 'acapella':
      return 'Acapella';
    case 'instrumental':
      return 'Instrumental';
    case 'custom': {
      if (typeof state.vocalLevel === 'number' && Number.isFinite(state.vocalLevel)) {
        const clamped = Math.max(0, Math.min(1, state.vocalLevel));
        if (clamped <= 0.05) return 'Instrumental';
        if (clamped >= 0.95) return 'Full Mix';
        return `Vocals ${Math.round(clamped * 100)}%`;
      }
      return 'Custom Mix';
    }
    case 'full':
    default:
      return 'Full Mix';
  }
}

export function buildDiscordActivity(
  state: DiscordStatePayload,
  nowMs = Date.now()
): Record<string, unknown> | null {
  if (!state.trackTitle || !state.trackTitle.trim()) return null;

  const artist = (state.artist || 'Juice WRLD').trim() || 'Juice WRLD';
  const eraOrAlbum =
    (state.eraName && state.eraName.trim()) ||
    (state.eraCode && state.eraCode.trim()) ||
    (!isGenericAlbumLabel(state.album) ? state.album!.trim() : null);

  const stateParts: string[] = [artist];
  if (eraOrAlbum && eraOrAlbum.toLowerCase() !== artist.toLowerCase()) {
    stateParts.push(eraOrAlbum);
  }
  if (state.slowedReverb) {
    stateParts.push(`Slowed ${Math.round((state.speed || 0.8) * 100)}%`);
  }
  if (!state.isPlaying) {
    if (state.durationSeconds > 1) {
      stateParts.push(
        `Paused · ${formatRpcDuration(state.positionSeconds)} / ${formatRpcDuration(state.durationSeconds)}`
      );
    } else {
      stateParts.push('Paused');
    }
  }

  // Third line & cover art hover tooltip: Mix Mode (Full Mix / Acapella / Instrumental) · Year · Status
  // Intentionally omits Era/Album (already displayed once on the state line) and raw codec strings.
  const tooltipParts: string[] = [formatDiscordMixMode(state)];
  if (state.recordedYear && state.recordedYear >= 2014 && state.recordedYear <= 2030) {
    tooltipParts.push(String(state.recordedYear));
  }
  if (state.statusLabel && state.statusLabel.trim()) {
    tooltipParts.push(state.statusLabel.trim());
  }

  // Activity Type 2 = Listening (enables Discord's modern Spotify-style card & native progress bar)
  // status_display_type 2 = Details (shows "Listening to <Song Title>" cleanly in member list)
  const activity: Record<string, unknown> = {
    type: 2,
    status_display_type: 2,
    details: clampRpcText(state.trackTitle, 128),
    state: clampRpcText(stateParts.join(' · '), 128),
    instance: false,
  };

  const coverUrl = normalizeDiscordImageUrl(state.coverUrl);
  if (coverUrl) {
    activity.assets = {
      large_image: coverUrl,
      large_text: clampRpcText(tooltipParts.join(' · '), 128),
    };
  }

  if (state.isPlaying && state.durationSeconds > 1) {
    const effectiveSpeed = state.slowedReverb ? Math.max(0.25, state.speed || 1) : 1;
    const nowSec = Math.floor(nowMs / 1000);
    const elapsedSec = Math.max(0, Math.round(state.positionSeconds / effectiveSpeed));
    const totalSec = Math.max(elapsedSec + 1, Math.round(state.durationSeconds / effectiveSpeed));
    const start = Math.max(0, nowSec - elapsedSec);
    activity.timestamps = {
      start,
      end: start + totalSec,
    };
  }

  if (state.songUrl && /^https:\/\//i.test(state.songUrl.trim()) && state.songUrl.trim().length <= 512) {
    activity.buttons = [
      {
        label: 'View on juicewrld.io',
        url: state.songUrl.trim(),
      },
    ];
  }

  return activity;
}

export class DiscordRpcClient {
  private socket: net.Socket | null = null;
  private connected = false;
  private connecting = false;
  private socketPath: string | null = null;
  private clientId = '';
  private enabled = false;
  private lastError: string | null = null;
  private recvBuf: Buffer = Buffer.alloc(0);
  private retryTimer: NodeJS.Timeout | null = null;
  private pendingState: DiscordStatePayload | null = null;
  private connectEpoch = 0;
  private pendingConnectWaiters: Array<() => void> = [];

  public getStatus(): DiscordStatus {
    return {
      connected: this.connected,
      socketPath: this.socketPath,
      clientId: this.clientId,
      error: this.lastError,
    };
  }

  private resolveConnectWaiters(): void {
    if (this.pendingConnectWaiters.length === 0) return;
    const waiters = this.pendingConnectWaiters.splice(0, this.pendingConnectWaiters.length);
    for (const resolve of waiters) {
      try {
        resolve();
      } catch {
        // ignore
      }
    }
  }

  private waitForConnectAttempt(timeoutMs = 1800): Promise<void> {
    if (this.connected || !this.connecting) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      this.pendingConnectWaiters.push(finish);
    });
  }

  public updateActivity(state: DiscordStatePayload): void {
    this.pendingState = state;
    const nextClientId = (state.clientId ?? '').trim();

    if (!state.enabled) {
      this.enabled = false;
      this.clientId = nextClientId;
      this.disconnect();
      this.lastError = null;
      return;
    }

    const validation = validateDiscordClientId(nextClientId);
    if (!validation.valid) {
      this.enabled = true;
      this.clientId = validation.cleaned;
      this.disconnect();
      this.lastError = validation.error;
      return;
    }

    const clientChanged = validation.cleaned !== this.clientId;
    this.enabled = true;
    this.clientId = validation.cleaned;

    if (clientChanged && (this.connected || this.connecting)) {
      this.disconnect();
    }

    if (!this.connected) {
      this.tryConnect();
      return;
    }

    this.sendActivity(state);
  }

  public async syncState(state: DiscordStatePayload): Promise<DiscordStatus> {
    const wasConnected = this.connected;
    const prevClient = this.clientId;
    this.updateActivity(state);

    if (this.enabled && !this.connected && this.connecting && (!wasConnected || prevClient !== this.clientId)) {
      await this.waitForConnectAttempt(1800);
    }
    return this.getStatus();
  }

  public async reconnect(): Promise<DiscordStatus> {
    if (!this.enabled) {
      this.disconnect();
      this.lastError = null;
      return this.getStatus();
    }

    const validation = validateDiscordClientId(this.clientId);
    if (!validation.valid) {
      this.disconnect();
      this.lastError = validation.error;
      return this.getStatus();
    }

    this.disconnect();
    this.lastError = null;
    this.tryConnect();
    await this.waitForConnectAttempt(2200);
    return this.getStatus();
  }

  public disconnect(): void {
    this.connectEpoch++;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.removeAllListeners();
        this.socket.destroy();
      } catch {
        // ignore
      }
      this.socket = null;
    }
    this.connected = false;
    this.connecting = false;
    this.socketPath = null;
    this.recvBuf = Buffer.alloc(0);
    this.resolveConnectWaiters();
  }

  private scheduleRetry(): void {
    if (!this.enabled || this.retryTimer) return;
    // Wait 10s before retrying reconnects, you maniac.
    // Hammering a dead `discord-ipc-0` socket every 100ms in a tight loop
    // burns CPU, floods logs, and accomplishes precisely sweet fuck-all
    // until Discord actually decides to launch.
    //
    // Dev A: Couldn't we retry every 500ms so presence pops up faster?
    // Dev B: Mate, nobody notices a 9-second delay when they just opened
    //        Discord. They DO notice a spinning CPU fan on idle.
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.enabled && !this.connected && !this.connecting) {
        this.tryConnect();
      }
    }, 10000);
  }

  private tryConnect(): void {
    if (this.connecting || this.connected || !this.enabled || !this.clientId) return;

    const sockets = findDiscordSocketPaths();
    if (sockets.length === 0) {
      this.lastError = 'Discord IPC socket not found (start Discord / Vesktop)';
      this.resolveConnectWaiters();
      this.scheduleRetry();
      return;
    }

    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const epoch = ++this.connectEpoch;
    this.connecting = true;
    this.lastError = null;
    this.tryNextSocket(sockets, 0, epoch, null);
  }

  private tryNextSocket(
    sockets: string[],
    index: number,
    epoch: number,
    lastAttemptErr: string | null
  ): void {
    if (epoch !== this.connectEpoch || !this.enabled) {
      return;
    }

    if (index >= sockets.length) {
      this.connecting = false;
      this.connected = false;
      this.socketPath = null;
      this.lastError =
        lastAttemptErr ||
        'Could not connect to any Discord IPC socket (verify Discord is open & App ID is valid)';
      this.resolveConnectWaiters();
      this.scheduleRetry();
      return;
    }

    const target = sockets[index];
    if (!target) {
      this.connecting = false;
      this.connected = false;
      this.socketPath = null;
      this.lastError =
        lastAttemptErr ||
        'Could not connect to any Discord IPC socket (verify Discord is open & App ID is valid)';
      this.resolveConnectWaiters();
      this.scheduleRetry();
      return;
    }
    this.socketPath = target;
    this.recvBuf = Buffer.alloc(0);

    const sock = net.createConnection(target);
    this.socket = sock;

    let handshakeDone = false;
    let settled = false;

    const failThisSocket = (reason: string) => {
      if (settled || epoch !== this.connectEpoch) return;
      settled = true;
      clearTimeout(connectTimer);
      try {
        sock.removeAllListeners();
        sock.destroy();
      } catch {
        // ignore
      }
      if (this.socket === sock) this.socket = null;
      this.connected = false;
      this.recvBuf = Buffer.alloc(0);
      this.tryNextSocket(sockets, index + 1, epoch, reason);
    };

    const connectTimer = setTimeout(() => {
      if (!handshakeDone) {
        failThisSocket(`Handshake timed out on ${path.basename(target)}`);
      }
    }, SOCKET_CONNECT_TIMEOUT_MS);

    sock.on('connect', () => {
      if (settled || epoch !== this.connectEpoch) return;
      try {
        sock.write(encodePacket(OP_HANDSHAKE, { v: 1, client_id: this.clientId }));
      } catch (err) {
        failThisSocket(err instanceof Error ? err.message : 'IPC handshake write failed');
      }
    });

    sock.on('data', (chunk: Buffer) => {
      if (epoch !== this.connectEpoch) return;
      const result = this.handleIncomingChunk(chunk, sock, handshakeDone);
      if (result.ready && !handshakeDone) {
        handshakeDone = true;
        settled = true;
        clearTimeout(connectTimer);
        this.connected = true;
        this.connecting = false;
        this.socketPath = target;
        this.lastError = null;
        this.resolveConnectWaiters();
        if (this.pendingState) {
          this.sendActivity(this.pendingState);
        }
      } else if (result.fatalError && !handshakeDone) {
        failThisSocket(result.fatalError);
      }
    });

    sock.on('error', (err) => {
      if (!handshakeDone) {
        failThisSocket(err.message);
        return;
      }
      if (epoch !== this.connectEpoch) return;
      this.lastError = err.message;
      this.connected = false;
      this.connecting = false;
      this.socket = null;
      this.scheduleRetry();
    });

    sock.on('close', () => {
      if (!handshakeDone) {
        failThisSocket('Discord closed IPC socket during handshake — verify Application ID');
        return;
      }
      if (epoch !== this.connectEpoch) return;
      this.connected = false;
      this.connecting = false;
      this.socket = null;
      this.scheduleRetry();
    });
  }

  private handleIncomingChunk(
    chunk: Buffer,
    sock: net.Socket,
    alreadyReady: boolean
  ): { ready: boolean; fatalError: string | null } {
    let ready = alreadyReady;
    let fatalError: string | null = null;
    this.recvBuf = Buffer.concat([this.recvBuf, chunk]);

    while (this.recvBuf.length >= 8) {
      const op = this.recvBuf.readInt32LE(0);
      const len = this.recvBuf.readInt32LE(4);
      if (len < 0 || len > 1024 * 1024) {
        fatalError = 'Malformed Discord IPC frame';
        this.recvBuf = Buffer.alloc(0);
        break;
      }
      if (this.recvBuf.length < 8 + len) break;

      const body = this.recvBuf.subarray(8, 8 + len).toString('utf8');
      this.recvBuf = this.recvBuf.subarray(8 + len);

      if (op === OP_PING) {
        try {
          sock.write(encodePacket(OP_PONG, {}));
        } catch {
          // ignore
        }
        continue;
      }

      if (op === OP_CLOSE) {
        try {
          const parsed = JSON.parse(body) as { message?: string; code?: number };
          fatalError = parsed.message
            ? `Discord closed IPC (${parsed.code ?? ''}): ${parsed.message}`.trim()
            : 'Discord rejected handshake (verify Application ID)';
        } catch {
          fatalError = 'Discord rejected handshake (verify Application ID)';
        }
        continue;
      }

      if (op === OP_FRAME) {
        try {
          const parsed = JSON.parse(body) as {
            evt?: string;
            cmd?: string;
            data?: { message?: string; code?: number };
          };
          if (parsed.evt === 'READY') {
            ready = true;
          } else if (parsed.evt === 'ERROR') {
            const msg = parsed.data?.message || 'Discord RPC error';
            if (!ready) {
              fatalError = `Discord rejected Application ID: ${msg}`;
            } else {
              this.lastError = msg;
            }
          }
        } catch {
          // ignore malformed json
        }
      }
    }

    return { ready, fatalError };
  }

  private sendActivity(state: DiscordStatePayload): void {
    // Rate-limit shield + stale-timestamp sanity:
    // Seeking along a progress bar fires updates like a machine gun. Spamming
    // Discord with 30 `SET_ACTIVITY` calls in 2 seconds gets your presence
    // throttled into oblivion and stuck showing a song from four minutes ago.
    // Also double-check `buildDiscordActivity` clears `endTimestamp` while
    // paused — otherwise Discord cheerfully counts past the end of the track.
    if (!this.socket || !this.connected) return;
    const nonce = `vault999-${Date.now()}`;
    const activity = buildDiscordActivity(state);

    const packet = {
      cmd: 'SET_ACTIVITY',
      args: {
        pid: process.pid,
        activity,
      },
      nonce,
    };

    try {
      this.socket.write(encodePacket(OP_FRAME, packet));
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to write IPC activity';
      this.connected = false;
      this.scheduleRetry();
    }
  }
}
