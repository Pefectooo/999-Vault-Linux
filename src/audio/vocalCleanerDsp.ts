import type { VocalCleanerLevel } from '../types';

export interface VocalCleanerDspParams {
  hpfHz: number;
  bleedNotchHz: number;
  bleedNotchDb: number;
  bleedNotchQ: number;
  presenceHz: number;
  presenceDb: number;
  presenceQ: number;
  deEsserHz: number;
  deEsserDb: number;
  deEsserQ: number;
  gateThresholdDb: number;
  gateFloorGain: number;
  gateAttackSec: number;
  gateReleaseSec: number;
  limiterThresholdDb: number;
  limiterRatio: number;
  limiterKnee: number;
}

export function getVocalCleanerParams(level: VocalCleanerLevel): VocalCleanerDspParams {
  if (level === 'light') {
    return {
      hpfHz: 90,
      bleedNotchHz: 270,
      bleedNotchDb: -2.0,
      bleedNotchQ: 1.5,
      presenceHz: 3500,
      presenceDb: 1.5,
      presenceQ: 1.0,
      deEsserHz: 6800,
      deEsserDb: -1.8,
      deEsserQ: 2.2,
      gateThresholdDb: -42,
      gateFloorGain: 0.22,
      gateAttackSec: 0.008,
      gateReleaseSec: 0.14,
      limiterThresholdDb: -3.5,
      limiterRatio: 6,
      limiterKnee: 8,
    };
  }
  if (level === 'ultra') {
    return {
      hpfHz: 130,
      bleedNotchHz: 330,
      bleedNotchDb: -5.2,
      bleedNotchQ: 1.7,
      presenceHz: 4200,
      presenceDb: 3.4,
      presenceQ: 1.15,
      deEsserHz: 7400,
      deEsserDb: -4.5,
      deEsserQ: 2.6,
      gateThresholdDb: -31,
      gateFloorGain: 0.03,
      gateAttackSec: 0.006,
      gateReleaseSec: 0.095,
      limiterThresholdDb: -5.5,
      limiterRatio: 14,
      limiterKnee: 4,
    };
  }
  // 'studio' balanced studio vocal polish
  return {
    hpfHz: 110,
    bleedNotchHz: 300,
    bleedNotchDb: -3.6,
    bleedNotchQ: 1.6,
    presenceHz: 3800,
    presenceDb: 2.6,
    presenceQ: 1.1,
    deEsserHz: 7000,
    deEsserDb: -3.2,
    deEsserQ: 2.4,
    gateThresholdDb: -36,
    gateFloorGain: 0.08,
    gateAttackSec: 0.007,
    gateReleaseSec: 0.115,
    limiterThresholdDb: -4.5,
    limiterRatio: 10,
    limiterKnee: 6,
  };
}
