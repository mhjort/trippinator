// The music, made on the spot: every look has its own chords, tempo and instruments. The same film always sounds the same.
import { seeded } from "../engine/geometry.ts";
import type { FilmLook } from "./film.ts";
import type { Cue } from "./shoot.ts";

const RATE = 44100;
interface Score {
  bpm: number;
  beats: number;
  /** One chord per bar, as notes of the piano (60 is the middle C). */
  chords: number[][];
  play: (at: number, chord: number[], bar: number, band: Band, beat: number, random: () => number) => void;
}
interface Band {
  tone: (at: number, note: number, long: number, loud: number, type?: OscillatorType, o?: { attack?: number; cutoff?: number; bend?: number }) => void;
  noise: (at: number, long: number, loud: number, pitch: number, narrow?: number) => void;
}
const pick = <T,>(all: T[], random: () => number) => all[Math.floor(random() * all.length)];

const SCORES: Record<FilmLook, Score> = {
  nature: {
    bpm: 66, beats: 4, chords: [[48, 55, 64, 71], [45, 52, 60, 67], [41, 48, 57, 64], [43, 50, 59, 69]],
    play(t, c, _, b, beat, random) {
      for (const n of c) b.tone(t, n, beat * 4.6, 0.05, "sine", { attack: 1.2 });
      for (let i = 0; i < 4; i++) if (random() < 0.55) b.tone(t + i * beat + (random() < 0.3 ? beat / 2 : 0), pick([72, 74, 76, 79, 81, 84], random), 1.8, 0.07, "sine", { attack: 0.005 });
    },
  },
  crime: {
    bpm: 64, beats: 4, chords: [[38, 45, 53], [38, 45, 53], [34, 41, 50], [37, 45, 52]],
    play(t, c, bar, b, beat, random) {
      b.tone(t, c[0], beat * 4.3, 0.13, "sawtooth", { attack: 0.8, cutoff: 190 });
      b.tone(t, c[1], beat * 4.3, 0.06, "sawtooth", { attack: 1.4, cutoff: 260 });
      for (let i = 0; i < 4; i++) b.noise(t + i * beat, 0.03, i % 2 ? 0.05 : 0.08, i % 2 ? 2600 : 3400, 9);
      if (bar % 2) b.tone(t + beat * (1 + Math.floor(random() * 2)), c[2] + 24 + (random() < 0.4 ? 1 : 0), 2.8, 0.06, "triangle", { attack: 0.005 });
    },
  },
  silent: {
    bpm: 184, beats: 4, chords: [[48, 64, 67, 72], [45, 61, 64, 69], [50, 62, 66, 69], [43, 62, 65, 71]],
    play(t, c, bar, b, beat, random) {
      for (const [i, n] of [c[0], 0, c[0] - 5, 0].entries()) {
        if (n) b.tone(t + i * beat, n, 0.3, 0.13, "triangle", { attack: 0.004 });
        else for (const m of c.slice(1)) b.tone(t + i * beat, m, 0.16, 0.035, "triangle", { attack: 0.004 });
      }
      for (let i = 0; i < 8; i++) if (random() < (bar % 4 === 3 ? 0.45 : 0.75)) b.tone(t + (i * beat) / 2 + (i % 2 ? beat * 0.08 : 0), pick(c.slice(1), random) + 12 + (random() < 0.2 ? 2 : 0), 0.22, 0.065, "triangle", { attack: 0.003 });
    },
  },
  sport: {
    bpm: 126, beats: 4, chords: [[40, 52, 59, 64], [36, 52, 55, 60], [43, 50, 55, 59], [38, 50, 57, 62]],
    play(t, c, bar, b, beat) {
      for (let i = 0; i < 4; i++) {
        b.tone(t + i * beat, 38, 0.2, 0.3, "sine", { attack: 0.002, bend: -20 });
        b.noise(t + (i + 0.5) * beat, 0.05, 0.05, 8000, 1);
        if (i % 2) b.noise(t + i * beat, 0.14, 0.13, 1800, 0.7);
        for (const h of [0, 0.5]) b.tone(t + (i + h) * beat, c[0], beat * 0.4, 0.1, "sawtooth", { attack: 0.004, cutoff: 500 });
      }
      for (const at of bar % 2 ? [0, 1.5, 3] : [0, 1.5]) for (const n of c.slice(1)) b.tone(t + at * beat, n + 12, beat * 0.55, 0.035, "sawtooth", { attack: 0.02, cutoff: 2400 });
    },
  },
  science: {
    bpm: 104, beats: 4, chords: [[48, 55, 60, 64], [51, 58, 63, 67], [53, 60, 65, 69], [46, 58, 62, 65]],
    play(t, c, bar, b, beat) {
      b.tone(t, c[0], beat * 4, 0.09, "triangle", { attack: 0.05 });
      for (const n of c.slice(1)) b.tone(t, n, beat * 4.2, 0.018, "sawtooth", { attack: 0.5, cutoff: 900 });
      const up = [0, 1, 2, 3, 2, 1, 3, 2];
      for (let i = 0; i < 16; i++) b.tone(t + (i * beat) / 4, c[up[(i + (bar % 2) * 3) % 8]] + 12, 0.16, 0.035, "square", { attack: 0.004, cutoff: 1300 + 500 * Math.sin(bar + i / 5) });
    },
  },
  elegy: {
    bpm: 84, beats: 3, chords: [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [40, 56, 59, 64]],
    play(t, c, _, b, beat, random) {
      b.tone(t, c[0], 2.2, 0.13, "triangle", { attack: 0.006 });
      for (const i of [1, 2]) for (const n of c.slice(1)) b.tone(t + i * beat, n, 1, 0.035, "triangle", { attack: 0.008 });
      b.tone(t + (random() < 0.3 ? beat : 0), pick(c.slice(1), random) + 12, 2.6, 0.09, "sine", { attack: 0.006 });
      if (random() < 0.5) b.tone(t + beat * 2, pick(c.slice(1), random) + 14 - (random() < 0.6 ? 2 : 0), 1.4, 0.06, "sine", { attack: 0.006 });
    },
  },
  myth: {
    bpm: 58, beats: 4, chords: [[38, 50, 57, 65], [34, 46, 53, 62], [36, 48, 55, 64], [38, 50, 57, 62]],
    play(t, c, bar, b, beat) {
      for (const n of c) for (const d of [-0.06, 0.07]) b.tone(t, n + d, beat * 4.6, 0.03, "sawtooth", { attack: 1, cutoff: 620 });
      b.tone(t, 33, 1.2, 0.34, "sine", { attack: 0.003, bend: -9 });
      b.noise(t, 0.2, 0.1, 140, 0.8);
      if (bar % 2) for (const h of [3, 3.5]) b.tone(t + h * beat, 33, 0.7, 0.2, "sine", { attack: 0.003, bend: -7 });
    },
  },
};

