import type { MprisStatePayload, MprisStatus } from './types.js';
import { resolveCoverFilePath } from './diskCache.js';

export type MprisCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'playPause' }
  | { type: 'stop' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'seek'; offsetSeconds: number }
  | { type: 'setPosition'; positionSeconds: number }
  | { type: 'setVolume'; volume: number }
  | { type: 'setShuffle'; shuffle: boolean }
  | { type: 'setLoopStatus'; loopStatus: 'None' | 'Playlist' | 'Track' }
  | { type: 'setRate'; rate: number }
  | { type: 'raise' }
  | { type: 'quit' };

// =========================================================================
//  MPRIS2 D-BUS BRIDGE — LINUX MEDIA KEYS & DESKTOP WIDGETS
// =========================================================================
//  Exposes `org.mpris.MediaPlayer2.vault999` so GNOME/KDE/Hyprland/Waybar
//  and Bluetooth headset play/pause buttons actually talk to us.
//  Rule #1: Headless/SSH/minimal WM sessions often lack D-Bus completely —
//  degrade quietly instead of throwing an unhandled rejection on startup.
// =========================================================================
const BUS_NAME = 'org.mpris.MediaPlayer2.vault999';
const OBJECT_PATH = '/org/mpris/MediaPlayer2';

function makeTrackObjectPath(trackId: string | null): string {
  if (!trackId) return '/org/mpris/MediaPlayer2/TrackList/NoTrack';
  const clean = trackId.replace(/[^a-zA-Z0-9_]/g, '_');
  return `/org/vault999/track/t_${clean}`;
}

export class MprisService {
  private active = false;
  private error: string | null = null;
  private bus: { disconnect?: () => void } | null = null;
  private playerInterface: {
    emitPropertiesChanged?: (changed: Record<string, unknown>, invalidated?: string[]) => void;
    Seeked?: (positionUs: bigint) => bigint;
  } | null = null;
  private onCommand: (cmd: MprisCommand) => void;
  private state: MprisStatePayload = {
    trackId: null,
    title: '999 Vault',
    artist: 'Juice WRLD',
    album: 'Local Vault',
    era: null,
    lengthSeconds: 0,
    positionSeconds: 0,
    isPlaying: false,
    volume: 1,
    rate: 1,
    shuffle: false,
    repeat: 'off',
    artCacheKey: null,
    canGoNext: false,
    canGoPrevious: false,
  };
  private currentArtUrl = '';
  private dbusVariantCtor: (new (sig: string, val: unknown) => unknown) | null = null;
  private enabled = true;

  constructor(onCommand: (cmd: MprisCommand) => void) {
    this.onCommand = onCommand;
  }

  public getStatus(): MprisStatus {
    return {
      active: this.active,
      busName: BUS_NAME,
      error: this.error,
    };
  }

