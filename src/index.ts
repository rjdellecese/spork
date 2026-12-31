import { Array, Effect, Record, Stream } from "effect";
import type { Entity, Scene, Tone } from "./scene";

export * from "./geometry";
export * from "./scene";
export { run, type Host } from "./runtime";

export type Event<Message> =
  | { readonly _tag: "Message"; readonly value: Message }
  | { readonly _tag: "Tick"; readonly tick: number; readonly dt: number };

export interface Transition<Model, Message, E = never, R = never> {
  readonly model: Model;
  readonly commands?: ReadonlyArray<Effect.Effect<Message, E, R>>;
  readonly sounds?: ReadonlyArray<Tone>;
}

export type Subscriptions<Message, E = never, R = never> = Readonly<
  Record<string, Stream.Stream<Message, E, R>>
>;

interface Logic<Model, Message, E, R> {
  readonly init: () => Model;
  readonly update: (model: Model, event: Event<Message>) => Transition<Model, Message, E, R>;
  readonly subscriptions?: (model: Model) => Subscriptions<Message, E, R>;
}

export interface Component<Model, Message, E = never, R = never> extends Logic<
  Model,
  Message,
  E,
  R
> {
  readonly view: (model: Model) => ReadonlyArray<Entity>;
}

/** Route a child's command results and keyed streams into the parent's message type. */
export const embed = <Model, Message, Parent, E = never, R = never>({
  key,
  child,
  lift,
}: {
  readonly key: string;
  readonly child: Component<Model, Message, E, R>;
  readonly lift: (message: Message) => Parent;
}) => ({
  init: child.init,
  view: child.view,
  update: (model: Model, event: Event<Message>): Transition<Model, Parent, E, R> => {
    const result = child.update(model, event);
    return {
      ...result,
      commands: Array.map(result.commands ?? [], Effect.map(lift)),
    };
  },
  subscriptions: (model: Model): Subscriptions<Parent, E, R> =>
    Record.mapEntries(child.subscriptions?.(model) ?? {}, (stream, name) => [
      `${key.length}:${key}:${name}`,
      Stream.map(stream, lift),
    ]),
});

export interface Game<Model, Message, E = never, R = never> extends Logic<Model, Message, E, R> {
  readonly hz?: number;
  readonly view?: (model: Model) => Scene;
}

export interface Frame<Model, Message> {
  readonly tick: number;
  readonly model: Model;
  readonly pending: ReadonlyArray<Message>;
}

export interface Program<Model, Message, E = never, R = never> {
  readonly hz: number;
  readonly start: () => Frame<Model, Message>;
  readonly advance: (
    frame: Frame<Model, Message>,
    inputs?: ReadonlyArray<Message>,
    sound?: (tone: Tone) => void,
  ) => {
    readonly frame: Frame<Model, Message>;
    readonly commands: ReadonlyArray<Effect.Effect<Message, E, R>>;
  };
  readonly step: (
    frame: Frame<Model, Message>,
    inputs?: ReadonlyArray<Message>,
    sound?: (tone: Tone) => void,
  ) => Effect.Effect<Frame<Model, Message>, E, R>;
  readonly view: (model: Model) => Scene;
  readonly subscriptions: (model: Model) => Subscriptions<Message, E, R>;
}

export const make = <Model, Message, E = never, R = never>(
  game: Game<Model, Message, E, R>,
): Program<Model, Message, E, R> => {
  const hz = game.hz ?? 60;
  if (!(hz > 0 && hz <= 1000)) throw new RangeError("Expected 0 < hz <= 1000");
  const start = (): Frame<Model, Message> => ({ tick: 0, model: game.init(), pending: [] });

  const advance = (
    frame: Frame<Model, Message>,
    inputs: ReadonlyArray<Message> = [],
    sound?: (tone: Tone) => void,
  ) => {
    let model = frame.model;
    const commands: Array<Effect.Effect<Message, E, R>> = [];
    const dispatch = (event: Event<Message>) => {
      const next = game.update(model, event);
      model = next.model;
      if (next.commands !== undefined) commands.push(...next.commands);
      if (sound !== undefined && next.sounds !== undefined) {
        for (const tone of next.sounds) sound(tone);
      }
    };

    for (const value of Array.appendAll(frame.pending, inputs)) {
      dispatch({ _tag: "Message", value });
    }
    const tick = frame.tick + 1;
    dispatch({ _tag: "Tick", tick, dt: 1 / hz });
    return { frame: { tick, model, pending: [] }, commands };
  };

  const step = Effect.fn("Spork.step")(function* (
    frame: Frame<Model, Message>,
    inputs?: ReadonlyArray<Message>,
    sound?: (tone: Tone) => void,
  ): Effect.fn.Return<Frame<Model, Message>, E, R> {
    const next = advance(frame, inputs, sound);
    const pending = yield* Effect.all(next.commands, { concurrency: 1 });
    return { ...next.frame, pending };
  });

  return {
    hz,
    start,
    advance,
    step,
    view: game.view ?? (() => ({ world: [] })),
    subscriptions: game.subscriptions ?? (() => ({})),
  };
};
