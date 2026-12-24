import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { DiscordStatePayload, DiscordStatus } from './types.js';

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

// Default Discord application ID placeholder (users can set their own in Settings)
export const DEFAULT_DISCORD_CLIENT_ID = '1320000000000000999';

function findDiscordSocketPaths(): string[] {
  const dirs: string[] = [];
  const candidates = [
    process.env.XDG_RUNTIME_DIR,
    process.env.XDG_RUNTIME_DIR ? path.join(process.env.XDG_RUNTIME_DIR, 'app', 'com.discordapp.Discord') : undefined,
    process.env.XDG_RUNTIME_DIR ? path.join(process.env.XDG_RUNTIME_DIR, 'snap.discord') : undefined,
    process.env.TMPDIR,
    process.env.TMP,
    process.env.TEMP,
    `/run/user/${process.getuid?.() ?? 1000}`,
    os.tmpdir(),
    '/tmp',
  ];

  for (const dir of candidates) {
    if (dir && !dirs.includes(dir)) dirs.push(dir);
  }

  const found: string[] = [];
  for (const dir of dirs) {
    for (let i = 0; i < 10; i++) {
      const sock = path.join(dir, `discord-ipc-${i}`);
      try {
        if (fs.existsSync(sock)) {
          found.push(sock);
        }
      } catch {
        // ignore permission errors
      }
    }
  }
  return found;
}

