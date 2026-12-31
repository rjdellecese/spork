import { Array, Deferred, Effect, Option, Stream } from "effect";
import { run, type Tone } from "spork";
import { expect, it } from "vite-plus/test";
import { game, type Message } from "../examples/pocket-tides/game";
import { duration, target, tip } from "../examples/pocket-tides/model";

const port = {
  size: { width: 480, height: 288 },
  best: 0,
  save: Effect.succeed<number>,
  resize: Stream.empty,
};

it("casts from the title, locks direction, pauses on blur and recalls", () =>
  Effect.gen(function* () {
    const g = game(port);
    const playing = yield* g.step(g.start(), ["Cast"]);
    const casting = yield* g.step(playing, ["Cast", { _tag: "Aim", at: { x: 85, y: 200 } }]);
    expect(casting.model.line).toBe("casting");
    expect(casting.model.hook.x).toBe(tip.x);
    expect(casting.model.hook.y).toBeGreaterThan(tip.y);
    const paused = yield* g.step(casting, ["Blur", "Blur"]);
    expect(paused.model.mode).toBe("paused");
    expect((yield* g.step(paused)).model).toEqual(paused.model);
    const back = yield* g.step(paused, ["Pause", "Cast"]);
    expect(back.model.line).toBe("ready");
    expect(back.model.hook).toEqual(tip);
  }).pipe(Effect.runPromise));

it("scores a catch once, but a puffer costs three seconds even when muted", () =>
  Effect.gen(function* () {
    const g = game(port);
    const playing = yield* g.step(g.start(), ["Cast"]);
    const tones: Array<Tone> = [];
    for (const kind of ["clown", "puffer"] as const) {
      const school = [{ kind, ...tip, lane: 0, speed: 1 }];
      const frame = { ...playing, model: { ...playing.model, school } };
      const caught = yield* g.step(frame, kind === "clown" ? ["Cast"] : ["Mute", "Cast"], (tone) =>
        tones.push(tone),
      );
      expect(caught.model.catch).toBe(kind);
      expect(caught.model.left).toBeCloseTo(
        playing.model.left - 1 / g.hz - (kind === "clown" ? 0 : 3),
      );
      expect(caught.model.line).toBe("reeling");
      const reeled = yield* g.step(caught);
      expect(reeled.model.line).toBe("ready");
      expect(reeled.model.score).toBe(kind === "clown" ? 2 : 0);
    }
    expect(tones).toHaveLength(2);
  }).pipe(Effect.runPromise));

it("mounts the resize stream and maps portrait taps into a game", () =>
  Effect.gen(function* () {
    const size = { width: 236, height: 510 };
    const g = game({ ...port, resize: Stream.succeed(size) });
    const last = yield* run(g, {
      frames: Stream.make(0, 17),
      read: (): ReadonlyArray<Message> => [{ _tag: "Tap", at: { x: 0, y: 310 } }],
      render: () => Effect.void,
    });
    expect(last.model.size).toEqual(size);
    expect(last.model.mode).toBe("playing");
    expect(g.view(last.model).camera?.x).toBe(-118);
  }).pipe(Effect.runPromise));

it("reaches the goal using real casts, saves once at the bell, and keeps the record on replay", () =>
  Effect.gen(function* () {
    const g = game(port);
    let frame = yield* g.step(g.start(), ["Cast"]);
    for (let i = 1; i < duration * g.hz; i++) {
      const { school, line } = frame.model;
      const inputs: Array<Message> = [];
      if (line === "ready") {
        const fish = Array.findFirst(school, (f) => f.kind === "clown" && Math.abs(f.x) < 110);
        if (Option.isSome(fish)) {
          inputs.push({ _tag: "Tap", at: { x: fish.value.x - 18, y: fish.value.y } });
        }
      }
      frame = yield* g.step(frame, inputs);
    }
    expect(frame.model.mode).toBe("finished");
    expect(frame.model.score).toBeGreaterThanOrEqual(target);
    expect(frame.pending).toEqual([{ _tag: "Record", best: frame.model.score }]);
    const saved = yield* g.step(frame);
    expect(saved.pending).toEqual([]);
    const replay = yield* g.step(saved, ["Restart"]);
    expect(replay.model.mode).toBe("playing");
    expect(replay.model.score).toBe(0);
    expect(replay.model.best).toBe(frame.model.score);
  }).pipe(Effect.runPromise));

it("allows restart during a live save and never lowers the record for a stale reply", () =>
  Effect.gen(function* () {
    const release = yield* Deferred.make<void>();
    const saved = yield* Deferred.make<number>();
    const g = game({
      ...port,
      save: (score) =>
        release.pipe(
          Deferred.await,
          Effect.andThen(Deferred.succeed(saved, score)),
          Effect.as(score),
        ),
    });
    const playing = g.advance(g.start(), ["Cast"]).frame;
    const model = { ...playing.model, left: 0.001, score: target };
    let draws = 0;
    const last = yield* run(
      { ...g, start: () => ({ ...playing, model }) },
      {
        frames: Stream.make(0, 17, 34, 51),
        read: (): ReadonlyArray<Message> => (draws === 2 ? ["Restart"] : []),
        render: Effect.fnUntraced(function* () {
          if (++draws === 3) {
            yield* Deferred.succeed(release, undefined);
            yield* Deferred.await(saved);
          }
        }),
      },
    );
    expect(last.model.mode).toBe("playing");
    expect(last.model.score).toBe(0);
    expect(last.model.best).toBe(target);
    const stale = g.advance(last, [{ _tag: "Record", best: target - 1 }]);
    expect(stale.frame.model.best).toBe(target);
  }).pipe(Effect.runPromise));
