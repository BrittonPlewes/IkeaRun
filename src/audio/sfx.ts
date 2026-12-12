/**
 * All sound is synthesised with WebAudio: no files. Browsers only allow audio
 * after a key press, so nothing plays until unlock() is called from one.
 */

const MUTE_KEY = 'ikearun.muted';

export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private music!: GainNode;
  private noiseBuf!: AudioBuffer;
  private muted: boolean;
  private musicTimer = 0;
  private nextBeat = 0;
  private beat = 0;

  constructor() {
    this.muted = readMuted();
  }

  /** Call from a key handler. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(ctx.destination);
    this.fx = ctx.createGain();
    this.fx.gain.value = 0.55;
    this.fx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.11;
    this.music.connect(this.master);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.startMusic();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      /* private mode: just don't remember */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  // --- Sound effects -------------------------------------------------------

  footstep(alt: boolean): void {
    this.noise(0.05, 0.18, alt ? 700 : 900, 'bandpass', 1.2);
  }

  /** Plastic balls rolling over each other: a hollow patter. */
  balls(amount: number): void {
    for (let i = 0; i < 4; i++) this.noise(0.04, 0.16 * amount, 900 + Math.random() * 900, 'bandpass', 5, undefined, i * 0.035 + Math.random() * 0.02);
  }

  /** A kid wolfing down your food: three quick crunches and a gulp. */
  munch(): void {
    for (let i = 0; i < 3; i++) this.noise(0.06, 0.3, 1300 - i * 200, 'bandpass', 2, 600, i * 0.09);
    this.tone(300, 0.12, 'sine', 0.3, 130, 0.3);
  }

  /** Something on the list: a bright two-note "got it". */
  pickup(): void {
    this.tone(784, 0.09, 'triangle', 0.35);
    this.tone(1175, 0.16, 'triangle', 0.35, undefined, 0.08);
  }

  /** Something that isn't: a sad little bwomp. */
  extra(): void {
    this.tone(392, 0.22, 'square', 0.12, 247);
  }

  returned(): void {
    this.tone(523, 0.08, 'triangle', 0.3);
    this.tone(659, 0.08, 'triangle', 0.3, undefined, 0.07);
    this.tone(784, 0.14, 'triangle', 0.3, undefined, 0.14);
  }

  /** Bumping a shopper. Hard ones get a gasp. */
  bump(strength: number): void {
    const v = Math.min(1, strength / 5);
    this.tone(150, 0.14, 'sine', 0.5 * v + 0.15, 55);
    this.noise(0.08, 0.25 * v, 400, 'lowpass', 0.7);
    if (strength > 2.5) this.noise(0.22, 0.12, 700, 'bandpass', 4, 1900, 0.06);
  }

  /** Cart wheels over floor joins: a light metallic tick, louder at speed. */
  rattle(speed: number): void {
    const v = Math.min(1, speed / 6);
    this.noise(0.035, 0.08 + 0.1 * v, 3200 + Math.random() * 800, 'bandpass', 6);
  }

  /** Grabbing or letting go of a cart: a wire-basket clunk. */
  clunk(): void {
    this.tone(330, 0.06, 'square', 0.12, 260);
    this.noise(0.06, 0.2, 2500, 'bandpass', 3);
  }

  /** Cart into a wall: a crash of wire and a ringing clang. */
  clang(strength: number): void {
    const v = Math.min(1, strength / 6);
    this.noise(0.18, 0.3 + 0.3 * v, 1800, 'bandpass', 2, 600);
    this.tone(523, 0.35, 'triangle', 0.15 * v + 0.05);
    this.tone(784 * 1.06, 0.3, 'triangle', 0.1 * v, undefined, 0.01);
  }

  /** Something breakable meets a cart: glassy shatter and tinkles. */
  smash(): void {
    this.noise(0.25, 0.45, 5000, 'highpass', 0.7, 2500);
    for (let i = 0; i < 5; i++) this.tone(1800 + Math.random() * 2200, 0.08, 'sine', 0.12, undefined, 0.04 + i * 0.05 + Math.random() * 0.03);
  }

  /** Car unlocking: two chirps and a clunk, fainter the further off it is. */
  fob(distance: number): void {
    const v = 0.05 + 0.2 * Math.max(0, 1 - distance / 50);
    this.tone(1860, 0.07, 'square', v * 0.6);
    this.tone(2340, 0.1, 'square', v * 0.6, undefined, 0.13);
    this.noise(0.05, v, 500, 'lowpass', 1, undefined, 0.2);
  }

  /** A car horn: two reedy notes at once, fainter further off. */
  honk(distance: number): void {
    const v = 0.11 * Math.max(0.15, 1 - distance / 14);
    for (const at of [0, 0.2]) {
      this.tone(392, at ? 0.3 : 0.12, 'square', v, undefined, at);
      this.tone(494, at ? 0.3 : 0.12, 'square', v, undefined, at);
    }
  }

  /** Something on the cart starting to slide: a quick rising creak. */
  creak(): void {
    this.tone(240, 0.16, 'sawtooth', 0.07, 420);
  }

  /** Something hitting the tarmac. */
  tumble(): void {
    this.tone(520, 0.25, 'triangle', 0.25, 140);
    this.noise(0.12, 0.4, 500, 'lowpass', 1, undefined, 0.3);
    this.noise(0.08, 0.2, 700, 'lowpass', 1, undefined, 0.45);
  }

  /** The kid, left behind. */
  wail(): void {
    this.tone(700, 0.3, 'sawtooth', 0.09, 980);
    this.tone(980, 0.5, 'sawtooth', 0.09, 560, 0.3);
  }

  /** Pushing into a decoy: wooden knock. */
  thud(): void {
    this.tone(190, 0.1, 'triangle', 0.45, 120);
    this.noise(0.05, 0.2, 1200, 'lowpass', 0.7);
  }

  /** The store's PA chime when you enter a new department. */
  chime(): void {
    this.tone(784, 0.35, 'sine', 0.18);
    this.tone(622, 0.5, 'sine', 0.18, undefined, 0.22);
  }

  /** Kids' parents are cross: an indignant "hey!". */
  swarm(): void {
    this.tone(330, 0.18, 'sawtooth', 0.08, 470);
    this.noise(0.18, 0.08, 1100, 'bandpass', 3);
  }

  /** A strike: an offended "hmph", higher-pitched as patience runs out (0..1). */
  strike(anger: number): void {
    const f = 220 + anger * 180;
    this.tone(f, 0.16, 'sawtooth', 0.07, f * 0.75);
    this.noise(0.12, 0.08, 900 + anger * 600, 'bandpass', 3);
  }

  /** PA announcement: chime, then a low two-tone alarm. */
  complaint(): void {
    this.tone(784, 0.3, 'sine', 0.2);
    this.tone(622, 0.3, 'sine', 0.2, undefined, 0.2);
    this.tone(523, 0.45, 'sine', 0.2, undefined, 0.4);
    for (let i = 0; i < 3; i++) {
      this.tone(330, 0.18, 'square', 0.07, undefined, 0.95 + i * 0.36);
      this.tone(262, 0.18, 'square', 0.07, undefined, 1.13 + i * 0.36);
    }
  }

  /** Staff spotted you: a sharp whistle. */
  whistle(): void {
    this.tone(2400, 0.12, 'sine', 0.18, 2900);
    this.tone(2900, 0.28, 'sine', 0.18, 2500, 0.14);
  }

  /** Staff lost you: a relieved little descending pair. */
  phew(): void {
    this.tone(660, 0.12, 'triangle', 0.18);
    this.tone(494, 0.22, 'triangle', 0.18, undefined, 0.1);
  }

  /** Caught: a sad trombone. */
  caught(): void {
    [392, 370, 349, 311].forEach((f, i) => this.tone(f, i === 3 ? 0.7 : 0.3, 'sawtooth', 0.09, i === 3 ? 290 : undefined, i * 0.3));
  }

  /** 3, 2, 1 (n > 0), go (n = 0). */
  count(n: number): void {
    if (n > 0) this.tone(523, 0.12, 'square', 0.12);
    else this.tone(1046, 0.3, 'square', 0.14);
  }

  /** Checkout scanner. */
  beep(): void {
    this.tone(1760, 0.07, 'square', 0.09);
  }

  chaching(): void {
    this.noise(0.06, 0.2, 3000, 'highpass', 0.7);
    this.tone(1318, 0.4, 'triangle', 0.25, undefined, 0.05);
    this.tone(1975, 0.6, 'triangle', 0.2, undefined, 0.12);
  }

  /** One star landing on the results card; i = 0, 1, 2 climbs the scale. */
  star(i: number): void {
    this.tone([659, 784, 1046][i] ?? 1046, 0.22, 'triangle', 0.3);
  }

  fanfare(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, i === 3 ? 0.5 : 0.12, 'square', 0.1, undefined, i * 0.1));
  }

  // --- Background muzak ----------------------------------------------------

  /** A gentle, looping store tune: I–vi–IV–V in F, soft pads, bass and a pentatonic doodle. */
  private startMusic(): void {
    const ctx = this.ctx!;
    this.nextBeat = ctx.currentTime + 0.1;
    const spb = 60 / 96 / 2; // eighth notes at 96 bpm
    const chords = [
      [53, 57, 60], // F
      [50, 53, 57], // Dm
      [46, 50, 53], // Bb
      [48, 52, 55], // C
    ];
    const scale = [65, 67, 69, 72, 74, 77]; // F pentatonic, upper octave
    let melody = 3;
    const schedule = () => {
      while (this.nextBeat < ctx.currentTime + 0.3) {
        const t = this.nextBeat;
        const bar = Math.floor(this.beat / 8) % chords.length;
        const step = this.beat % 8;
        const chord = chords[bar];
        if (step === 0) {
          for (const n of chord) this.note(midi(n), spb * 8, 'triangle', 0.16, t, this.music);
          this.note(midi(chord[0] - 12), spb * 3, 'sine', 0.5, t, this.music);
        }
        if (step === 4) this.note(midi(chord[0] - 12), spb * 3, 'sine', 0.4, t, this.music);
        // The doodle: mostly on-beat, drifting up and down the scale.
        const play = step % 2 === 0 ? Math.random() < 0.7 : Math.random() < 0.2;
        if (play) {
          melody = Math.max(0, Math.min(scale.length - 1, melody + Math.floor(Math.random() * 3) - 1));
          this.note(midi(scale[melody]), spb * 0.9, 'sine', 0.22, t, this.music);
        }
        this.beat++;
        this.nextBeat += spb;
      }
    };
    schedule();
    this.musicTimer = window.setInterval(schedule, 100);
  }

  dispose(): void {
    clearInterval(this.musicTimer);
    void this.ctx?.close();
    this.ctx = null;
  }

  // --- Building blocks -----------------------------------------------------

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    this.note(freq, dur, type, vol, t, this.fx, slideTo);
  }

  private note(freq: number, dur: number, type: OscillatorType, vol: number, t: number, out: AudioNode, slideTo?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, type: BiquadFilterType, q: number, sweepTo?: number, delay = 0): void {
    if (!this.ctx || vol <= 0) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.fx);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}
