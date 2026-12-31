# Pocket Tides

Help the cat land **30 points in 45 seconds**. Aim a little ahead: the hook
travels while the fish swim. It reels in the first fish it touches. Gold fish
are worth 1 point, striped fish 2 and blue fish 3. Red puffers take 3 seconds
off the clock. The school speeds up as the clock runs down. Once you hit 30,
keep fishing for a personal best.

Use Node.js 24 and pnpm 12.11.2. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm play
```

Open the URL printed by Vite+. No asset server, API keys or account required.

| Action                  | Touch or mouse           | Keyboard    |
| ----------------------- | ------------------------ | ----------- |
| Start, resume or replay | Tap the yellow button    | Space       |
| Aim and cast            | Tap a point in the water | ← →, Space  |
| Recall a cast early     | Tap the water again      | Space       |
| Pause                   | Tap pause                | P or Escape |
| Restart                 | Pause, then tap Restart  | R           |
| Sound                   | Tap the speaker          | M           |

## Follow one cast through Spork

1. **Model.** [model.ts](model.ts) defines the data for one snapshot. `line`
   is `ready`, `casting` or `reeling`. The hook, fish, timer and aim are just
   values; no canvas, listeners or running animations live here.
2. **Messages.** [main.ts](main.ts) passes the program to `mount` from
   `spork/browser`. Its `input` maps a pointer press to `Tap` with the world
   point Spork calculated. The camera centers the horizontal axis on the
   screen, so `x = 0` is the middle, even in portrait.
3. **Update.** In [game.ts](game.ts), `make` from `spork` delivers messages
   before a fixed `Tick`. `act` locks the cast direction and emits a splash
   tone. `move` advances the hook by speed times `dt` in seconds. `contact`
   checks circles; a hit updates the score or time and starts reeling. The
   model still accepts new aim input for the next cast.
4. **View.** [view.ts](view.ts) returns a `Scene`. World sprites draw the
   lagoon, skiff and fish. Screen-space `hud` entities show score, clock and
   controls. `source` crops the fish and lettering from the [original pixel
   art](art/). The browser host loads the images and draws the scene.
5. **Commands.** A new record at the bell returns an Effect in `commands`.
   The browser adapter tries local storage, falling back to this session if
   storage is blocked. Spork starts it once after the tick without waiting
   to draw. The `Record` message arrives before input on the first tick
   after completion. Local storage is synchronous, but a slower save could
   finish after a restart. `act` keeps the larger record even if replies
   arrive out of order.
6. **Subscriptions.** `viewport` is a keyed Effect Stream, not a command on
   every tick. `mount` starts it once, keeps it while its key is present and
   interrupts it on teardown. A changed canvas size sends `Resize`: the
   school and hook reset to fit, but score and remaining time survive.

## Change a rule and test it

Try a shorter round: change `duration` and `target` in [model.ts](model.ts).
Or edit the speed and depth of the blue fish in `lanes` in [game.ts](game.ts).
Negative speed swims left. Reload the game, then run from the repo root:

```sh
pnpm test test/pocket-tides.test.ts
```

[These tests](../../test/pocket-tides.test.ts) play the same program without
a DOM. `g.start()` returns the first frame. `yield* g.step(frame, ["Cast"])`
applies a message and one tick inside an Effect; save the returned frame for
the next step. The full-round test aims at moving fish, not a preloaded
score. It checks the goal is reachable and a record survives replay. If you
make the round harder, it may need a better strategy.

## Start another game

From the repo root, after the first build:

```sh
cp -R examples/pocket-tides examples/my-game
pnpm exec vp dev examples/my-game
```

1. Keep `index.html` and `main.ts` as your host. Change the title, canvas
   description and `input` mapping. Remove image entries you don't need.
2. Replace `model.ts` and `game.ts` with your state, message union, `init`
   and `update`. Use `Tick` for simulation, messages for decisions, Effects
   for work outside the simulation. Keep `resize` if you want a resizable
   world. You can drop `save` and `best` for a game without scores.
3. Return entities in `view.ts`. A single circle and a background are enough
   for a first scene. For a smaller starting point, the [ball example](../../README.md#one-game-two-hosts)
   shows a complete game and host without any sprites or services.
4. Add a headless test in `test/`, then run `pnpm check`. To bundle your copy,
   use `pnpm exec vp build examples/my-game --base ./`. If you change Spork
   itself, rebuild with `pnpm build` before restarting the dev server: the
   examples import the package, not `src/`.
