import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import type { KeyBinding, ShortcutActionId } from '../types';

export interface ShortcutMeta {
  id: ShortcutActionId;
  label: string;
  category: 'Playback' | 'Navigation & Views' | 'Studio & Audio';
}

export const SHORTCUT_META: ShortcutMeta[] = [
  { id: 'playPause', label: 'Play / Pause', category: 'Playback' },
  { id: 'nextTrack', label: 'Next Track', category: 'Playback' },
  { id: 'prevTrack', label: 'Previous Track', category: 'Playback' },
  { id: 'seekForward', label: 'Seek Forward (+5s)', category: 'Playback' },
  { id: 'seekBackward', label: 'Seek Backward (-5s)', category: 'Playback' },
  { id: 'volumeUp', label: 'Volume Up (+5%)', category: 'Playback' },
  { id: 'volumeDown', label: 'Volume Down (-5%)', category: 'Playback' },
  { id: 'toggleMute', label: 'Mute / Unmute', category: 'Playback' },
  { id: 'toggleLike', label: 'Like / Unlike Current Track', category: 'Playback' },
  { id: 'toggleStopAfter', label: 'Stop After Current Track', category: 'Playback' },
  { id: 'toggleAutoMix', label: 'Toggle Auto-Mix DJ Mode', category: 'Studio & Audio' },
  { id: 'toggleSlowed', label: 'Toggle Slowed + Reverb', category: 'Studio & Audio' },
  { id: 'toggleEq', label: 'Open 10-Band Equalizer', category: 'Studio & Audio' },
  { id: 'toggleLoopAB', label: 'Cycle A–B Loop (A → B → Clear)', category: 'Studio & Audio' },
  { id: 'toggleKaraoke', label: 'Toggle Fullscreen Karaoke', category: 'Navigation & Views' },
  { id: 'toggleQueue', label: 'Toggle Playback Queue Drawer', category: 'Navigation & Views' },
  { id: 'openSearch', label: 'Open Command Palette & Search', category: 'Navigation & Views' },
  { id: 'openShortcuts', label: 'Open Keyboard Shortcuts', category: 'Navigation & Views' },
];

export const DEFAULT_SHORTCUT_BINDINGS: Record<ShortcutActionId, KeyBinding> = {
  playPause: { code: 'Space' },
  nextTrack: { code: 'ArrowRight', shift: true },
  prevTrack: { code: 'ArrowLeft', shift: true },
  seekForward: { code: 'ArrowRight' },
  seekBackward: { code: 'ArrowLeft' },
  volumeUp: { code: 'ArrowUp' },
  volumeDown: { code: 'ArrowDown' },
  toggleMute: { code: 'KeyM' },
  toggleLike: { code: 'KeyH' },
  toggleStopAfter: { code: 'KeyE', shift: true },
  toggleAutoMix: { code: 'KeyD', shift: true },
  toggleSlowed: { code: 'KeyS', shift: true },
  toggleEq: { code: 'KeyE' },
  toggleLoopAB: { code: 'KeyB' },
  toggleKaraoke: { code: 'KeyF' },
  toggleQueue: { code: 'KeyQ' },
  openSearch: { code: 'KeyK', ctrl: true },
  openShortcuts: { code: 'Slash', shift: true },
};

const MODIFIER_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
]);

export function normalizeBinding(b: KeyBinding): KeyBinding {
  return {
    code: b.code,
    ctrl: Boolean(b.ctrl),
    shift: Boolean(b.shift),
    alt: Boolean(b.alt),
  };
}

export function bindingEquals(a: KeyBinding, b: KeyBinding): boolean {
  return (
    a.code === b.code &&
    Boolean(a.ctrl) === Boolean(b.ctrl) &&
    Boolean(a.shift) === Boolean(b.shift) &&
    Boolean(a.alt) === Boolean(b.alt)
  );
}

export function formatCodeLabel(code: string): string {
  if (code === 'Space') return 'Space';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'Slash') return '/';
  if (code === 'Backslash') return '\\';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  if (code === 'Minus') return '-';
  if (code === 'Equal') return '=';
  if (code === 'Comma') return ',';
  if (code === 'Period') return '.';
  if (code === 'Semicolon') return ';';
  if (code === 'Quote') return "'";
  if (code === 'Backquote') return '`';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

