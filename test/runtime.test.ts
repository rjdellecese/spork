import { Array, Deferred, Effect, Fiber, Number, Ref, Stream, String as Str } from "effect";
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

it("draws and reads input while commands overlap, then dispatches results once before streams and input", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<string>();
    const released = yield* Deferred.make<void>();
    const slow = gate.pipe(
      Deferred.await,
      Effect.tap(() => Deferred.succeed(released, undefined)),
    );
    const game = make<string, string>({
      init: () => "",
      update: (model, event) =>
        event._tag === "Message"
          ? { model: model + event.value }
          : {
              model: model + event.tick,
              commands: event.tick === 1 ? [slow, Effect.succeed("B")] : [],
            },
      subscriptions: (model): Subscriptions<string> =>
        Str.endsWith(model, "2") ? { ready: Stream.succeed("S") } : {},
      view: (model) => ({ world: [], background: model }),
    });
    const draws: Array<string> = [];
    const last = yield* run(game, {
      frames: Stream.make(0, 17, 34, 51, 68),
      read: () => ["!"],
      render: Effect.fnUntraced(function* (scene) {
        draws.push(scene.background ?? "");
        if (draws.length === 3) {
          yield* Deferred.succeed(gate, "A");
          yield* Deferred.await(released);
        }
      }),
    });
    expect(draws).toEqual(["", "!1", "!1B!2", "!1B!2AS!3", "!1B!2AS!3!4"]);
    expect(last.pending).toEqual([]);
  }).pipe(Effect.runPromise));

it("backpressures a burst without blocking the host or dropping completions", () =>
  Effect.gen(function* () {
    const burst = Array.makeBy(1025, (i) => Effect.succeed(i));
    const game = make<number, number>({
      init: () => 0,
      update: (model, event) => {
        if (event._tag === "Tick") return { model, commands: event.tick === 1 ? burst : [] };
        expect(event.value).toBe(model);
        return { model: model + 1 };
      },
      view: (model) => ({ world: [], background: String(model) }),
    });
    const draws: Array<string> = [];
    yield* run(game, {
      frames: Stream.make(0, 17, 34, 51),
      render: (scene) => Effect.sync(() => draws.push(scene.background ?? "")),
    });
    expect(draws).toEqual(["0", "0", "1024", "1025"]);
  }).pipe(Effect.runPromise));

it("reports a command failure without another frame and interrupts its sibling", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<never, "offline">();
    const closed = yield* Deferred.make<void>();
    const wait = Effect.ensuring(Effect.never, Deferred.succeed(closed, undefined));
    const game = make<number, never, "offline">({
      init: () => 0,
      update: () => ({ model: 1, commands: [wait, Deferred.await(gate)] }),
      view: (model) => ({ world: [], background: String(model) }),
    });
    const error = yield* Effect.flip(
      run(game, {
        frames: Stream.concat(Stream.make(0, 17), Stream.never),
        render: (scene) =>
          scene.background === "1" ? Deferred.fail(gate, "offline") : Effect.void,
      }),
    );
    const interrupted = yield* Deferred.isDone(closed);
    expect(error).toBe("offline");
    expect(interrupted).toBe(true);
  }).pipe(Effect.runPromise));

it("surfaces immediate command failures even on the last tick", () =>
  Effect.gen(function* () {
    const game = make<number, never, "failed">({
      init: () => 0,
      update: (model) => ({ model, commands: [Effect.fail("failed")] }),
    });
    const error = yield* Effect.flip(
      run(game, { frames: Stream.make(0, 17), render: () => Effect.void }),
    );
    expect(error).toBe("failed");
  }).pipe(Effect.runPromise));

it("interrupts outstanding commands when a finite host ends", () =>
  Effect.gen(function* () {
    const closed = yield* Ref.make(0);
    const wait = Effect.ensuring(Effect.never, Ref.update(closed, Number.increment));
    const game = make<number, never>({
      init: () => 0,
      update: (model) => ({ model, commands: [wait] }),
    });
    const last = yield* run(game, { frames: Stream.make(0, 51), render: () => Effect.void });
    const count = yield* Ref.get(closed);
    expect(last.tick).toBe(3);
    expect(count).toBe(3);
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
      run(game, {
        frames: Stream.concat(Stream.make(0, 20), Stream.never),
        render: () => Effect.void,
      }),
    );
    yield* Deferred.await(entered);
    yield* Fiber.interrupt(fiber);
    const closed = yield* Ref.get(log);
    expect(closed).toEqual(["command", "stream"]);
  }).pipe(Effect.runPromise));
