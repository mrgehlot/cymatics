// Audio sources: tone generator, microphone and audio files, plus spectral peak detection.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.mode = 'tone';
    this.osc = null;
    this.toneGain = null;
    this.micStream = null;
    this.micSrc = null;
    this.fileEl = null;
    this.fileSrc = null;
  }

  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.smoothingTimeConstant = 0.55;
      this.analyser.minDecibels = -110;
      this.analyser.maxDecibels = -10;
      this.spec = new Float32Array(this.analyser.frequencyBinCount);
      this.timeBuf = new Float32Array(this.analyser.fftSize);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  // ---------------- tone
  setTone({ on, freq, wave, volume }) {
    if (!on) {
      if (this.toneGain) this.toneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      return;
    }
    const ctx = this.ensure();
    if (!this.osc) {
      this.osc = ctx.createOscillator();
      this.toneGain = ctx.createGain();
      this.toneGain.gain.value = 0;
      this.osc.connect(this.toneGain).connect(ctx.destination);
      this.osc.start();
    }
    if (this.osc.type !== wave) this.osc.type = wave;
    this.osc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.012);
    // square and sawtooth waves are much louder than a sine at the same amplitude
    const k = wave === 'square' ? 0.35 : wave === 'sawtooth' ? 0.45 : 1;
    this.toneGain.gain.setTargetAtTime(volume * volume * 0.5 * k, ctx.currentTime, 0.03);
  }

  // ---------------- microphone
  async startMic() {
    const ctx = this.ensure();
    this.stopFile();
    if (this.micSrc) return;
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.micSrc = ctx.createMediaStreamSource(this.micStream);
    this.micSrc.connect(this.analyser); // not to the speakers: no feedback
  }

  stopMic() {
    if (this.micSrc) this.micSrc.disconnect();
    if (this.micStream) this.micStream.getTracks().forEach((t) => t.stop());
    this.micSrc = null;
    this.micStream = null;
  }

  // ---------------- file
  async playFile(file) {
    const ctx = this.ensure();
    this.stopMic();
    if (!this.fileEl) {
      this.fileEl = new Audio();
      this.fileEl.loop = true;
      this.fileEl.crossOrigin = 'anonymous';
      this.fileSrc = ctx.createMediaElementSource(this.fileEl);
      this.fileSrc.connect(this.analyser);
      this.fileSrc.connect(ctx.destination);
    }
    if (this.fileUrl) URL.revokeObjectURL(this.fileUrl);
    this.fileUrl = URL.createObjectURL(file);
    this.fileEl.src = this.fileUrl;
    await this.fileEl.play();
  }

  toggleFile() {
    if (!this.fileEl || !this.fileEl.src) return false;
    if (this.fileEl.paused) { this.ensure(); this.fileEl.play(); return true; }
    this.fileEl.pause();
    return false;
  }

  stopFile() {
    if (this.fileEl) this.fileEl.pause();
  }

  get filePlaying() {
    return !!(this.fileEl && !this.fileEl.paused);
  }

  // ---------------- analysis
  /**
   * Strongest spectral peaks of the live input (mic or file).
   * Each peak is a sinusoidal force on the plate; `a` is its amplitude relative to a
   * reference level, scaled by the sensitivity.
   */
  analyse(sensitivity, gateDb = -200) {
    if (!this.analyser) return { peaks: [], level: 0, spec: null };
    const an = this.analyser, spec = this.spec;
    an.getFloatFrequencyData(spec);
    an.getFloatTimeDomainData(this.timeBuf);
    let rms = 0;
    for (let i = 0; i < this.timeBuf.length; i++) rms += this.timeBuf[i] * this.timeBuf[i];
    rms = Math.sqrt(rms / this.timeBuf.length);
    const level = Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-9) + 60) / 50));

    const binHz = this.ctx.sampleRate / an.fftSize;
    const lo = Math.max(2, Math.floor(40 / binHz)), hi = Math.min(spec.length - 3, Math.ceil(6000 / binHz));
    let gmax = -Infinity;
    for (let i = lo; i < hi; i++) if (spec[i] > gmax) gmax = spec[i];
    // noise gate: when nothing is louder than the gate, the plate isn't driven
    if (gmax < gateDb) return { peaks: [], level, spec, binHz, gated: true };
    const floor = Math.max(-88, gmax - 32);
    const cand = [];
    for (let i = lo; i < hi; i++) {
      const v = spec[i];
      if (v < floor || v < spec[i - 1] || v < spec[i + 1] || v < spec[i - 2] || v < spec[i + 2]) continue;
      // parabolic interpolation for a sub-bin frequency estimate
      const a = spec[i - 1], b = v, c = spec[i + 1];
      const d = a - 2 * b + c;
      const off = d < 0 ? (0.5 * (a - c)) / d : 0;
      cand.push({ f: (i + off) * binHz, db: b - 0.25 * (a - c) * off });
    }
    cand.sort((u, v) => v.db - u.db);
    const peaks = [];
    for (const c of cand) {
      if (peaks.some((p) => Math.abs(p.f - c.f) < binHz * 3)) continue;
      peaks.push({ f: c.f, db: c.db, a: Math.min(3, Math.pow(10, (c.db + 52) / 20) * sensitivity) });
      if (peaks.length === 5) break;
    }
    // Fundamental pitch by harmonic product spectrum: the bin whose 1st, 2nd and 3rd
    // harmonics are jointly loudest. Robust to the loudest overtone changing.
    let best = -Infinity, bi = 0;
    const p0 = Math.max(2, Math.floor(55 / binHz)), p1 = Math.min(Math.floor(1800 / binHz), Math.floor((spec.length - 2) / 3));
    for (let i = p0; i < p1; i++) {
      const v = spec[i] + Math.max(spec[2 * i - 1], spec[2 * i], spec[2 * i + 1]) + Math.max(spec[3 * i - 1], spec[3 * i], spec[3 * i + 1]);
      if (v > best) { best = v; bi = i; }
    }
    let pitch = 0;
    if (bi && spec[bi] > floor - 6) {
      const a = spec[bi - 1], b = spec[bi], c = spec[bi + 1], d = a - 2 * b + c;
      pitch = (bi + (d < 0 ? (0.5 * (a - c)) / d : 0)) * binHz;
    }
    return { peaks, level, spec, binHz, pitch, pitchA: peaks.length ? peaks[0].a : 0 };
  }
}

/** Harmonic content of the tone generator's waveform (what actually drives the plate). */
export function toneHarmonics(f, wave) {
  const out = [];
  const lim = 8000;
  if (wave === 'sine') return [{ f, a: 1 }];
  for (let k = 1; k <= 9 && k * f < lim; k++) {
    if (wave === 'square' && k % 2 === 0) continue;
    if (wave === 'triangle' && k % 2 === 0) continue;
    const a = wave === 'triangle' ? 1 / (k * k) : 1 / k;
    if (a < 0.04) continue;
    out.push({ f: k * f, a });
  }
  return out;
}

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export function noteName(f) {
  if (!(f > 0)) return '';
  const n = 12 * Math.log2(f / 440) + 69;
  const r = Math.round(n);
  const cents = Math.round((n - r) * 100);
  return `${NAMES[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1} ${cents >= 0 ? '+' : '−'}${Math.abs(cents)}¢`;
}