export function formatBindingKeys(binding: KeyBinding): string[] {
  const keys: string[] = [];
  if (binding.ctrl) keys.push('Ctrl');
  if (binding.alt) keys.push('Alt');
  if (binding.shift) {
    if (binding.code === 'Slash' && !binding.ctrl && !binding.alt) {
      return ['?'];
    }
    keys.push('Shift');
  }
  keys.push(formatCodeLabel(binding.code));
  return keys;
}

export function matchesKeyEvent(
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
  binding: KeyBinding
): boolean {
  const ctrlPressed = Boolean(e.ctrlKey || e.metaKey);
  return (
    e.code === binding.code &&
    ctrlPressed === Boolean(binding.ctrl) &&
    Boolean(e.shiftKey) === Boolean(binding.shift) &&
    Boolean(e.altKey) === Boolean(binding.alt)
  );
}

export function eventToKeyBinding(
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>
): KeyBinding | null {
  if (!e.code || MODIFIER_CODES.has(e.code) || e.code === 'Escape' || e.code === 'Tab') {
    return null;
  }
  return normalizeBinding({
    code: e.code,
    ctrl: Boolean(e.ctrlKey || e.metaKey),
    shift: Boolean(e.shiftKey),
    alt: Boolean(e.altKey),
  });
}

export function findBindingConflict(
  bindings: Record<ShortcutActionId, KeyBinding>,
  targetAction: ShortcutActionId,
  candidate: KeyBinding
): ShortcutActionId | null {
  const entries = Object.entries(bindings) as Array<[ShortcutActionId, KeyBinding]>;
  for (const [id, existing] of entries) {
    if (id === targetAction) continue;
    if (bindingEquals(existing, candidate)) {
      return id;
    }
  }
  return null;
}

interface ShortcutsState {
  bindings: Record<ShortcutActionId, KeyBinding>;
  recordingAction: ShortcutActionId | null;
  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  setRecordingAction: (action: ShortcutActionId | null) => void;
  setBinding: (action: ShortcutActionId, binding: KeyBinding) => void;
  swapBindings: (actionA: ShortcutActionId, actionB: ShortcutActionId, newBindingForA: KeyBinding) => void;
  resetBinding: (action: ShortcutActionId) => void;
  resetAllBindings: () => void;
}

export const useShortcutsStore = create<ShortcutsState>((set, get) => ({
  bindings: { ...DEFAULT_SHORTCUT_BINDINGS },
  recordingAction: null,

  hydrate: async () => {
    const saved = await vaultApi.storage.read<{
      shortcuts?: Partial<Record<ShortcutActionId, KeyBinding>>;
    }>('settings', {});
    if (!saved.shortcuts || typeof saved.shortcuts !== 'object') return;
    const merged: Record<ShortcutActionId, KeyBinding> = { ...DEFAULT_SHORTCUT_BINDINGS };
    for (const meta of SHORTCUT_META) {
      const candidate = saved.shortcuts[meta.id];
      if (candidate && typeof candidate.code === 'string' && candidate.code.length > 0) {
        merged[meta.id] = normalizeBinding(candidate);
      }
    }
    set({ bindings: merged });
  },

  persist: async () => {
    const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
    await vaultApi.storage.write('settings', {
      ...prev,
      shortcuts: get().bindings,
    });
  },

  setRecordingAction: (recordingAction) => set({ recordingAction }),

  setBinding: (action, binding) => {
    set((s) => ({
      bindings: { ...s.bindings, [action]: normalizeBinding(binding) },
      recordingAction: null,
    }));
    void get().persist();
  },

  swapBindings: (actionA, actionB, newBindingForA) => {
    set((s) => {
      const prevA = s.bindings[actionA];
      return {
        bindings: {
          ...s.bindings,
          [actionA]: normalizeBinding(newBindingForA),
          [actionB]: normalizeBinding(prevA),
        },
        recordingAction: null,
      };
    });
    void get().persist();
  },

  resetBinding: (action) => {
    set((s) => ({
      bindings: { ...s.bindings, [action]: { ...DEFAULT_SHORTCUT_BINDINGS[action] } },
    }));
    void get().persist();
  },

  resetAllBindings: () => {
    set({ bindings: { ...DEFAULT_SHORTCUT_BINDINGS }, recordingAction: null });
    void get().persist();
  },
}));
