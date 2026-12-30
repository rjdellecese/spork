import { Array, Deferred, Effect, FiberMap, Queue, Record, Stream } from "effect";
import type { Frame, Program, Scene, Tone } from "./index";

export interface Host<Message, E = never, R = never> {
  /** Monotonic timestamps in milliseconds. The first timestamp establishes the origin. */
  readonly frames: Stream.Stream<number, E, R>;
  readonly render: (scene: Scene) => Effect.Effect<void, E, R>;
  readonly read?: () => ReadonlyArray<Message>;
  readonly sound?: (tone: Tone) => void;
}

/** Run to the end of the host stream. Interrupt the Effect to stop a live game. */
export const run = Effect.fn("Spork.run")(function* <Model, Message, E, R, HE, HR>(
  game: Program<Model, Message, E, R>,
  host: Host<Message, HE, HR>,
) {
  let frame = game.start();
  const fibers = yield* FiberMap.make<string, void, E>();
  const active = new Set<string>();
  const inbox = yield* Queue.bounded<{ key: string; value: Message }>(1024);
  const checkFailure = Effect.fnUntraced(function* () {
    if (yield* Deferred.isDone(fibers.deferred)) yield* FiberMap.join(fibers);
  });
  const reconcile = Effect.fnUntraced(function* () {
    const streams = game.subscriptions(frame.model);
    for (const key of active) {
      if (!Record.has(streams, key)) {
        active.delete(key);
        yield* FiberMap.remove(fibers, key);
      }
    }
    for (const [key, stream] of Record.toEntries(streams)) {
      if (active.has(key)) continue;
      active.add(key);
      const consume = Stream.runForEach(stream, (value) => Queue.offer(inbox, { key, value }));
      yield* FiberMap.run(fibers, key, consume, { startImmediately: true });
      yield* checkFailure();
    }
  });

  const play = Effect.fnUntraced(function* (): Effect.fn.Return<
    Frame<Model, Message>,
    E | HE,
    R | HR
  > {
    yield* reconcile();
    yield* host.render(game.view(frame.model));
    let last: number | undefined;
    let credit = 0;
    yield* Stream.runForEach(
      host.frames,
      Effect.fnUntraced(function* (time) {
        if (last === undefined) last = time;
        if (time <= last) return;
        credit += (time - last) * game.hz;
        last = time;
        const ticks = Math.floor((credit + 1e-7) / 1000);
        if (ticks === 0) return;
        credit -= ticks * 1000;
        for (let i = 0; i < Math.min(5, ticks); i++) {
          const batch = yield* Queue.clear(inbox);
          const messages = Array.filter(batch, (event) => active.has(event.key));
          const inputs = Array.appendAll(
            Array.map(messages, (event) => event.value),
            host.read?.() ?? [],
          );
          frame = yield* game.step(frame, inputs, host.sound);
          yield* reconcile();
        }
        yield* host.render(game.view(frame.model));
      }),
    );
    yield* checkFailure();
    return frame;
  });

  return yield* Effect.raceFirst(play(), FiberMap.join(fibers).pipe(Effect.andThen(Effect.never)));
}, Effect.scoped);
