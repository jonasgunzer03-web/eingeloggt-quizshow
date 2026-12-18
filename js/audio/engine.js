/**
 * Die Musik des Spiels, komplett im Browser erzeugt. Alle Stücke sind Eigenkompositionen.
 * Synth: Instrumente. TRACKS: Schleifen. STINGS: kurze Signale.
 */
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

export class Synth {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.master = new GainNode(ctx, { gain: 0.8 });
    const glue = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4, attack: 0.005, release: 0.2 });
    this.master.connect(glue).connect(out);
    this.noise = this.#noiseBuffer(2);
    const hall = new ConvolverNode(ctx, { buffer: this.#hallBuffer(2.8) });
    this.hall = new GainNode(ctx, { gain: 0.5 });
    this.hall.connect(hall).connect(this.master);
  }

  bus(volume = 1) {
    const dry = new GainNode(this.ctx, { gain: volume });
    dry.connect(this.master);
    dry.connect(this.hall);
    return dry;
  }

  #noiseBuffer(seconds) {
    const buffer = new AudioBuffer({ length: this.ctx.sampleRate * seconds, sampleRate: this.ctx.sampleRate });
    const d = buffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buffer;
  }

  #hallBuffer(seconds) {
    const rate = this.ctx.sampleRate;
    const buffer = new AudioBuffer({ length: rate * seconds, sampleRate: rate, numberOfChannels: 2 });
    for (let c = 0; c < 2; c++) {
      const d = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        low += 0.35 * (Math.random() * 2 - 1 - low);
        d[i] = low * (1 - i / d.length) ** 3;
      }
    }
    return buffer;
  }

  #env(out, t, { vol, attack, hold = 0, release }) {
    const g = new GainNode(this.ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    g.connect(out);
    return { node: g, end: t + attack + hold + release + 0.05 };
  }

  #osc(to, type, freq, t, end, detune = 0) {
    const o = new OscillatorNode(this.ctx, { type, frequency: freq, detune });
    o.connect(to); o.start(t); o.stop(end);
    return o;
  }

  /** Streicherfläche */
  pad(out, t, notes, dur, { vol = 0.05, cut = 900, rise = 1 } = {}) {
    const { node, end } = this.#env(out, t, { vol, attack: Math.min(0.8, dur * 0.3), hold: dur * 0.6, release: dur * 0.5 });
    const f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: cut, Q: 0.8 });
    f.frequency.setValueAtTime(cut, t);
    f.frequency.linearRampToValueAtTime(cut * rise, t + dur);
    f.connect(node);
    for (const n of notes) for (const d of [-9, 0, 8]) this.#osc(f, 'sawtooth', midi(n), t, end, d);
  }

  bass(out, t, note, dur, { vol = 0.28, cut = 420 } = {}) {
    const { node, end } = this.#env(out, t, { vol, attack: 0.008, hold: dur * 0.3, release: dur * 0.7 });
    const f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: cut, Q: 3 });
    f.frequency.setValueAtTime(cut * 2.2, t);
    f.frequency.exponentialRampToValueAtTime(cut * 0.6, t + dur);
    f.connect(node);
    this.#osc(f, 'sawtooth', midi(note), t, end);
    this.#osc(node, 'sine', midi(note), t, end);
  }

  pluck(out, t, note, { vol = 0.1, len = 0.5, bright = 2600 } = {}) {
    const { node, end } = this.#env(out, t, { vol, attack: 0.004, release: len });
    const f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: bright, Q: 2 });
    f.frequency.setValueAtTime(bright, t);
    f.frequency.exponentialRampToValueAtTime(300, t + len);
    f.connect(node);
    this.#osc(f, 'square', midi(note), t, end, -4);
    this.#osc(f, 'triangle', midi(note), t, end, 4);
  }

  bell(out, t, note, { vol = 0.09, len = 1.8 } = {}) {
    for (const [ratio, v] of [[1, 1], [2.76, 0.35], [5.4, 0.12]]) {
      const { node, end } = this.#env(out, t, { vol: vol * v, attack: 0.003, release: len / Math.sqrt(ratio) });
      this.#osc(node, 'sine', midi(note) * ratio, t, end);
    }
  }

  brass(out, t, notes, dur, { vol = 0.09 } = {}) {
    const { node, end } = this.#env(out, t, { vol, attack: 0.04, hold: dur * 0.65, release: dur * 0.35 });
    const f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 500, Q: 1 });
    f.frequency.setValueAtTime(500, t);
    f.frequency.linearRampToValueAtTime(3200, t + 0.12);
    f.frequency.linearRampToValueAtTime(1500, t + dur);
    f.connect(node);
    for (const n of notes) for (const d of [-6, 6]) this.#osc(f, 'sawtooth', midi(n), t, end, d);
  }

  drum(out, t, { vol = 0.6, from = 130, to = 48, len = 0.45 } = {}) {
    const { node, end } = this.#env(out, t, { vol, attack: 0.002, release: len });
    const o = this.#osc(node, 'sine', from, t, end);
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len * 0.35);
  }

  hiss(out, t, { vol = 0.05, len = 0.06, freq = 7000, type = 'highpass', sweep = 1 } = {}) {
    const { node, end } = this.#env(out, t, { vol, attack: sweep === 1 ? 0.001 : len * 0.7, release: sweep === 1 ? len : len * 0.3 });
    const f = new BiquadFilterNode(this.ctx, { type, frequency: freq, Q: type === 'bandpass' ? 1.5 : 0.7 });
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(freq * sweep, t + len);
    f.connect(node);
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.noise, loop: true });
    src.connect(f); src.start(t, Math.random()); src.stop(end);
  }
}

