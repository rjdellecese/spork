import { Effect, Number, Ref } from "effect";
import { expect, it } from "vite-plus/test";
import { make } from "../src/index";

it("replays movement from a snapshot, even with no input on a tick", () =>
  Effect.gen(function* () {
    const game = make<{ readonly x: number; readonly speed: number }, number>({
      init: () => ({ x: 0, speed: 0 }),
      update: (model, event) => ({
        model:
          event._tag === "Message"
            ? { ...model, speed: event.value }
            : { ...model, x: model.x + model.speed },
      }),
    });
    const start = game.start();
    const first = yield* game.step(start, [1, 3]);
    const second = yield* game.step(first);
    const replay = yield* game.step(first);

    expect(start.model).toEqual({ x: 0, speed: 0 });
    expect(first.model.x).toBe(3);
    expect(second).toEqual({ tick: 2, model: { x: 6, speed: 3 }, pending: [] });
    expect(replay).toEqual(second);
  }).pipe(Effect.runPromise));

it("delivers command results once, before new input on the following tick", () =>
  Effect.gen(function* () {
    const game = make<string, string>({
      init: () => "",
      update: (model, event) => {
        if (event._tag === "Tick") {
          return { model: model + event.tick, commands: [Effect.succeed("T")] };
        }
        return {
          model: model + event.value,
          commands: event.value === "A" ? [Effect.succeed("B"), Effect.succeed("C")] : [],
        };
      },
    });
    const first = yield* game.step(game.start(), ["A"]);
    expect(first).toEqual({ tick: 1, model: "A1", pending: ["B", "C", "T"] });
    const second = yield* game.step(first, ["D"]);
    expect(second).toEqual({ tick: 2, model: "A1BCTD2", pending: ["T"] });
  }).pipe(Effect.runPromise));

it("propagates command failures and skips later effects", () =>
  Effect.gen(function* () {
    const calls = yield* Ref.make(0);
    const count = Ref.updateAndGet(calls, Number.increment);
    const game = make<number, number, "blocked">({
      init: () => 0,
      update: (model) => ({
        model: model + 1,
        commands: [count, Effect.fail("blocked"), count],
      }),
    });
    const step = game.step(game.start());
    const before = yield* Ref.get(calls);
    const error = yield* Effect.flip(step);
    const after = yield* Ref.get(calls);

    expect(before).toBe(0);
    expect(error).toBe("blocked");
    expect(after).toBe(1);
  }).pipe(Effect.runPromise));

it("advances without executing commands and replays completions on recorded ticks", () => {
  const command = Effect.die("should not run");
  const game = make<string, string>({
    init: () => "",
    update: (model, event) =>
      event._tag === "Message"
        ? { model: model + event.value }
        : { model: model + event.tick, commands: event.tick === 1 ? [command] : [] },
  });
  const first = game.advance(game.start());
  expect(first.commands).toEqual([command]);
  const second = game.advance(first.frame, ["A"]);
  expect(second.frame).toEqual({ tick: 2, model: "1A2", pending: [] });
  const replay = () => game.advance({ ...second.frame, pending: ["B"] }, ["C"]);
  expect(replay().frame).toEqual({ tick: 3, model: "1A2BC3", pending: [] });
  expect(replay()).toEqual(replay());
});