export async function compose(look: FilmLook, seconds: number, cues: Cue[], seed: number): Promise<AudioBuffer> {
  const audio = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE), random = seeded(seed), { bpm, beats, chords, play } = SCORES[look];
  const master = audio.createDynamicsCompressor(), music = audio.createGain(), effects = audio.createGain();
  music.connect(master);
  effects.connect(master);
  master.connect(audio.destination);
  effects.gain.value = 0.9;
  music.gain.setValueAtTime(0, 0);
  music.gain.linearRampToValueAtTime(1.9, 0.6);
  music.gain.setValueAtTime(1.9, Math.max(0.7, seconds - 3));
  music.gain.linearRampToValueAtTime(0, seconds - 0.1);
  const hiss = audio.createBuffer(1, RATE * 2, RATE), data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;

  const band = (to: AudioNode): Band => ({
    tone(at, note, long, loud, type = "sine", { attack = 0.01, cutoff, bend } = {}) {
      if (at >= seconds) return;
      const voice = audio.createOscillator(), gain = audio.createGain(), hz = 440 * 2 ** ((note - 69) / 12), top = at + Math.min(attack, long / 2);
      voice.type = type;
      voice.frequency.setValueAtTime(hz, at);
      if (bend) voice.frequency.exponentialRampToValueAtTime(hz * 2 ** (bend / 12), at + long);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(loud, top);
      gain.gain.exponentialRampToValueAtTime(0.0004, at + long);
      if (cutoff) {
        const filter = audio.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = cutoff;
        voice.connect(filter).connect(gain);
      } else voice.connect(gain);
      gain.connect(to);
      voice.start(at);
      voice.stop(at + long + 0.02);
    },
    noise(at, long, loud, pitch, narrow = 1) {
      if (at >= seconds) return;
      const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
      source.buffer = hiss;
      source.loop = true;
      filter.type = "bandpass";
      filter.frequency.value = pitch;
      filter.Q.value = narrow;
      gain.gain.setValueAtTime(loud, at);
      gain.gain.exponentialRampToValueAtTime(0.0004, at + long);
      source.connect(filter).connect(gain).connect(to);
      source.start(at, random());
      source.stop(at + long + 0.02);
    },
  });
  const beat = 60 / bpm, tune = band(music), effect = band(effects);
  for (let bar = 0; bar * beats * beat < seconds; bar++) play(bar * beats * beat, chords[bar % chords.length], bar, tune, beat, random);
  for (const { at, what, long } of cues) {
    if (what === "stamp") (effect.noise(at, 0.22, 0.9, 260, 0.6), effect.tone(at, 36, 0.25, 0.5, "sine", { attack: 0.002, bend: -12 }));
    if (what === "draw") for (let t = 0; t < long; t += 0.11 + random() * 0.16) effect.noise(at + t, 0.08 + random() * 0.12, 0.05 + random() * 0.05, 2600 + random() * 2400, 1.4);
    if (what === "rewind") for (let t = 0; t < long; t += 0.045) effect.tone(at + t, 88 - (t / long) * 26 + random() * 5, 0.05, 0.05, "square", { attack: 0.002, cutoff: 3000 });
  }
  return audio.startRendering();
}
