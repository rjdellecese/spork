import { Effect, Number } from "effect";
import type { Tone } from "./scene";

const synthesizer = (enabled: boolean) => {
  let audio: AudioContext | undefined;
  const unlock = () => {
    if (!enabled || typeof AudioContext === "undefined") return;
    try {
      audio ??= new AudioContext();
      if (audio.state !== "running") void audio.resume().catch(() => {});
    } catch {
      return;
    }
  };
  const sound = (tone: Tone) => {
    if (audio?.state !== "running" || !(tone.duration > 0)) return;
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    const start = audio.currentTime;
    const end = start + tone.duration;
    const volume = Number.clamp(tone.volume ?? 0.1, { minimum: 0, maximum: 1 });
    oscillator.type = tone.wave ?? "sine";
    oscillator.frequency.setValueAtTime(tone.frequency, start);
    oscillator.frequency.linearRampToValueAtTime(tone.endFrequency ?? tone.frequency, end);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + Math.min(0.005, tone.duration / 2));
    envelope.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(envelope).connect(audio.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(end);
  };
  return { unlock, sound, close: () => audio?.close() };
};

export const audioOutput = (enabled: boolean) =>
  Effect.acquireRelease(
    Effect.sync(() => synthesizer(enabled)),
    (output) => Effect.promise(() => output.close()?.catch(() => {}) ?? Promise.resolve()),
  );
