# Spork

Spork is a 2D TypeScript game engine built on [Effect](https://effect.website/).
Describe the game once, step it in a test, or mount it on a browser canvas.
[Nu’s MMCC API](https://github.com/bryanedds/Nu) inspires the model, message,
command and declarative content split. [Effect UI](https://ui.effect.website/)
inspires the composable updates and keyed Stream subscriptions.

## Get started

Use Node.js 24 and pnpm 12.11.2. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm play
```

Open the local URL Vite+ prints. **Pocket Tides** is a complete game built on the
two public exports. Tap Play or press Space, then tap ahead of a fish or aim with
← → and press Space to cast. Catch 30 points in 45 seconds. Red puffers cost
three seconds. P pauses, R restarts and M toggles sound.

**[Walk through the game and start your own](examples/pocket-tides/README.md)**
or try the minimal example below.

`pnpm play` builds Spork before starting the example. `pnpm check` runs the
same sequence as GitHub Actions: `pnpm build` (ES modules and declarations in
`dist/`), `pnpm lint` (format, types and lint), `pnpm test`, then
`pnpm build:example` (production game in `examples/pocket-tides/dist/`).
Build first if running individual checks in a new checkout. Use `pnpm fmt`
to format changes.

The private ESM package exports `spork` (no DOM required) and `spork/browser`.
After building, run `pnpm pack` and install the resulting tarball alongside
`effect@4.2.3` in a Vite app. No registry release is required.

## One game, two hosts

`make<Model, Message, Error, Requirements>` compiles a pure definition. The
last two type arguments default to `never`. This ball changes direction on
each press. Save as `ball.ts`:

```ts
import { make } from "spork";

export const game = make<{ x: number; speed: number }, "Reverse">({
  init: () => ({ x: 160, speed: 60 }),
  update: (model, event) => {
    if (event._tag === "Message") {
      return {
        model: { ...model, speed: -model.speed },
        sounds: [{ frequency: 540, endFrequency: 250, duration: 0.09 }],
      };
    }
    return { model: { ...model, x: (model.x + model.speed * event.dt + 320) % 320 } };
  },
  view: ({ x }) => ({
    background: "#121b35",
    world: [{ _tag: "Circle", x, y: 90, radius: 10, fill: "#ffb66d" }],
  }),
});
```

Headless: `start()` returns a fresh frame. Supply messages explicitly to
`step` and inspect the new frame without opening a window.

```ts
import { Effect } from "effect";
import { game } from "./ball.js";

const first = await Effect.runPromise(game.step(game.start(), ["Reverse"]));
const second = await Effect.runPromise(game.step(first));
// second.tick === 2; second.model.x === 158
```

Browser: put `<canvas width="640" height="360"></canvas>` in the page.
Click or tap the canvas, or focus it and press Space.

```ts
import { Effect, Fiber } from "effect";
import { mount } from "spork/browser";
import { game } from "./ball.js";

const canvas = document.querySelector("canvas")!;
const fiber = Effect.runFork(
  mount(game, {
    canvas,
    viewport: { width: 320, height: 180 },
    preventDefault: ["Space"],
    input: (event) => {
      if (event._tag === "Pointer" && event.phase === "down") return "Reverse";
      if (event._tag === "Key" && event.down && event.code === "Space") return "Reverse";
    },
  }),
);
export const stop = () => Effect.runPromise(Fiber.interrupt(fiber));
```

Call `stop()` on unmount. The scoped host interrupts commands and streams,
cancels pending animation and image requests, removes its listeners, releases
pointer capture, restores canvas focusability and touch behavior, and closes
its audio context. It leaves the last rendered frame on the canvas. Handle
failures in the mounting Effect or observe the fiber: game errors propagate,
and `BrowserError` has `stage` (`canvas`, `asset` or `render`) and `detail`.

## Update and lifecycle

- Spork calls `update` serially for each message, then for one `Tick` starting
  at 1. `dt` is **seconds** at `hz` (default 60;
  set a rate above zero and at most 1000). Messages are `{ _tag: "Message",
  value }`; choose a tagged union for `value` when handling several actions.
- Return `{ model, commands?, sounds? }`. Keep movement and collision in
  `update`. The host plays sound cues directly. Commands are one-shot Effects
  producing messages. Provide services with `Effect.provide` or
  `Effect.provideService` before running.
- **Live (`run` and `mount`):** after a tick, the host starts each command in
  its own supervised fiber. It doesn't wait for results to draw or advance.
  At each tick boundary it drains **completed commands in arrival order,
  active subscription messages, then host input**, followed by `Tick`. A
  command never calls `update` itself. Even an immediate result waits until
  the next tick, which can be in the same catch-up batch. A slow command
  can finish many ticks later, after a newer one. Include request IDs in
  messages and ignore obsolete replies in `update` when order matters.
- The command inbox holds 1,024 messages. Extra producers wait for space,
  not the simulation. This doesn't limit launches: gate requests in the model
  or batch work instead of issuing unbounded commands each tick. Fibers share
  the JS thread; synchronous CPU work can still delay drawing.
- A command failure or defect stops the host, even without another frame.
  Convert expected errors to messages within the command to keep playing.
  A command that interrupts itself sends no message. Other commands may
  already have started; there is no rollback. On failure,
  interruption or end of the frame stream, the host interrupts remaining
  fibers and discards undelivered results. The returned frame has no pending
  work.
- `subscriptions(model)` returns a record of Streams. Hosts reconcile keys at
  startup and after each step. A key stays mounted even when a finite stream
  completes. Change its key to restart with new parameters; remove it to
  interrupt it and discard queued emissions. For example, while `loading` is
  true return `{ load: Stream.fromEffect(fetchLevel) }`; otherwise return `{}`.
  Streams share a separate 1,024-message inbox with backpressure. Stream
  failures stop the host.
- **Headless:** `advance(frame, inputs, onTone)` is synchronous. It consumes
  `frame.pending`, then `inputs`, then `Tick`, returning `{ frame, commands }`
  with an empty `frame.pending` and **without executing commands**. For replay,
  ignore the returned Effects and supply the recorded messages in order on
  their delivery ticks. For example, `game.advance({ ...frame, pending: replies },
  inputs)` injects recorded replies before stream and input messages.
  `step(frame, inputs, onTone)` remains an Effect for tests that want to run
  commands: it awaits them serially, stops on the first failure, and puts
  results in the returned frame’s `pending` for the next step. Neither API
  starts subscriptions or renders; `onTone` is optional.
- Use `run(game, { frames, render, read?, sound? })` to
  exercise the full lifecycle with a Stream of monotonic millisecond timestamps
  and an Effectful renderer. It draws the initial scene, then draws once per
  batch of ticks. The first timestamp sets the origin. After a stall it runs at
  most five catch-up ticks, discarding extra whole ticks. See [timing and
  lifecycle tests](test/runtime.test.ts).
- `Component` has its own `init`, `update`, optional `subscriptions` and an
  entity-list `view`. `embed({ key, child, lift })` maps its commands and streams
  to parent messages and namespaces keys. The parent owns the child model,
  forwards ticks and selected messages to `update`, and places the child's
  entities in its scene. For replay, keep updates pure and record inputs and
  external results.

## Scenes, collision and input

- A `Scene` draws `background`, `world`, then optional screen-space `hud` in
  array order. Every [entity](src/scene.ts) has `x`, `y` (right/down), optional
  `rotation` in radians, `scale: { x, y }` and `opacity`. Use `Group.children`
  for local coordinates. `Rect` and `Sprite` start at top left, `Circle` at its
  center, `Path` uses local points, `Text` uses a CSS `font` and optional
  `align`/`baseline`. Set `fill` and/or `stroke` on shapes and text.
- Pass `images: { tiles: "/tiles.png" }` to `mount`, then use
  `{ _tag: "Sprite", image: "tiles", x: 0, y: 0, width: 32, height: 32,
  source: { x: 16, y: 0, width: 16, height: 16 } }`. Omit `source` for the
  whole image. `smoothing: false` keeps pixel art sharp.
- `camera: centerOn(player, { width, height, zoom: 2 })` sets the world
  origin and zoom. `toWorld(camera, point)` and `toScreen` invert each other.
  `contact(a, b)` accepts axis-aligned boxes or circles in the same coordinates.
  It returns `undefined` or `{ normal, depth }`: move `a` by `scale(normal, depth)`
  to resolve overlap. Touching counts; this is discrete collision detection, not
  a physics solver. Use `contains` for hit tests and `add`, `subtract`, `length`,
  `normalize`, `scale` for vectors.
- `viewport` defaults to the canvas backing size. Keep the CSS aspect ratio,
  without padding or border on the canvas itself. Pointer input includes `id`,
  `phase` (`down`, `move`, `up`, `cancel`), `button`, `buttons`, and `screen`
  and `world` points adjusted for CSS scaling and the last rendered camera.
  The focused canvas emits `Key` changes (`code`, `down`) without repeats.
  Reset held controls on `Blur`. Returning `undefined` ignores an input.
- `Tone` uses Hz, duration in seconds, optional ending frequency, waveform
  (`wave`) and `volume` from 0 to 1. Web Audio unlocks on canvas gestures;
  cues are silent before unlock, with `audio: false`, or if audio is unavailable.

## Effect rules

Use `pnpm vp check` rather than a standalone `vp check`: `effect-tsgo vp` loads
the Effect-aware Oxlint and type checker without modifying `node_modules`.
The `strict` preset alone omits opt-in rules. [The config](vite.config.ts) promotes
every preset rule to error and adds the deprecated `prefer-schema-over-json`
rule, which no preset includes. [A test](test/diagnostics.test.ts) compares the
result against the installed rule schema so upgrades cannot silently drop rules.