  public async start(): Promise<void> {
    if (process.platform !== 'linux' || !this.enabled || this.active) return;
    // Bail out calmly when `DBUS_SESSION_BUS_ADDRESS` is absent (TTY launch,
    // container, stripped session). Audio playback matters more than Waybar.
    if (!process.env.DBUS_SESSION_BUS_ADDRESS) {
      this.error = 'No D-Bus session bus detected (DBUS_SESSION_BUS_ADDRESS unset)';
      return;
    }

    try {
      const dbusMod = await import('@particle/dbus-next');
      const dbus = dbusMod as unknown as {
        sessionBus: () => {
          requestName: (name: string) => Promise<number>;
          export: (path: string, iface: unknown) => void;
          disconnect: () => void;
          on: (event: string, listener: (err: unknown) => void) => void;
        };
        Variant: new (sig: string, val: unknown) => unknown;
        interface: {
          Interface: {
            new (name: string): object;
            configureMembers: (members: Record<string, unknown>) => void;
          };
        };
      };

      const Variant = dbus.Variant;
      const BaseInterface = dbus.interface.Interface;
      this.dbusVariantCtor = Variant;

      const self = this;

      class RootInterface extends BaseInterface {
        get CanQuit(): boolean { return true; }
        get CanRaise(): boolean { return true; }
        get HasTrackList(): boolean { return false; }
        get Identity(): string { return '999 Vault'; }
        get DesktopEntry(): string { return '999-vault'; }
        get SupportedUriSchemes(): string[] { return ['file']; }
        get SupportedMimeTypes(): string[] {
          return ['audio/mpeg', 'audio/flac', 'audio/wav', 'audio/mp4', 'audio/ogg', 'audio/aac'];
        }
        Raise(): void {
          self.onCommand({ type: 'raise' });
        }
        Quit(): void {
          self.onCommand({ type: 'quit' });
        }
      }

      RootInterface.configureMembers({
        properties: {
          CanQuit: { signature: 'b', access: 'read' },
          CanRaise: { signature: 'b', access: 'read' },
          HasTrackList: { signature: 'b', access: 'read' },
          Identity: { signature: 's', access: 'read' },
          DesktopEntry: { signature: 's', access: 'read' },
          SupportedUriSchemes: { signature: 'as', access: 'read' },
          SupportedMimeTypes: { signature: 'as', access: 'read' },
        },
        methods: {
          Raise: { inSignature: '', outSignature: '' },
          Quit: { inSignature: '', outSignature: '' },
        },
      });

      class PlayerInterface extends BaseInterface {
        get PlaybackStatus(): string {
          if (!self.state.trackId) return 'Stopped';
          return self.state.isPlaying ? 'Playing' : 'Paused';
        }
        get LoopStatus(): string {
          if (self.state.repeat === 'one') return 'Track';
          if (self.state.repeat === 'all') return 'Playlist';
          return 'None';
        }
        set LoopStatus(value: string) {
          const valid = value === 'Track' || value === 'Playlist' ? value : 'None';
          self.onCommand({ type: 'setLoopStatus', loopStatus: valid });
        }
        get Rate(): number { return self.state.rate || 1.0; }
        set Rate(val: number) {
          const clamped = Math.max(0.5, Math.min(1.25, val));
          self.onCommand({ type: 'setRate', rate: clamped });
        }
        get Shuffle(): boolean { return self.state.shuffle; }
        set Shuffle(val: boolean) {
          self.onCommand({ type: 'setShuffle', shuffle: Boolean(val) });
        }
        get Metadata(): Record<string, unknown> {
          return self.buildMetadataDict();
        }
        get Volume(): number { return Math.max(0, Math.min(1, self.state.volume)); }
        set Volume(val: number) {
          self.onCommand({ type: 'setVolume', volume: Math.max(0, Math.min(1, val)) });
        }
        get Position(): bigint {
          return BigInt(Math.max(0, Math.round(self.state.positionSeconds * 1_000_000)));
        }
        get MinimumRate(): number { return 0.5; }
        get MaximumRate(): number { return 1.25; }
        get CanGoNext(): boolean { return self.state.canGoNext; }
        get CanGoPrevious(): boolean { return self.state.canGoPrevious; }
        get CanPlay(): boolean { return Boolean(self.state.trackId); }
        get CanPause(): boolean { return Boolean(self.state.trackId); }
        get CanSeek(): boolean { return Boolean(self.state.trackId); }
        get CanControl(): boolean { return true; }

        Next(): void { self.onCommand({ type: 'next' }); }
        Previous(): void { self.onCommand({ type: 'previous' }); }
        Pause(): void { self.onCommand({ type: 'pause' }); }
        PlayPause(): void { self.onCommand({ type: 'playPause' }); }
        Stop(): void { self.onCommand({ type: 'stop' }); }
        Play(): void { self.onCommand({ type: 'play' }); }
        Seek(offsetUs: bigint): void {
          self.onCommand({ type: 'seek', offsetSeconds: Number(offsetUs) / 1_000_000 });
        }
        SetPosition(_trackId: string, positionUs: bigint): void {
          self.onCommand({ type: 'setPosition', positionSeconds: Math.max(0, Number(positionUs) / 1_000_000) });
        }
        OpenUri(_uri: string): void {
          // Local library player ignores remote URI open requests
        }
        Seeked(positionUs: bigint): bigint {
          return positionUs;
        }
      }

      PlayerInterface.configureMembers({
        properties: {
          PlaybackStatus: { signature: 's', access: 'read' },
          LoopStatus: { signature: 's', access: 'readwrite' },
          Rate: { signature: 'd', access: 'readwrite' },
          Shuffle: { signature: 'b', access: 'readwrite' },
          Metadata: { signature: 'a{sv}', access: 'read' },
          Volume: { signature: 'd', access: 'readwrite' },
          Position: { signature: 'x', access: 'read' },
          MinimumRate: { signature: 'd', access: 'read' },
          MaximumRate: { signature: 'd', access: 'read' },
          CanGoNext: { signature: 'b', access: 'read' },
          CanGoPrevious: { signature: 'b', access: 'read' },
          CanPlay: { signature: 'b', access: 'read' },
          CanPause: { signature: 'b', access: 'read' },
          CanSeek: { signature: 'b', access: 'read' },
          CanControl: { signature: 'b', access: 'read' },
        },
        methods: {
          Next: { inSignature: '', outSignature: '' },
          Previous: { inSignature: '', outSignature: '' },
          Pause: { inSignature: '', outSignature: '' },
          PlayPause: { inSignature: '', outSignature: '' },
          Stop: { inSignature: '', outSignature: '' },
          Play: { inSignature: '', outSignature: '' },
          Seek: { inSignature: 'x', outSignature: '' },
          SetPosition: { inSignature: 'ox', outSignature: '' },
          OpenUri: { inSignature: 's', outSignature: '' },
        },
        signals: {
          Seeked: { signature: 'x' },
        },
      });

      const bus = dbus.sessionBus();
      bus.on('error', (err) => {
        this.error = err instanceof Error ? err.message : String(err);
      });

      const rootIface = new RootInterface('org.mpris.MediaPlayer2');
      const playerIface = new PlayerInterface('org.mpris.MediaPlayer2.Player');

      await bus.requestName(BUS_NAME);
      bus.export(OBJECT_PATH, rootIface);
      bus.export(OBJECT_PATH, playerIface);

      this.bus = bus;
      this.playerInterface = playerIface as unknown as typeof this.playerInterface;
      this.active = true;
      this.error = null;
    } catch (err) {
      this.active = false;
      this.error = err instanceof Error ? err.message : String(err);
    }
  }

