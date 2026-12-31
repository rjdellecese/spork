import { Array, Effect, Number, Option, Stream } from "effect";
import {
  add,
  contact,
  contains,
  length,
  make,
  scale,
  subtract,
  type Point,
  type Size,
  type Tone,
  type Transition,
} from "spork";
import { view } from "./view";

import {
  duration,
  heading,
  layout,
  points,
  target,
  tip,
  type Fish,
  type Kind,
  type Model,
} from "./model";

export type Message =
  | "Cast"
  | "Pause"
  | "Blur"
  | "Restart"
  | "Mute"
  | { readonly _tag: "Aim" | "Tap"; readonly at: Point }
  | { readonly _tag: "Turn"; readonly direction: number }
  | { readonly _tag: "Resize"; readonly size: Size }
  | { readonly _tag: "Record"; readonly best: number };

export interface Port {
  readonly size: Size;
  readonly best: number;
  readonly resize: Stream.Stream<Size>;
  readonly save: (score: number) => Effect.Effect<number>;
}

const lanes: ReadonlyArray<readonly [Kind, number, number, number]> = [
  ["minnow", 0.14, 37, 0.29],
  ["clown", 0.4, -47, 0.87],
  ["puffer", 0.64, 35, 0.13],
  ["angel", 0.88, -63, 0.68],
];

const spawn = ({ width, height }: Size): ReadonlyArray<Fish> =>
  Array.flatMap(lanes, ([kind, lane, speed, offset]) => {
    const count = Math.ceil(width / (kind === "puffer" ? 230 : 148));
    return Array.makeBy(count, (i) => ({
      kind,
      lane,
      speed,
      x: (width + 36) * ((i + offset) / count - 0.5),
      y: tip.y + 7 + lane * (height - 145),
    }));
  });

const round = (size: Size) => ({
  size,
  school: spawn(size),
  score: 0,
  left: duration,
  angle: 0,
  turn: 0,
  line: "ready" as const,
  hook: tip,
  catch: undefined,
  burst: undefined,
  direction: heading(0),
});

const clamp = Number.clamp({ minimum: -1.43, maximum: 1.43 });
const aim = (at: Point) => clamp(Math.atan2(at.x - tip.x, Math.max(1, at.y - tip.y)));
const tone = (frequency: number, endFrequency: number, duration: number): Tone => ({
  frequency,
  endFrequency,
  duration,
  wave: "triangle",
  volume: 0.16,
});

const cue = (model: Model, sound: Tone) => ({ model, sounds: model.muted ? [] : [sound] });

const play = (model: Model) =>
  cue({ ...model, ...round(model.size), mode: "playing" }, tone(280, 670, 0.17));

const pause = (model: Model): Model => ({
  ...model,
  mode: model.mode === "playing" ? "paused" : "playing",
  turn: 0,
});

const mute = (model: Model) => cue({ ...model, muted: !model.muted }, tone(400, 550, 0.08));

const act = (model: Model, input: Message): Transition<Model, Message> => {
  if (input === "Mute") return mute(model);
  if (input === "Blur") return { model: model.mode === "playing" ? pause(model) : model };
  if (input === "Restart") return play(model);
  if (input === "Pause") {
    return { model: model.mode === "playing" || model.mode === "paused" ? pause(model) : model };
  }
  if (input !== "Cast") {
    switch (input._tag) {
      case "Tap": {
        const { pause: pauseButton, sound, button } = layout(model.size);
        const screen = { x: input.at.x + model.size.width / 2, y: input.at.y };
        if (contains(sound, screen)) return mute(model);
        if (model.mode === "playing" || model.mode === "paused") {
          if (contains(pauseButton, screen)) return { model: pause(model) };
        }
        if (model.mode === "paused" && contains({ ...button, y: button.y + 33 }, screen))
          return play(model);
        if (model.mode !== "playing" && !contains(button, screen)) return { model };
        if (model.mode === "playing" && input.at.y < 95) return { model };
        break;
      }
      case "Record":
        return { model: { ...model, best: Math.max(model.best, input.best) } };
      case "Resize":
        if (model.size.width === input.size.width && model.size.height === input.size.height)
          return { model };
        return {
          model: {
            ...model,
            size: input.size,
            school: spawn(input.size),
            line: "ready",
            hook: tip,
            catch: undefined,
            burst: undefined,
          },
        };
      case "Turn":
        return {
          model:
            model.mode === "playing"
              ? {
                  ...model,
                  turn: input.direction,
                  angle: clamp(model.angle + input.direction * 0.045),
                }
              : model,
        };
      case "Aim":
        return {
          model:
            model.mode === "playing" && input.at.y > tip.y
              ? { ...model, angle: aim(input.at) }
              : model,
        };
    }
  }
  if (model.mode === "paused") return { model: pause(model) };
  if (model.mode !== "playing") return play(model);
  if (model.line === "reeling") return { model };
  if (model.line === "casting") return { model: { ...model, line: "reeling" } };
  const angle = input === "Cast" ? model.angle : aim(input.at);
  return cue({ ...model, line: "casting", angle, direction: heading(angle) }, tone(520, 180, 0.12));
};

