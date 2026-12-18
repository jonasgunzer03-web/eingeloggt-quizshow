/** Spielt Musik und Signale beim Host. Eigene Dateien lassen sich in config.js eintragen. */
import { CUSTOM_MUSIC } from '../config.js';
import { STINGS, Synth, TRACKS, schedule } from './engine.js';

const LOOKAHEAD = 1.4; // Sekunden im Voraus planen, damit die Musik auch bei verdecktem Tab nicht stockt

export class ShowMusic {
  constructor() {
    const stored = Number(localStorage.getItem('eingeloggt-volume') ?? 0.7);
    this.volume = Number.isFinite(stored) ? stored : 0.7;
    this.muted = localStorage.getItem('eingeloggt-muted') === '1';
    this.current = null;
  }

  /** Muss aus einem Klick heraus aufgerufen werden, sonst erlaubt der Browser keinen Ton. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = new GainNode(this.ctx, { gain: this.muted ? 0 : this.volume });
      this.out.connect(this.ctx.destination);
      this.synth = new Synth(this.ctx, this.out);
      this.stingBus = this.synth.bus();
      setInterval(() => this.#plan(), 100);
    }
    this.ctx.resume();
  }

  /** name: 'lobby' | 'question' | 'tension' | 'final' | null für Stille */
  play(name, { delay = 0, ...options } = {}) {
    if (!this.ctx) return;
    if (this.current?.name === name && name !== null) {
      if (this.current.options.level === options.level) return;
    }
    this.#fadeOut();
    if (!name) return;
    const start = this.ctx.currentTime + 0.12 + delay;
    if (CUSTOM_MUSIC[name]) {
      const audio = new Audio(CUSTOM_MUSIC[name]);
      audio.loop = true;
      const gain = new GainNode(this.ctx, { gain: 1 });
      new MediaElementAudioSourceNode(this.ctx, { mediaElement: audio }).connect(gain).connect(this.out);
      const timer = setTimeout(() => audio.play().catch((e) => console.error(CUSTOM_MUSIC[name], e)), delay * 1000);
      this.current = { name, options, gain, audio, timer };
      return;
    }
    this.current = { name, options, gain: this.synth.bus(TRACKS[name].volume), start, next: 0 };
    this.#plan();
  }

  sting(name) {
    if (this.ctx) STINGS[name](this.synth, this.stingBus, this.ctx.currentTime + 0.02);
  }

  setVolume(value) {
    this.volume = value;
    if (value > 0) this.muted = false;
    this.#applyVolume();
  }

  setMuted(muted) { this.muted = muted; this.#applyVolume(); }

  #applyVolume() {
    localStorage.setItem('eingeloggt-volume', this.volume);
    localStorage.setItem('eingeloggt-muted', this.muted ? '1' : '0');
    this.out?.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  #plan() {
    const c = this.current;
    if (!c || c.audio || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const d = 60 / TRACKS[c.name].bpm / 4;
    c.next = Math.max(c.next, Math.ceil((now - c.start) / d)); // nach einer Pause nichts nachholen
    c.next = schedule(this.synth, c.name, c.gain, c.start, c.next, now + LOOKAHEAD, c.options);
  }

  #fadeOut() {
    const c = this.current;
    this.current = null;
    if (!c) return;
    clearTimeout(c.timer);
    c.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    setTimeout(() => { c.audio?.pause(); c.gain.disconnect(); }, 1200);
  }
}
