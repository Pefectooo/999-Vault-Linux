import type { AudioDeviceProfile } from '../types';

export function normalizeDeviceLabel(label: string | null | undefined): string {
  return (label ?? '')
    .toLowerCase()
    .replace(/\([0-9a-f]{4}:[0-9a-f]{4}\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a saved AudioDeviceProfile by exact deviceId first, then falls back
 * to normalized deviceLabel (crucial on Linux PipeWire/PulseAudio where deviceId hashes rotate across boots).
 */
export function findMatchingDeviceProfile(
  profiles: AudioDeviceProfile[],
  deviceId: string | null | undefined,
  deviceLabel?: string | null
): AudioDeviceProfile | null {
  if (!profiles.length) return null;
  if (deviceId) {
    const exact = profiles.find((p) => p.deviceId === deviceId);
    if (exact) return exact;
  }
  const normLabel = normalizeDeviceLabel(deviceLabel);
  if (normLabel && normLabel !== 'default' && normLabel !== 'system default') {
    const byLabel = profiles.find((p) => normalizeDeviceLabel(p.deviceLabel) === normLabel);
    if (byLabel) return byLabel;
  }
  return null;
}