// ---------- Schleifen ----------
// step() wird für jede Sechzehntel aufgerufen: s = 0 bis 15 im Takt, bar = Takt, d = Dauer einer Sechzehntel.

export const TRACKS = {
  /** Lobby und Zwischenstand: lockerer, leicht geheimnisvoller Groove in d-Moll */
  lobby: {
    bpm: 98, bars: 8, volume: 0.8,
    chords: [[50, 57, 62, 65], [46, 58, 62, 65], [43, 58, 62, 67], [45, 57, 61, 64]],
    melody: { 4: [[0, 77], [6, 76], [8, 74]], 5: [[0, 74], [10, 77]], 6: [[0, 79], [6, 77], [8, 74]], 7: [[0, 76], [8, 73]] },
    step(y, out, t, s, bar, d) {
      const chord = this.chords[Math.floor(bar / 2) % 4];
      if (s === 0 && bar % 2 === 0) y.pad(out, t, chord.slice(1), d * 32, { vol: 0.02, cut: 800, rise: 1.5 });
      if ([0, 3, 6, 10, 12].includes(s)) y.bass(out, t, chord[0] - (s === 10 ? 5 : 12), d * 2.2, { vol: 0.24 });
      if (s % 2 === 0) y.pluck(out, t, chord[1 + [0, 1, 2, 1, 2, 0, 2, 1][s / 2]] + 12, { vol: s % 4 ? 0.035 : 0.055, len: 0.35 });
      if (s === 0 || s === 8) y.drum(out, t, { vol: 0.4 });
      if (s === 4 || s === 12) y.hiss(out, t, { vol: 0.07, len: 0.13, freq: 1900, type: 'bandpass' });
      if (s % 2 === 0) y.hiss(out, t, { vol: s % 4 === 2 ? 0.035 : 0.015, len: 0.04 });
      for (const [at, note] of this.melody[bar] ?? []) if (at === s) y.bell(out, t, note, { vol: 0.07 });
    },
  },

  /** Frage: pochendes Bett in Moll. Wird mit jeder Frage höher und dichter (level 0 bis 1). */
  question: {
    bpm: 92, bars: 8, volume: 0.85,
    chords: [[0, 12, 15, 19], [0, 12, 15, 20], [0, 12, 17, 20], [-1, 11, 14, 19]],
    step(y, out, t, s, bar, d, { level = 0 }) {
      const root = 36 + Math.round(level * 9);
      const chord = this.chords[Math.floor(bar / 2) % 4].map((n) => n + root);
      if (s === 0 && bar % 2 === 0) y.pad(out, t, chord.slice(1), d * 32, { vol: 0.026, cut: 600 + level * 700, rise: 1.7 });
      if (s % 2 === 0) y.bass(out, t, chord[0] + (s === 14 ? 1 : 0), d * 1.6, { vol: s % 8 === 0 ? 0.26 : 0.15, cut: 260 + level * 320 });
      if (s === 0) y.drum(out, t, { vol: 0.55, from: 95, to: 44, len: 0.7 });
      if (s === 10 && level > 0.35) y.drum(out, t, { vol: 0.35, from: 95, to: 44, len: 0.5 });
      if (s % 4 === 0) y.hiss(out, t, { vol: s === 0 ? 0.06 : 0.04, len: 0.025, freq: 4200, type: 'bandpass' });
      if (bar % 2 === 1 && s % 4 === 2) y.pluck(out, t, chord[1 + ((s - 2) / 4) % 3] + 12, { vol: 0.03 + level * 0.02, len: 0.6, bright: 1800 });
      if (bar % 4 === 3 && s === 8) y.bell(out, t, chord[3] + 12, { vol: 0.045 });
    },
  },

  /** Nach dem Einloggen: Herzschlag, tiefer Ton, steigendes Flirren */
  tension: {
    bpm: 66, bars: 4, volume: 0.95,
    step(y, out, t, s, bar, d) {
      if (s === 0 || s === 3) y.drum(out, t, { vol: s ? 0.4 : 0.6, from: 70, to: 40, len: 0.35 });
      if (s === 0) y.pad(out, t, [26, 38], d * 16, { vol: 0.07, cut: 320, rise: 1.4 });
      if (s === 0) y.pad(out, t, [[62, 63], [62, 65], [63, 66], [64, 67]][bar], d * 16, { vol: 0.016, cut: 900, rise: 2.4 });
      if (s % 2 === 0) y.pluck(out, t, [74, 75][(s / 2) % 2] + bar, { vol: 0.016, len: 0.16, bright: 3000 });
      if (s === 8) y.hiss(out, t, { vol: 0.03, len: d * 8, freq: 500, type: 'bandpass', sweep: 5 });
    },
  },

  /** Siegerehrung: hell und feierlich in D-Dur */
  final: {
    bpm: 112, bars: 8, volume: 0.8,
    chords: [[38, 62, 66, 69], [35, 62, 66, 71], [43, 62, 67, 71], [45, 61, 64, 69]],
    melody: [[0, 74], [6, 76], [8, 78], null, [0, 79], [6, 78], [8, 76], null],
    step(y, out, t, s, bar, d) {
      const chord = this.chords[bar % 4];
      if (s === 0) y.pad(out, t, chord.slice(1), d * 16, { vol: 0.026, cut: 1500 });
      if ([0, 6, 8, 14].includes(s)) y.bass(out, t, chord[0], d * 2.4, { vol: 0.24, cut: 600 });
      if ([0, 6].includes(s) && bar % 2 === 0) y.brass(out, t, chord.slice(1), d * (s ? 6 : 3), { vol: 0.035 });
      if (s % 4 === 0) y.drum(out, t, { vol: 0.42 });
      if (s === 4 || s === 12) y.hiss(out, t, { vol: 0.09, len: 0.16, freq: 1800, type: 'bandpass' });
      if (s % 2 === 0) y.hiss(out, t, { vol: 0.03, len: 0.05 });
      if (s % 2 === 0) y.bell(out, t, chord[1 + (s / 2) % 3] + 12, { vol: 0.028, len: 0.7 });
    },
  },
};