const reenter = (model: Model, fish: Fish) => {
  const side = -Math.sign(fish.speed);
  let start = model.size.width / 2 + 18;
  for (const other of model.school) {
    if (other !== fish && other.kind === fish.kind) start = Math.max(start, side * other.x + 52);
  }
  return { ...fish, x: side * start };
};

const swim = (model: Model, dt: number) => {
  const { width, height } = model.size;
  const edge = width / 2 + 18;
  return Array.map(model.school, (fish) => {
    const x = fish.x + dt * fish.speed * (1.5 - model.left / (2 * duration));
    if (x * Math.sign(fish.speed) > edge) return reenter(model, fish);
    const sway = 0.07 * Math.sin(x / 37 + model.time * 0.93 + fish.lane * 7);
    const y =
      tip.y + 7 + (fish.lane + sway) * (height - 145) + 3 * Math.sin(x / 25 + model.time * 2);
    return { ...fish, x, y };
  });
};

const move = (model: Model, dt: number): Transition<Model, Message> => {
  const { width, height } = model.size;
  const distance = Math.max(290, height * 0.98) * dt;
  if (model.line === "ready") return { model };
  if (model.line === "reeling") {
    const delta = subtract(tip, model.hook);
    const step = distance * 1.35;
    if (length(delta) <= step) {
      return { model: { ...model, line: "ready", hook: tip, catch: undefined } };
    }
    return { model: { ...model, hook: add(model.hook, scale(delta, step / length(delta))) } };
  }
  const hook = add(model.hook, scale(model.direction, distance));
  const caught = Option.getOrUndefined(
    Array.findFirst(
      model.school,
      (fish) => contact({ ...hook, radius: 5 }, { ...fish, radius: 10 }) !== undefined,
    ),
  );
  if (caught === undefined) {
    const end = Math.abs(hook.x) >= width / 2 - 6 || hook.y >= height - 24;
    return { model: { ...model, hook, line: end ? "reeling" : "casting" } };
  }
  const kind = caught.kind;
  const hazard = kind === "puffer";
  return cue(
    {
      ...model,
      hook,
      line: "reeling",
      catch: kind,
      burst: { ...hook, kind, age: 0 },
      score: model.score + points[kind],
      left: hazard ? Math.max(0, model.left - 3) : model.left,
      school: Array.map(model.school, (fish) => (fish === caught ? reenter(model, fish) : fish)),
    },
    hazard ? tone(185, 42, 0.32) : tone(460, 620 + 190 * points[kind], 0.14),
  );
};

export const game = (port: Port) =>
  make<Model, Message>({
    init: () => ({
      ...round(port.size),
      mode: "title",
      time: 0,
      best: port.best,
      muted: false,
    }),
    subscriptions: () => ({
      viewport: Stream.map(port.resize, (size): Message => ({ _tag: "Resize", size })),
    }),
    update: (model, event) => {
      if (event._tag === "Message") return act(model, event.value);
      if (model.mode === "paused") return { model };
      const dt = event.dt;
      const time = model.time + dt;
      if (model.mode !== "playing") return { model: { ...model, time } };
      const { burst } = model;
      const next = move(
        {
          ...model,
          time,
          left: Math.max(0, model.left - dt),
          burst:
            burst !== undefined && burst.age < 0.65 ? { ...burst, age: burst.age + dt } : undefined,
          angle: clamp(model.angle + dt * model.turn * 2.35),
          school: swim(model, dt),
        },
        dt,
      );
      if (next.model.left > 1e-8) return next;
      const score = next.model.score;
      return {
        ...cue(
          { ...next.model, mode: "finished", left: 0 },
          score >= target ? tone(330, 990, 0.42) : tone(440, 160, 0.36),
        ),
        commands:
          score > model.best
            ? [Effect.map(port.save(score), (best): Message => ({ _tag: "Record", best }))]
            : [],
      };
    },
    view,
  });
