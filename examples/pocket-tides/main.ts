import { Effect, Stream } from "effect";
import { mount, type Input } from "spork/browser";
import { game, type Message } from "./game";

const canvas = document.querySelector("canvas")!;
const resize = () => {
  const ratio = canvas.clientWidth / canvas.clientHeight;
  canvas.width = Math.max(236, 2 * Math.round(144 * ratio));
  canvas.height = Math.max(288, Math.round(236 / ratio));
  return { width: canvas.width, height: canvas.height };
};

const input = (event: Input): Message | undefined => {
  if (event._tag === "Blur") return "Blur";
  if (event._tag === "Pointer") {
    if (event.phase === "down") return { _tag: "Tap", at: event.world };
    if (event.phase === "move") return { _tag: "Aim", at: event.world };
    return;
  }
  if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
    return { _tag: "Turn", direction: event.down ? (event.code === "ArrowLeft" ? -1 : 1) : 0 };
  }
  if (!event.down) return;
  switch (event.code) {
    case "Space":
    case "Enter":
      return "Cast";
    case "Escape":
    case "KeyP":
      return "Pause";
    case "KeyR":
      return "Restart";
    case "KeyM":
      return "Mute";
  }
};

const record = (score: number) =>
  Effect.sync(() => {
    try {
      const high = Number(localStorage.getItem("pocket-tides"));
      const best = Number.isSafeInteger(high) ? Math.max(score, high) : score;
      if (score > 0) localStorage.setItem("pocket-tides", String(best));
      return best;
    } catch {
      return score;
    }
  });

const images = {
  sunset: new URL("./art/sunset.png", import.meta.url).href,
  water: new URL("./art/water.png", import.meta.url).href,
  reef: new URL("./art/reef.png", import.meta.url).href,
  skiff: new URL("./art/skiff.png", import.meta.url).href,
  catch: new URL("./art/catch.png", import.meta.url).href,
  letters: new URL("./art/letters.png", import.meta.url).href,
  logo: new URL("./art/logo.png", import.meta.url).href,
  buttons: new URL("./art/buttons.png", import.meta.url).href,
  icons: new URL("./art/icons.png", import.meta.url).href,
};

const start = Effect.gen(function* () {
  const program = game({
    size: resize(),
    best: yield* record(0),
    save: record,
    resize: Stream.map(Stream.fromEventListener(window, "resize"), resize),
  });
  canvas.focus();
  return yield* mount(program, {
    canvas,
    input,
    images,
    smoothing: false,
    preventDefault: ["Space", "ArrowLeft", "ArrowRight"],
  });
});

Effect.runFork(
  start.pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        canvas.replaceWith(`Couldn't start Pocket Tides: ${error.detail}`);
      }),
    ),
  ),
);
