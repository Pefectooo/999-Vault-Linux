/**
 * 999 Vault — Clean Vocals AudioWorkletProcessor (Wave 2)
 *
 * Runs sample-accurate, allocation-free vocal cleanup directly on the Web Audio render thread:
 * 1. Hysteretic Downward Expander (separate open/close thresholds, hold timer, smooth floor cap)
 * 2. Split-Band Dynamic De-Esser (5.2–8.5 kHz RBJ bandpass sidechain -> dynamic peaking filter)
 *
 * Bypassed cleanly (unity pass-through) whenever `enabled` is false.
 */
class CleanVocalsProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = false;
    // Downward expander params
    this.openThresholdDb = -37;
    this.closeThresholdDb = -41.5;
    this.expanderRatio = 2.5;
    this.floorDb = -16;
    this.attackSec = 0.0055;
    this.holdSec = 0.088;
    this.releaseSec = 0.195;

    // Expander state
    this.isOpen = true;
    this.holdRemainingSec = 0;
    this.currentGateGainDb = 0;
    this.gateEnvRms = 0;
    this.smoothedGateLin = 1;

    // Split-band dynamic de-esser params
    this.deEsserHz = 6700;
    this.deEsserQ = 2.15;
    this.deEsserThresholdDb = -30;
    this.deEsserRatio = 4.2;
    this.deEsserMaxReductionDb = -5.5;
    this.deEsserAttackSec = 0.003;
    this.deEsserReleaseSec = 0.065;

    // Sidechain bandpass + per-channel peaking filter states (up to 2 channels)
    this.bpB0 = 0;
    this.bpB1 = 0;
    this.bpB2 = 0;
    this.bpA1 = 0;
    this.bpA2 = 0;
    this.bpX1 = 0;
    this.bpX2 = 0;
    this.bpY1 = 0;
    this.bpY2 = 0;

    this.currentDeEssDb = 0;
    this.pkX1 = [0, 0];
    this.pkX2 = [0, 0];
    this.pkY1 = [0, 0];
    this.pkY2 = [0, 0];

    this._updateBandpassCoeffs();

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (typeof msg.enabled === 'boolean') this.enabled = msg.enabled;
      if (Number.isFinite(msg.gateOpenThresholdDb)) this.openThresholdDb = msg.gateOpenThresholdDb;
      if (Number.isFinite(msg.gateCloseThresholdDb)) this.closeThresholdDb = msg.gateCloseThresholdDb;
      if (Number.isFinite(msg.expanderRatio)) this.expanderRatio = msg.expanderRatio;
      if (Number.isFinite(msg.gateFloorDb)) this.floorDb = msg.gateFloorDb;
      if (Number.isFinite(msg.gateAttackSec)) this.attackSec = msg.gateAttackSec;
      if (Number.isFinite(msg.gateHoldSec)) this.holdSec = msg.gateHoldSec;
      if (Number.isFinite(msg.gateReleaseSec)) this.releaseSec = msg.gateReleaseSec;
      let recomputeBp = false;
      if (Number.isFinite(msg.deEsserHz) && msg.deEsserHz !== this.deEsserHz) {
        this.deEsserHz = msg.deEsserHz;
        recomputeBp = true;
      }
      if (Number.isFinite(msg.deEsserQ)) this.deEsserQ = msg.deEsserQ;
      if (Number.isFinite(msg.deEsserThresholdDb)) this.deEsserThresholdDb = msg.deEsserThresholdDb;
      if (Number.isFinite(msg.deEsserRatio)) this.deEsserRatio = msg.deEsserRatio;
      if (Number.isFinite(msg.deEsserMaxReductionDb)) this.deEsserMaxReductionDb = msg.deEsserMaxReductionDb;
      if (Number.isFinite(msg.deEsserAttackSec)) this.deEsserAttackSec = msg.deEsserAttackSec;
      if (Number.isFinite(msg.deEsserReleaseSec)) this.deEsserReleaseSec = msg.deEsserReleaseSec;
      if (recomputeBp) this._updateBandpassCoeffs();
    };
  }

  _updateBandpassCoeffs() {
    const sr = Math.max(8000, sampleRate || 48000);
    const freq = Math.max(2000, Math.min(sr * 0.44, this.deEsserHz));
    const w0 = (2 * Math.PI * freq) / sr;
    const sinW0 = Math.sin(w0);
    const cosW0 = Math.cos(w0);
    const alpha = sinW0 / (2 * 2.0);
    const a0 = 1 + alpha;
    this.bpB0 = alpha / a0;
    this.bpB1 = 0;
    this.bpB2 = -alpha / a0;
    this.bpA1 = (-2 * cosW0) / a0;
    this.bpA2 = (1 - alpha) / a0;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !output || input.length === 0 || output.length === 0) {
      return true;
    }

    const chCount = Math.min(input.length, output.length, 2);
    const frameLen = input[0] ? input[0].length : 0;
    if (frameLen === 0) return true;

    if (!this.enabled) {
      for (let ch = 0; ch < chCount; ch++) {
        output[ch].set(input[ch]);
      }
      this.currentGateGainDb = 0;
      this.smoothedGateLin = 1;
      this.currentDeEssDb = 0;
      return true;
    }

    const sr = Math.max(8000, sampleRate || 48000);
    const dt = frameLen / sr;
    const in0 = input[0];
    const in1 = chCount > 1 ? input[1] : in0;

    // 1. Measure mono RMS & sibilance-band RMS over this 128-sample render quantum (~2.67 ms at 48 kHz)
    let broadSq = 0;
    let sibSq = 0;
    for (let i = 0; i < frameLen; i++) {
      const m = chCount > 1 ? 0.5 * (in0[i] + in1[i]) : in0[i];
      broadSq += m * m;
      const yBp =
        this.bpB0 * m +
        this.bpB1 * this.bpX1 +
        this.bpB2 * this.bpX2 -
        this.bpA1 * this.bpY1 -
        this.bpA2 * this.bpY2;
      this.bpX2 = this.bpX1;
      this.bpX1 = m;
      this.bpY2 = this.bpY1;
      this.bpY1 = yBp;
      sibSq += yBp * yBp;
    }

    const broadRms = Math.sqrt(broadSq / frameLen);
    const sibRms = Math.sqrt(sibSq / frameLen);

    // 2. Hysteretic Downward Expander update
    const detAlpha = 1 - Math.exp(-dt / 0.008);
    this.gateEnvRms += (broadRms - this.gateEnvRms) * detAlpha;
    const levelDb = this.gateEnvRms <= 1e-6 ? -120 : 20 * Math.log10(this.gateEnvRms);

    if (this.isOpen) {
      if (levelDb >= this.closeThresholdDb) {
        this.holdRemainingSec = this.holdSec;
      } else if (this.holdRemainingSec > 0) {
        this.holdRemainingSec = Math.max(0, this.holdRemainingSec - dt);
      } else {
        this.isOpen = false;
      }
    } else if (levelDb >= this.openThresholdDb) {
      this.isOpen = true;
      this.holdRemainingSec = this.holdSec;
    }

    let targetGateDb = 0;
    if (!this.isOpen) {
      const underDb = Math.max(0, this.closeThresholdDb - levelDb);
      const kneeDb = 6;
      const slope = Math.max(0, this.expanderRatio - 1) / Math.max(1, this.expanderRatio);
      const redDb =
        underDb < kneeDb
          ? slope * ((underDb * underDb) / (2 * kneeDb))
          : slope * (underDb - kneeDb * 0.5);
      targetGateDb = Math.max(this.floorDb, -redDb);
    }

    const gateTc = targetGateDb > this.currentGateGainDb ? this.attackSec : this.releaseSec;
    const gateAlpha = 1 - Math.exp(-dt / Math.max(0.001, gateTc));
    this.currentGateGainDb += (targetGateDb - this.currentGateGainDb) * gateAlpha;
    if (this.currentGateGainDb < this.floorDb) this.currentGateGainDb = this.floorDb;
    if (this.currentGateGainDb > 0) this.currentGateGainDb = 0;

    const targetGateLin = Math.pow(10, this.currentGateGainDb / 20);
    const prevGateLin = this.smoothedGateLin;
    const gateStep = (targetGateLin - prevGateLin) / frameLen;

    // 3. Split-Band Dynamic De-Esser reduction update
    const sibDb = sibRms <= 1e-6 ? -120 : 20 * Math.log10(sibRms);
    const broadDb = broadRms <= 1e-6 ? -120 : 20 * Math.log10(broadRms);
    const relExcess = sibDb - (broadDb - 14);
    const absExcess = sibDb - this.deEsserThresholdDb;
    const effExcess = Math.min(absExcess, Math.max(0, relExcess + 4));

    let targetDeEssDb = 0;
    if (effExcess > 0 && absExcess > 0) {
      const slope = Math.max(0, this.deEsserRatio - 1) / Math.max(1, this.deEsserRatio);
      targetDeEssDb = Math.max(this.deEsserMaxReductionDb, Math.min(0, -effExcess * slope * 1.15));
    }

    const deTc = targetDeEssDb < this.currentDeEssDb ? this.deEsserAttackSec : this.deEsserReleaseSec;
    const deAlpha = 1 - Math.exp(-dt / Math.max(0.001, deTc));
    this.currentDeEssDb += (targetDeEssDb - this.currentDeEssDb) * deAlpha;

    // 4. Apply interpolated expander gain + dynamic peaking filter (flat bypass when < 0.02 dB)
    const applyDeEss = Math.abs(this.currentDeEssDb) >= 0.02;
    let pkB0 = 1;
    let pkB1 = 0;
    let pkB2 = 0;
    let pkA1 = 0;
    let pkA2 = 0;

    if (applyDeEss) {
      const freq = Math.max(2000, Math.min(sr * 0.44, this.deEsserHz));
      const A = Math.pow(10, this.currentDeEssDb / 40);
      const w0 = (2 * Math.PI * freq) / sr;
      const sinW0 = Math.sin(w0);
      const cosW0 = Math.cos(w0);
      const alpha = sinW0 / (2 * Math.max(0.4, this.deEsserQ));
      const a0 = 1 + alpha / A;
      pkB0 = (1 + alpha * A) / a0;
      pkB1 = (-2 * cosW0) / a0;
      pkB2 = (1 - alpha * A) / a0;
      pkA1 = (-2 * cosW0) / a0;
      pkA2 = (1 - alpha / A) / a0;
    }

    for (let ch = 0; ch < chCount; ch++) {
      const inp = input[ch];
      const out = output[ch];
      let x1 = this.pkX1[ch];
      let x2 = this.pkX2[ch];
      let y1 = this.pkY1[ch];
      let y2 = this.pkY2[ch];
      let g = prevGateLin;

      if (applyDeEss) {
        for (let i = 0; i < frameLen; i++) {
          g += gateStep;
          const x = inp[i] * g;
          const y = pkB0 * x + pkB1 * x1 + pkB2 * x2 - pkA1 * y1 - pkA2 * y2;
          x2 = x1;
          x1 = x;
          y2 = y1;
          y1 = y;
          out[i] = y;
        }
      } else {
        for (let i = 0; i < frameLen; i++) {
          g += gateStep;
          const x = inp[i] * g;
          x2 = x1;
          x1 = x;
          y2 = y1;
          y1 = x;
          out[i] = x;
        }
      }

      this.pkX1[ch] = x1;
      this.pkX2[ch] = x2;
      this.pkY1[ch] = y1;
      this.pkY2[ch] = y2;
    }

    this.smoothedGateLin = targetGateLin;
    return true;
  }
}

registerProcessor('clean-vocals-processor', CleanVocalsProcessor);
