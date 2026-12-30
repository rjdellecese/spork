import { Effect, Stream } from "effect";
import { audioOutput } from "./audio";
import { renderer } from "./canvas";
import { controls, type Controls } from "./controls";
import { run, type Program } from "./index";

export { BrowserError } from "./canvas";
export type { Input, PointerInput } from "./controls";

export interface BrowserOptions<Message> extends Controls<Message> {
  readonly audio?: boolean;
}

const frames = Stream.fromEffectRepeat(
  Effect.callback<number>((resume) => {
    const id = requestAnimationFrame((time) => resume(Effect.succeed(time)));
    return Effect.sync(() => cancelAnimationFrame(id));
  }),
);

/** Own the canvas, input handlers and audio for this Effect's lifetime. */
export const mount = Effect.fn("Spork.mount")(function* <Model, Message, E, R>(
  game: Program<Model, Message, E, R>,
  options: BrowserOptions<Message>,
) {
  const { render, camera } = yield* renderer(options);
  const { unlock, sound } = yield* audioOutput(options.audio ?? true);
  const { read } = yield* controls(options, camera, unlock);
  return yield* run(game, { frames, read, render, sound });
}, Effect.scoped);
