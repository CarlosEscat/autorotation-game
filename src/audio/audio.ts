/**
 * Procedural WebAudio sound: rotor "whop" (noise modulated at blade-passage
 * frequency), warning horns and an impact thud. No audio files.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private rotorGain!: GainNode;
  /** How far the blades swing the rotor's volume around `rotorGain`: both must be 0 for silence. */
  private rotorChop!: GainNode;
  private rotorLfo!: OscillatorNode;
  private rotorFilter!: BiquadFilterNode;
  private horn!: OscillatorNode;
  private hornGain!: GainNode;
  /** The UFO's hum: two notes a little apart, so they beat against each other. */
  private hum!: OscillatorNode[];
  private humGain!: GainNode;
  /** A UFO heard beside the helicopter: how high and how loud it hums, 0 to 1. */
  visitor: { pitch: number; volume: number } | null = null;
  muted = false;

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    // Rotor: looping noise → low-pass → gain whose level is driven by an LFO.
    const noise = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noise.buffer = buf;
    noise.loop = true;
    this.rotorFilter = ctx.createBiquadFilter();
    this.rotorFilter.type = 'lowpass';
    this.rotorFilter.frequency.value = 420;
    this.rotorGain = ctx.createGain();
    this.rotorGain.gain.value = 0;
    this.rotorChop = ctx.createGain();
    this.rotorChop.gain.value = 0;
    this.rotorLfo = ctx.createOscillator();
    this.rotorLfo.type = 'sawtooth';
    this.rotorLfo.frequency.value = 12.7;
    this.rotorLfo.connect(this.rotorChop).connect(this.rotorGain.gain);
    noise.connect(this.rotorFilter).connect(this.rotorGain).connect(this.master);
    noise.start();
    this.rotorLfo.start();

    this.horn = ctx.createOscillator();
    this.horn.type = 'square';
    this.horn.frequency.value = 520;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.horn.connect(this.hornGain).connect(this.master);
    this.horn.start();

    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humGain.connect(this.master);
    this.hum = ['sine' as const, 'triangle' as const].map((type) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.connect(this.humGain);
      o.start();
      return o;
    });
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  /** Also turns the engine sounds down, so that none comes back with a sound played outside a flight. */
  suspend() {
    if (!this.ctx) return;
    this.setRotor(0);
    this.humGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    this.hornGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
    void this.ctx.suspend();
  }

  /** How loud the rotor is, 0 to 1. */
  private setRotor(level: number) {
    const t = this.ctx!.currentTime;
    this.rotorGain.gain.setTargetAtTime(0.28 * level, t, 0.1);
    this.rotorChop.gain.setTargetAtTime(0.22 * level, t, 0.1);
  }

  /**
   * `pitch` lowers the rotor sound for a bigger, slower-turning rotor (1 = the light helicopter). `hum` is for an
   * aircraft without one: its speed, 0 to 1, raises a hum that takes the rotor's place.
   */
  update(rpmPct: number, lowRpmWarning: boolean, time: number, pitch = 1, hum: number | null = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const r = Math.max(0, rpmPct) / 100;
    // Two blades: blade-passage frequency = 2 × rotor revolutions per second.
    this.rotorLfo.frequency.setTargetAtTime(Math.max(0.5, 12.7 * r * pitch), t, 0.05);
    this.setRotor(hum === null ? Math.min(1, r * 1.1) : 0);
    this.humGain.gain.setTargetAtTime(hum === null ? 0.2 * (this.visitor?.volume ?? 0) : 0.2 * Math.min(1, r), t, 0.1);
    this.hum.forEach((o, i) => o.frequency.setTargetAtTime((110 + 150 * (hum ?? this.visitor?.pitch ?? 0)) * (1 + 0.035 * i), t, 0.12));
    this.rotorFilter.frequency.setTargetAtTime((250 + 300 * r) * (0.5 + 0.5 * pitch), t, 0.1);
    // Low-RPM horn: steady pulsing tone.
    const on = lowRpmWarning && Math.floor(time * 4) % 2 === 0;
    this.hornGain.gain.setTargetAtTime(on ? 0.07 : 0, t, 0.01);
  }

  /** Short alternating chime for the engine failure. */
  failureChime() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    for (let i = 0; i < 4; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = i % 2 ? 680 : 900;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.22);
      g.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + i * 0.22 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.22 + 0.2);
      o.connect(g).connect(this.master);
      o.start(ctx.currentTime + i * 0.22);
      o.stop(ctx.currentTime + i * 0.22 + 0.22);
    }
  }

  /** A run of soft notes (Hz), one every `gap` seconds. */
  private notes(freqs: number[], gap: number, volume = 0.12, type: OscillatorType = 'triangle') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    freqs.forEach((f, i) => {
      const at = ctx.currentTime + i * gap;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(volume, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
      o.connect(g).connect(this.master);
      o.start(at);
      o.stop(at + 0.3);
    });
  }

  pickup() {
    this.notes([660, 880], 0.09);
  }

  /** The more people delivered together, the longer the flourish. */
  dropoff(people: number) {
    this.notes([523, 659, 784, 1047, 1319].slice(0, people + 2), 0.09, 0.15);
  }

  /** One beep of the wreck's signal; `strength` is 0 to 1. */
  beep(strength: number) {
    this.notes([520 + 560 * strength], 0, 0.04 + 0.05 * strength, 'sine');
  }

  tick() {
    this.notes([1000], 0, 0.07, 'square');
  }

  timeUp() {
    this.notes([523, 392, 330], 0.16, 0.14);
  }

  fanfare() {
    this.notes([523, 659, 784, 1047, 784, 1047, 1319], 0.12, 0.17);
  }

  /** An explosion: a sharp crack, a deep boom and a long rumble, then debris coming down. In water it is duller. */
  explosion(size: number, water = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.5 + 0.7 * size;
    // Keeps the crack, boom and rumble from clipping when they add up.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    out.connect(limiter).connect(this.master);

    const len = 1.2 + 2.6 * size;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Clatter: short ticks in the noise after the blast, fewer and fainter as the pieces settle.
    const ticks = water ? 0 : Math.round(16 * size);
    for (let n = 0; n < ticks; n++) {
      const at = Math.floor((0.7 + Math.random() * (len - 1)) * ctx.sampleRate), loud = 5 * Math.random() * (1 - at / d.length);
      for (let i = 0; i < 500 && at + i < d.length; i++) d[at + i] += loud * Math.sin(i * (0.16 + n * 0.012)) * Math.exp(-i / 110);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(water ? 1400 : 6000, t);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.35);
    filter.frequency.exponentialRampToValueAtTime(110, t + len);
    const body = ctx.createGain();
    body.gain.setValueAtTime(1.2, t);
    body.gain.exponentialRampToValueAtTime(0.5, t + 0.25);
    body.gain.exponentialRampToValueAtTime(0.001, t + len);
    noise.connect(filter).connect(body).connect(out);
    noise.start(t);

    const boom = ctx.createOscillator(), boomGain = ctx.createGain();
    boom.frequency.setValueAtTime(120, t);
    boom.frequency.exponentialRampToValueAtTime(30, t + 0.6);
    boomGain.gain.setValueAtTime(1.3, t);
    boomGain.gain.exponentialRampToValueAtTime(0.001, t + 0.6 + 0.8 * size);
    boom.connect(boomGain).connect(out);
    boom.start(t);
    boom.stop(t + 0.7 + 0.8 * size);
  }

  impact(severity: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const len = 0.25 + severity * 0.6;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.5);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 200 + severity * 1200;
    const g = ctx.createGain();
    g.gain.value = 0.3 + severity * 0.7;
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }
}