// ---------- Signale ----------

export const STINGS = {
  join(y, out, t) { y.bell(out, t, 74, { vol: 0.12, len: 0.7 }); y.bell(out, t + 0.09, 81, { vol: 0.12, len: 1 }); },
  lock(y, out, t) { y.pluck(out, t, 57, { vol: 0.2, len: 0.18 }); y.pluck(out, t + 0.07, 64, { vol: 0.2, len: 0.35 }); },
  tick(y, out, t) { y.hiss(out, t, { vol: 0.7, len: 0.05, freq: 2600, type: 'bandpass' }); y.pluck(out, t, 86, { vol: 0.2, len: 0.12 }); },
  intro(y, out, t) {
    y.hiss(out, t, { vol: 0.14, len: 0.8, freq: 300, type: 'bandpass', sweep: 14 });
    y.drum(out, t + 0.8, { vol: 0.9, from: 90, to: 38, len: 1.2 });
    y.brass(out, t + 0.8, [48, 55, 60, 63], 1.5, { vol: 0.05 });
    y.bell(out, t + 0.8, 84, { vol: 0.08, len: 2 });
  },
  good(y, out, t) {
    y.drum(out, t, { vol: 0.8, from: 100, to: 45, len: 0.8 });
    [[0, [50, 57, 62, 66]], [0.22, [52, 59, 64, 67]], [0.44, [54, 62, 66, 69, 74]]].forEach(([at, notes], i) => y.brass(out, t + at, notes, i === 2 ? 2 : 0.22, { vol: 0.055 }));
    [74, 78, 81, 86].forEach((n, i) => y.bell(out, t + 0.46 + i * 0.07, n, { vol: 0.07 }));
  },
  bad(y, out, t) {
    y.drum(out, t, { vol: 0.9, from: 80, to: 36, len: 1.2 });
    [[0, [50, 53, 57]], [0.35, [49, 52, 56]], [0.7, [45, 48, 51]]].forEach(([at, notes], i) => y.brass(out, t + at, notes, i === 2 ? 1.8 : 0.35, { vol: 0.06 }));
  },
  fanfare(y, out, t) {
    const b = 0.18;
    for (const [at, notes, len] of [[0, [57, 62, 66], 1], [1, [57, 62, 66], 1], [2, [57, 62, 66], 1], [3, [62, 66, 69], 4], [7, [59, 62, 67], 2], [9, [62, 67, 71], 2], [11, [62, 66, 69, 74], 8]]) {
      y.brass(out, t + at * b, notes, len * b, { vol: 0.06 });
    }
    for (const at of [0, 3, 7, 11]) y.drum(out, t + at * b, { vol: 0.8, from: 100, to: 45, len: 0.8 });
    y.hiss(out, t + 11 * b, { vol: 0.1, len: 1.6, freq: 5000 });
    [74, 78, 81, 86, 90].forEach((n, i) => y.bell(out, t + (11 + i * 0.4) * b, n, { vol: 0.07, len: 2.4 }));
  },
};

/** Plant die Noten eines Stücks ab Schritt `from` bis zum Zeitpunkt `until`. Gibt den nächsten Schritt zurück. */
export function schedule(y, name, out, startTime, from, until, options = {}) {
  const track = TRACKS[name];
  const d = 60 / track.bpm / 4;
  let n = from;
  while (startTime + n * d < until) {
    track.step(y, out, startTime + n * d, n % 16, Math.floor(n / 16) % track.bars, d, options);
    n += 1;
  }
  return n;
}
