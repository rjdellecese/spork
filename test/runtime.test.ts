import { Array, Deferred, Effect, Fiber, Ref, Stream } from "effect";
import { expect, it } from "vite-plus/test";
import { embed, make, run, type Component, type Subscriptions } from "../src/index";

it("advances at a fixed rate, retains fractions, skips duplicates and caps catch-up", () =>
  Effect.gen(function* () {
    const rendered = yield* Ref.make<ReadonlyArray<string>>([]);
    const game = make<number, never>({
      hz: 50,
      init: () => 0,
      update: (model, event) => ({ model: model + (event._tag === "Tick" ? event.dt : 0) }),
      view: (elapsed) => ({ world: [], background: elapsed.toFixed(2) }),
    });
    const last = yield* run(game, {
      frames: Stream.make(100, 110, 110, 105, 125, 160, 1167, 1180),
      render: (scene) => Ref.update(rendered, Array.append(scene.background ?? "")),
    });
    const scenes = yield* Ref.get(rendered);
    expect(last.tick).toBe(9);
    expect(scenes).toEqual(["0.00", "0.02", "0.06", "0.16", "0.18"]);
  }).pipe(Effect.runPromise));

it("does not lose ticks across fractional 60 Hz boundaries", () =>
  Effect.gen(function* () {
    const game = make<number, never>({ init: () => 0, update: (model) => ({ model: model + 1 }) });
    const last = yield* run(game, {
      frames: Stream.fromIterable(Array.makeBy(121, (i) => (i * 1000) / 120)),
      render: () => Effect.void,
    });
    expect(last.tick).toBe(60);
    expect(() => make({ hz: 0, init: game.start, update: (model) => ({ model }) })).toThrow(
      RangeError,
    );
  }).pipe(Effect.runPromise));

it("routes component commands, finite subscriptions and sound cues through the parent", () =>
  Effect.gen(function* () {
    const child: Component<string, string> = {
      init: () => "",
      subscriptions: () => ({ ready: Stream.make("a") }),
      update: (model, event) =>
        event._tag === "Message"
          ? {
              model: model + event.value,
              commands: event.value === "a" ? [Effect.succeed("b")] : [],
              sounds: [{ frequency: 440, duration: 0.1 }],
            }
          : { model: model + event.tick },
      view: (text) => [{ _tag: "Text", x: 0, y: 0, text, font: "16px serif", fill: "red" }],
    };
    const hero = embed({ key: "hero", child, lift: (letter) => ({ letter }) });
    const game = make<string, { letter: string }>({
      init: hero.init,
      subscriptions: hero.subscriptions,
      update: (model, event) =>
        hero.update(
          model,
          event._tag === "Tick" ? event : { _tag: "Message", value: event.value.letter },
        ),
      view: (model) => ({ world: hero.view(model) }),
    });
    const tones: Array<number> = [];
    const last = yield* run(game, {
      frames: Stream.make(0, 50),
      render: () => Effect.void,
      read: () => [{ letter: "!" }],
      sound: (tone) => {
        tones.push(tone.frequency);
      },
    });
    expect(last.model).toEqual("a!1b!2!3");
    expect(tones).toEqual([440, 440, 440, 440, 440]);
    expect(game.view(last.model).world[0]).toMatchObject({ text: "a!1b!2!3" });
  }).pipe(Effect.runPromise));

it("keeps keyed streams stable, restarts after removal and finalizes on completion", () =>
  Effect.gen(function* () {
    const events = yield* Ref.make<ReadonlyArray<string>>([]);
    const game = make<number, never>({
      init: () => 0,
      update: (model) => ({ model: model + 1 }),
      subscriptions: (model): Subscriptions<never> =>
        model === 2
          ? {}
          : {
              live: Stream.never.pipe(
                Stream.onStart(Ref.update(events, Array.append(`start ${model}`))),
                Stream.ensuring(Ref.update(events, Array.append(`stop ${model}`))),
              ),
            },
    });
    yield* run(game, { frames: Stream.make(0, 80), render: () => Effect.void });
    const log = yield* Ref.get(events);
    expect(log).toEqual(["start 0", "stop 0", "start 3", "stop 3"]);
  }).pipe(Effect.runPromise));

it("discards messages queued during a command when the emitting key unmounts", () =>
  Effect.gen(function* () {
    const release = yield* Deferred.make<string>();
    const sent = yield* Deferred.make<void>();
    const stream = release.pipe(
      Deferred.await,
      Stream.fromEffect,
      Stream.ensuring(Deferred.succeed(sent, undefined)),
    );
    const command = Deferred.succeed(release, "stale").pipe(
      Effect.andThen(Deferred.await(sent)),
      Effect.as("done"),
    );
    const game = make<string, string>({
      init: () => "",
      update: (model, event) =>
        event._tag === "Tick"
          ? { model: model + event.tick, commands: event.tick === 1 ? [command] : [] }
          : { model: model + event.value },
      subscriptions: (model): Subscriptions<string> => (model === "" ? { live: stream } : {}),
    });
    const last = yield* run(game, { frames: Stream.make(0, 35), render: () => Effect.void });
    expect(last.model).toBe("1done2");
  }).pipe(Effect.runPromise));

it("surfaces a subscription failure even when no frames arrive", () =>
  Effect.gen(function* () {
    const game = make<number, never, "offline">({
      init: () => 0,
      update: (model) => ({ model }),
      subscriptions: () => ({ network: Stream.fail("offline" as const) }),
    });
    const error = yield* Effect.flip(
      run(game, { frames: Stream.never, render: () => Effect.void }),
    );
    expect(error).toBe("offline");
  }).pipe(Effect.runPromise));

it("does not let synchronous host completion swallow a failed subscription", () =>
  Effect.gen(function* () {
    const game = make<number, never, "failed">({
      init: () => 0,
      update: (model) => ({ model: model + 1 }),
      subscriptions: (model): Subscriptions<never, "failed"> =>
        model === 0 ? {} : { broken: Stream.fail("failed") },
    });
    const error = yield* Effect.flip(
      run(game, {
        frames: Stream.make(0, 20),
        render: () => Effect.void,
      }),
    );
    expect(error).toBe("failed");
  }).pipe(Effect.runPromise));

it("interrupts a blocked command and releases its subscription on shutdown", () =>
  Effect.gen(function* () {
    const entered = yield* Deferred.make<void>();
    const log = yield* Ref.make<ReadonlyArray<string>>([]);
    const wait = Deferred.succeed(entered, undefined).pipe(
      Effect.andThen(Effect.never),
      Effect.ensuring(Ref.update(log, Array.append("command"))),
    );
    const game = make<number, never>({
      init: () => 0,
      update: (model) => ({ model, commands: [wait] }),
      subscriptions: () => ({
        live: Stream.ensuring(Stream.never, Ref.update(log, Array.append("stream"))),
      }),
    });
    const fiber = yield* Effect.forkChild(
      run(game, { frames: Stream.make(0, 20), render: () => Effect.void }),
    );
    yield* Deferred.await(entered);
    yield* Fiber.interrupt(fiber);
    const closed = yield* Ref.get(log);
    expect(closed).toEqual(["command", "stream"]);
  }).pipe(Effect.runPromise));
