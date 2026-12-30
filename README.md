# Spork

Spork is a headless TypeScript game engine built on [Effect](https://effect.website/).
It borrows the model, message and command parts of [Nu’s MMCC API](https://github.com/bryanedds/Nu)
and [Effect UI’s](https://ui.effect.website/) pure updates with side effects as values.
The host decides when to advance the game and how to display it.

## Get started

Use Node.js 24 and pnpm 12.11.2. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs the same checks as GitHub Actions: `pnpm lint` (format, type and
lint checks), `pnpm test` and `pnpm build` (ES modules and declarations in `dist/`).
Use `pnpm fmt` to format changes.

## Advance one tick

```ts
import { Effect } from "effect";
import { make } from "./src/index";

const game = make<{ x: number; speed: number }, number>({
  init: () => ({ x: 0, speed: 0 }),
  update: (model, event) => ({
    model:
      event._tag === "Message"
        ? { ...model, speed: event.value }
        : { ...model, x: model.x + model.speed },
  }),
});

const first = await Effect.runPromise(game.step(game.start(), [3]));
const second = await Effect.runPromise(game.step(first));
```

`second` is at tick 2 with `x` equal to 6. A step delivers the previous frame’s
pending messages, then the supplied inputs, then one `Tick`, starting at 1.
An update can also return `commands`: Effects that run in order after the tick.
Their results become the next frame’s pending messages. A failure stops the step;
effects already run are not rolled back. For replayable games, keep updates pure
and provide deterministic command results. See [the tests](test/game.test.ts).

## Effect rules

Use `pnpm vp check` rather than a standalone `vp check`: `effect-tsgo vp` loads
the Effect-aware Oxlint and type checker without modifying `node_modules`.
The `strict` preset alone omits opt-in rules. [The config](vite.config.ts) promotes
every preset rule to error and adds the deprecated `prefer-schema-over-json`
rule, which no preset includes. [A test](test/diagnostics.test.ts) compares the
result against the installed rule schema so upgrades cannot silently drop rules.