  private buildMetadataDict(): Record<string, unknown> {
    const V = this.dbusVariantCtor;
    if (!V) return {};
    const dict: Record<string, unknown> = {
      'mpris:trackid': new V('o', makeTrackObjectPath(this.state.trackId)),
    };
    if (this.state.trackId) {
      dict['xesam:title'] = new V('s', this.state.title || 'Unknown Title');
      dict['xesam:artist'] = new V('as', [this.state.artist || 'Juice WRLD']);
      dict['xesam:album'] = new V('s', this.state.era ? `${this.state.album} [${this.state.era}]` : this.state.album || '999 Vault');
      dict['mpris:length'] = new V('x', BigInt(Math.max(0, Math.round(this.state.lengthSeconds * 1_000_000))));
      if (this.currentArtUrl) {
        dict['mpris:artUrl'] = new V('s', this.currentArtUrl);
      }
    }
    return dict;
  }

  public async setEnabled(enabled: boolean): Promise<void> {
    this.enabled = enabled;
    if (enabled && !this.active) {
      await this.start();
    } else if (!enabled && this.active) {
      this.stop();
    }
  }

  public async updateState(next: MprisStatePayload): Promise<void> {
    const prev = this.state;
    this.state = next;

    if (next.artCacheKey !== prev.artCacheKey) {
      if (next.artCacheKey) {
        const resolved = await resolveCoverFilePath(next.artCacheKey);
        this.currentArtUrl = resolved ? `file://${resolved}` : '';
      } else {
        this.currentArtUrl = '';
      }
    }

    if (!this.active || !this.playerInterface) return;
    try {
      const iface = this.playerInterface as {
        $properties?: Record<string, unknown>;
      };
      const V = this.dbusVariantCtor;
      if (!V) return;

      const changed: Record<string, unknown> = {};
      if (prev.isPlaying !== next.isPlaying || prev.trackId !== next.trackId) {
        changed.PlaybackStatus = !next.trackId ? 'Stopped' : next.isPlaying ? 'Playing' : 'Paused';
      }
      if (
        prev.trackId !== next.trackId ||
        prev.title !== next.title ||
        prev.artist !== next.artist ||
        prev.album !== next.album ||
        prev.artCacheKey !== next.artCacheKey ||
        Math.abs(prev.lengthSeconds - next.lengthSeconds) > 0.5
      ) {
        changed.Metadata = this.buildMetadataDict();
      }
      if (prev.shuffle !== next.shuffle) changed.Shuffle = next.shuffle;
      if (prev.repeat !== next.repeat) {
        changed.LoopStatus = next.repeat === 'one' ? 'Track' : next.repeat === 'all' ? 'Playlist' : 'None';
      }
      if (Math.abs(prev.rate - next.rate) > 0.01) changed.Rate = next.rate;
      if (Math.abs(prev.volume - next.volume) > 0.01) changed.Volume = next.volume;
      if (prev.canGoNext !== next.canGoNext) changed.CanGoNext = next.canGoNext;
      if (prev.canGoPrevious !== next.canGoPrevious) changed.CanGoPrevious = next.canGoPrevious;
      if (Boolean(prev.trackId) !== Boolean(next.trackId)) {
        changed.CanPlay = Boolean(next.trackId);
        changed.CanPause = Boolean(next.trackId);
        changed.CanSeek = Boolean(next.trackId);
      }

      if (Object.keys(changed).length > 0) {
        const mod = await import('@particle/dbus-next');
        const dbus = mod as unknown as {
          interface: {
            Interface: {
              emitPropertiesChanged: (i: unknown, c: Record<string, unknown>, inv?: string[]) => void;
            };
          };
        };
        if (typeof dbus.interface.Interface.emitPropertiesChanged === 'function') {
          dbus.interface.Interface.emitPropertiesChanged(iface, changed, []);
        }
      }

      if (Math.abs(next.positionSeconds - prev.positionSeconds) > 2.5 && typeof this.playerInterface.Seeked === 'function') {
        this.playerInterface.Seeked(BigInt(Math.max(0, Math.round(next.positionSeconds * 1_000_000))));
      }
    } catch {
      // swallow transient dbus emit errors cleanly
    }
  }

  public stop(): void {
    this.active = false;
    try {
      this.bus?.disconnect?.();
    } catch {
      // ignore
    }
    this.bus = null;
    this.playerInterface = null;
  }
}
