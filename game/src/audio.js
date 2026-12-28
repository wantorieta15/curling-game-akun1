// Procedural clubhouse sound for Granite Ghosts, built entirely from
// WebAudio oscillators and filtered noise: no audio files, nothing to load.
// The context is created lazily on the first user gesture, as browsers
// require, and every method is a safe no-op before that.

export class ClubAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.slideGain = null;
    this.slideFilter = null;
    this.sweepGain = null;
    this.muted = false;
  }

  /** Create/resume the context. Call from any click or key press. */
  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      this.#buildLoops();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }

  // Two looping noise beds: the low rumble of granite on pebbled ice and the
  // brighter swish of brooms. Their gains are driven per-frame by the game.
  #buildLoops() {
    const ctx = this.ctx;
    const seconds = 2;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      data[i] = brown * 3.2 + white * 0.12;
    }

    const slideSource = ctx.createBufferSource();
    slideSource.buffer = buffer;
    slideSource.loop = true;
    this.slideFilter = ctx.createBiquadFilter();
    this.slideFilter.type = 'lowpass';
    this.slideFilter.frequency.value = 420;
    this.slideGain = ctx.createGain();
    this.slideGain.gain.value = 0;
    slideSource.connect(this.slideFilter).connect(this.slideGain).connect(this.master);
    slideSource.start();

    const sweepSource = ctx.createBufferSource();
    sweepSource.buffer = buffer;
    sweepSource.loop = true;
    sweepSource.playbackRate.value = 1.7;
    const sweepFilter = ctx.createBiquadFilter();
    sweepFilter.type = 'bandpass';
    sweepFilter.frequency.value = 2600;
    sweepFilter.Q.value = 0.8;
    this.sweepGain = ctx.createGain();
    this.sweepGain.gain.value = 0;
    sweepSource.connect(sweepFilter).connect(this.sweepGain).connect(this.master);
    sweepSource.start();
  }

  /** Per-frame: slide rumble follows stone speed, swish follows sweeping. */
  update(speed, sweeping) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const slide = Math.min(0.5, speed / 620);
    this.slideGain.gain.setTargetAtTime(slide, t, 0.08);
    this.slideFilter.frequency.setTargetAtTime(300 + speed * 1.6, t, 0.1);
    this.sweepGain.gain.setTargetAtTime(sweeping ? 0.16 : 0, t, 0.05);
  }

  /** Granite on granite: a short bright clack with a pitched ring. */
  clack(force = 120) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const strength = Math.min(1, force / 260);

    const noise = ctx.createBufferSource();
    const len = Math.floor(ctx.sampleRate * 0.06);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    noise.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.5 * strength, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    noise.connect(hp).connect(ng).connect(this.master);
    noise.start(t);

    const ring = ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.value = 1150 + strength * 700;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.22 * strength, t);
    rg.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    ring.connect(rg).connect(this.master);
    ring.start(t);
    ring.stop(t + 0.3);
  }

  /** A soft wooden click for UI and turn changes. */
  click() {
    this.#tone(660, 0.05, 0.12, 'triangle');
  }

  /** The skip's call when sweeping starts: two short shouts of a tone. */
  hurry() {
    this.#tone(520, 0.09, 0.1, 'square');
    setTimeout(() => this.#tone(690, 0.11, 0.1, 'square'), 110);
  }

  /** Little major arpeggio when an end is scored. */
  chime(points = 1) {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const count = Math.min(notes.length, 1 + points);
    for (let i = 0; i < count; i++) {
      setTimeout(() => this.#tone(notes[i], 0.32, 0.14, 'sine'), i * 130);
    }
  }

  /** Crowd swell: filtered noise rising and falling, plus a few whistles. */
  cheer(big = false) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const seconds = big ? 2.4 : 1.4;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      d[i] = (Math.random() * 2 - 1) * env * 0.5;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.value = big ? 0.5 : 0.3;
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    if (big) {
      for (let i = 0; i < 3; i++) {
        setTimeout(() => this.#tone(1560 + i * 220, 0.18, 0.05, 'sine'), 250 + i * 320);
      }
    }
  }

  #tone(freq, seconds, volume, type) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  }
}
