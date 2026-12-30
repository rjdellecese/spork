import { Array, Effect } from "effect";

export type Event<Message> =
  | { readonly _tag: "Message"; readonly value: Message }
  | { readonly _tag: "Tick"; readonly tick: number };

export interface Game<Model, Message, E = never, R = never> {
  readonly init: () => Model;
  readonly update: (
    model: Model,
    event: Event<Message>,
  ) => {
    readonly model: Model;
    readonly commands?: ReadonlyArray<Effect.Effect<Message, E, R>>;
  };
}

export interface Frame<Model, Message> {
  readonly tick: number;
  readonly model: Model;
  readonly pending: ReadonlyArray<Message>;
}

export const make = <Model, Message, E = never, R = never>(game: Game<Model, Message, E, R>) => {
  const start = (): Frame<Model, Message> => ({ tick: 0, model: game.init(), pending: [] });

  const step = Effect.fn("Spork.step")(function* (
    frame: Frame<Model, Message>,
    inputs: ReadonlyArray<Message> = [],
  ): Effect.fn.Return<Frame<Model, Message>, E, R> {
    let model = frame.model;
    const commands: Array<Effect.Effect<Message, E, R>> = [];
    const dispatch = (event: Event<Message>) => {
      const next = game.update(model, event);
      model = next.model;
      if (next.commands !== undefined) commands.push(...next.commands);
    };

    for (const value of Array.appendAll(frame.pending, inputs)) {
      dispatch({ _tag: "Message", value });
    }
    const tick = frame.tick + 1;
    dispatch({ _tag: "Tick", tick });
    const pending = yield* Effect.all(commands, { concurrency: 1 });
    return { tick, model, pending };
  });

  return { start, step };
};
