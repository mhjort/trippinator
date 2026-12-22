// The film as a file, made on this page: no server, no ffmpeg, nothing to install.
import { AudioBufferSource, BufferTarget, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } from "mediabunny";
import type { Sandbox } from "../engine/script.ts";
import type { Entry } from "../engine/session.ts";
import { type Film, filmLength, FPS } from "./film.ts";
import { HIGH, type Pen, shootFilm, WIDE } from "./shoot.ts";

export async function save(film: Film, entries: Entry[], sandbox: Sandbox | null, sound: AudioBuffer, onProgress: (part: number) => void, stop: AbortSignal): Promise<Blob> {
  const size = { width: WIDE, height: HIGH }, codec = await getFirstEncodableVideoCodec(["avc", "vp9", "av1"], size), voice = await getFirstEncodableAudioCodec(["aac", "opus"]);
  if (!codec) throw new Error("This browser cannot make videos. Chrome can.");
  const canvas = new OffscreenCanvas(WIDE, HIGH), g = canvas.getContext("2d", { alpha: false }) as unknown as Pen, target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const picture = new CanvasSource(canvas, { codec, bitrate: 4_500_000 });
  output.addVideoTrack(picture, { frameRate: FPS });
  const audio = voice && new AudioBufferSource({ codec: voice, bitrate: 160_000 });
  if (audio) output.addAudioTrack(audio);
  await output.start();
  await audio?.add(sound);
  audio?.close();
  const total = Math.round(filmLength(film) * FPS);
  let n = 0;
  for (const paint of shootFilm(film, entries, sandbox)) {
    if (stop.aborted) {
      await output.cancel();
      throw new DOMException("stopped", "AbortError");
    }
    paint(g);
    await picture.add(n / FPS, 1 / FPS);
    if (++n % 10) continue;
    onProgress(Math.min(1, n / total));
    await new Promise((done) => setTimeout(done)); // the page stays alive
  }
  await output.finalize();
  return new Blob([target.buffer!], { type: "video/mp4" });
}
