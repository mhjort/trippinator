import { seeded } from "../engine/geometry.ts";

let audio: AudioContext | null = null;

/** Thunder. Silent until the person has touched the page, because browsers require that. */
export function rumble(seed: number) {
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const rate = audio.sampleRate, buffer = audio.createBuffer(1, Math.floor(rate * 2.8), rate);
    const data = buffer.getChannelData(0), random = seeded(seed);
    let v = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      v = (v + 0.03 * (random() * 2 - 1)) / 1.01;
      data[i] = v * 3 * Math.min(1, t * 25) * Math.exp(-t * 1.7) * (0.65 + 0.35 * Math.sin(t * 17 + Math.sin(t * 7) * 2));
    }
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.value = 420;
    gain.gain.value = 0.45;
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start();
  } catch {
    // No sound is fine.
  }
}

/** A page is turned: a short breath of paper. Diving into another page sounds deeper and longer. */
export function rustle(deep = false) {
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const rate = audio.sampleRate, buffer = audio.createBuffer(1, Math.floor(rate * (deep ? 1.2 : 0.8)), rate), data = buffer.getChannelData(0), random = seeded(11);
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      data[i] = (random() * 2 - 1) * Math.sin(Math.PI * t) ** 2 * (deep ? 1 : 0.5 + 0.5 * Math.sin(t * 40 + Math.sin(t * 23) * 3));
    }
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(deep ? 250 : 1400, audio.currentTime);
    filter.frequency.linearRampToValueAtTime(deep ? 1500 : 3600, audio.currentTime + (deep ? 1 : 0.6));
    gain.gain.value = 0.16;
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start();
  } catch {
    // No sound is fine.
  }
}