function encodePacket(opcode: number, payload: unknown): Buffer {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(opcode, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

export class DiscordRpcClient {
  private socket: net.Socket | null = null;
  private connected = false;
  private handshakeDone = false;
  private socketPath: string | null = null;
  private clientId: string = DEFAULT_DISCORD_CLIENT_ID;
  private enabled = false;
  private lastError: string | null = null;
  private recvBuffer: Buffer = Buffer.alloc(0);
  private lastState: DiscordStatePayload | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private nonceCounter = 1;

  public getStatus(): DiscordStatus {
    return {
      connected: this.connected && this.handshakeDone,
      socketPath: this.socketPath,
      clientId: this.clientId,
      error: this.lastError,
    };
  }

  public setConfig(enabled: boolean, clientId?: string): void {
    const cleanId = clientId?.trim() || DEFAULT_DISCORD_CLIENT_ID;
    const changedId = cleanId !== this.clientId;
    this.clientId = cleanId;
    this.enabled = enabled;

    if (!enabled) {
      this.disconnect();
      return;
    }

    if (changedId && this.socket) {
      this.disconnect();
    }
    if (!this.socket) {
      this.tryConnect();
    }
    this.ensureReconnectLoop();
  }

  private ensureReconnectLoop(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setInterval(() => {
      if (!this.enabled) {
        if (this.reconnectTimer) {
          clearInterval(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        return;
      }
      if (!this.connected) {
        this.tryConnect();
      }
    }, 15000);
  }

  private tryConnect(): void {
    if (this.socket || !this.enabled) return;
    const sockets = findDiscordSocketPaths();
    const target = sockets[0];
    if (!target) {
      this.lastError = 'Discord desktop IPC socket not found on Linux';
      return;
    }

    try {
      const sock = net.createConnection(target);
      this.socket = sock;
      this.socketPath = target;
      this.recvBuffer = Buffer.alloc(0);

      sock.on('connect', () => {
        this.connected = true;
        this.handshakeDone = false;
        this.lastError = null;
        sock.write(encodePacket(OP_HANDSHAKE, { v: 1, client_id: this.clientId }));
      });

      sock.on('data', (chunk: Buffer) => {
        this.handleChunk(chunk);
      });

      sock.on('error', (err) => {
        this.lastError = err.message;
        this.cleanupSocket();
      });

      sock.on('close', () => {
        this.cleanupSocket();
      });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.cleanupSocket();
    }
  }

  private handleChunk(chunk: Buffer): void {
    this.recvBuffer = Buffer.concat([this.recvBuffer, chunk]);
    while (this.recvBuffer.length >= 8) {
      const op = this.recvBuffer.readInt32LE(0);
      const len = this.recvBuffer.readInt32LE(4);
      if (len < 0 || len > 1024 * 1024) {
        this.cleanupSocket();
        return;
      }
      if (this.recvBuffer.length < 8 + len) return;
      const bodyBuf = this.recvBuffer.subarray(8, 8 + len);
      this.recvBuffer = this.recvBuffer.subarray(8 + len);

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(bodyBuf.toString('utf8')) as Record<string, unknown>;
      } catch {
        // ignore invalid json
      }

      if (op === OP_PING && this.socket) {
        this.socket.write(encodePacket(OP_PONG, parsed ?? {}));
      } else if (op === OP_CLOSE) {
        this.lastError = typeof parsed?.message === 'string' ? parsed.message : 'Discord closed IPC';
        this.cleanupSocket();
        return;
      } else if (op === OP_FRAME && parsed) {
        if (parsed.evt === 'READY') {
          this.handshakeDone = true;
          this.lastError = null;
          if (this.lastState) this.sendActivity(this.lastState);
        } else if (parsed.evt === 'ERROR') {
          const d = parsed.data as Record<string, unknown> | undefined;
          this.lastError = typeof d?.message === 'string' ? d.message : 'Discord RPC error';
        }
      }
    }
  }

  public updateActivity(state: DiscordStatePayload): void {
    this.lastState = state;
    if (state.clientId && state.clientId !== this.clientId) {
      this.setConfig(state.enabled, state.clientId);
      return;
    }
    if (state.enabled !== this.enabled) {
      this.setConfig(state.enabled, state.clientId);
      return;
    }
    if (!this.enabled) return;
    if (!this.socket) {
      this.tryConnect();
      this.ensureReconnectLoop();
      return;
    }
    if (this.handshakeDone) {
      this.sendActivity(state);
    }
  }

  private sendActivity(state: DiscordStatePayload): void {
    if (!this.socket || !this.connected || !this.handshakeDone) return;
    const nonce = `v999-${this.nonceCounter++}`;

    if (!state.trackTitle) {
      this.socket.write(
        encodePacket(OP_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: { pid: process.pid, activity: null },
          nonce,
        })
      );
      return;
    }

    const eraLabel = state.eraCode ? `${state.eraName ?? state.eraCode} [${state.eraCode}]` : state.album ?? '999 Vault';
    const modeTag = state.slowedReverb ? ` • Slowed ${state.speed.toFixed(2)}x` : '';
    const statusLine = state.isPlaying ? `${state.artist ?? 'Juice WRLD'} — ${eraLabel}${modeTag}` : `Paused — ${eraLabel}`;

    const activity: Record<string, unknown> = {
      type: 2, // Listening
      details: state.trackTitle.slice(0, 128),
      state: statusLine.slice(0, 128),
      assets: {
        large_image: 'vault999_logo',
        large_text: `999 Vault • ${eraLabel}`.slice(0, 128),
      },
    };

    if (state.isPlaying && state.durationSeconds > 0) {
      const nowSec = Math.floor(Date.now() / 1000);
      const start = nowSec - Math.floor(state.positionSeconds / Math.max(0.5, state.speed));
      const remaining = Math.max(0, state.durationSeconds - state.positionSeconds) / Math.max(0.5, state.speed);
      activity.timestamps = {
        start,
        end: nowSec + Math.floor(remaining),
      };
    }

    try {
      this.socket.write(
        encodePacket(OP_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: { pid: process.pid, activity },
          nonce,
        })
      );
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.cleanupSocket();
    }
  }

  public clearActivity(): void {
    if (!this.socket || !this.connected || !this.handshakeDone) return;
    try {
      this.socket.write(
        encodePacket(OP_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: { pid: process.pid, activity: null },
          nonce: `v999-clear-${this.nonceCounter++}`,
        })
      );
    } catch {
      // ignore
    }
  }

  private cleanupSocket(): void {
    this.connected = false;
    this.handshakeDone = false;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.destroy();
      this.socket = null;
    }
  }

  public disconnect(): void {
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearActivity();
    this.cleanupSocket();
  }
}
