import { Effect } from "effect";
import { toWorld, type Camera, type Point } from "./geometry";
import type { CanvasOptions } from "./canvas";

export interface PointerInput {
  readonly _tag: "Pointer";
  readonly phase: "down" | "move" | "up" | "cancel";
  readonly id: number;
  readonly button: number;
  readonly buttons: number;
  readonly screen: Point;
  readonly world: Point;
}

export type Input =
  | { readonly _tag: "Key"; readonly code: string; readonly down: boolean }
  | PointerInput
  | { readonly _tag: "Blur" };

export interface Controls<Message> extends CanvasOptions {
  readonly input?: (event: Input) => Message | undefined;
  readonly preventDefault?: ReadonlyArray<string>;
}

const listen = <Message>(
  { canvas, viewport = canvas, input, preventDefault }: Controls<Message>,
  camera: () => Camera,
  unlock: () => void,
) => {
  const previousTabIndex = canvas.getAttribute("tabindex");
  const touchAction = canvas.style.touchAction;
  if (previousTabIndex === null) canvas.tabIndex = 0;
  canvas.style.touchAction = "none";
  const held = new Set<string>();
  const captured = new Set<number>();
  let events: Array<Input> = [];
  const keyboard = (event: KeyboardEvent) => {
    const down = event.type === "keydown";
    if (preventDefault?.includes(event.code) === true) event.preventDefault();
    if (held.has(event.code) === down) return;
    if (down) {
      unlock();
      held.add(event.code);
    } else held.delete(event.code);
    events.push({ _tag: "Key", code: event.code, down });
  };
  const pointer = (event: PointerEvent) => {
    const id = event.pointerId;
    let phase: PointerInput["phase"];
    switch (event.type) {
      case "pointerdown":
        phase = "down";
        unlock();
        canvas.focus({ preventScroll: true });
        captured.add(id);
        if (event.isTrusted) canvas.setPointerCapture(id);
        break;
      case "pointermove":
        phase = "move";
        break;
      default:
        if (!captured.delete(id)) return;
        phase = event.type === "pointerup" ? "up" : "cancel";
        if (phase === "up") unlock();
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const screen = {
      x: ((event.clientX - rect.left) * viewport.width) / rect.width,
      y: ((event.clientY - rect.top) * viewport.height) / rect.height,
    };
    events.push({
      _tag: "Pointer",
      phase,
      id,
      screen,
      world: toWorld(camera(), screen),
      button: event.button,
      buttons: event.buttons,
    });
  };
  const release = () => {
    held.clear();
    for (const id of captured) {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    captured.clear();
  };
  const blur = () => {
    release();
    events.push({ _tag: "Blur" });
  };
  const pointerEvents = [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const;
  for (const name of pointerEvents) canvas.addEventListener(name, pointer);
  canvas.addEventListener("keydown", keyboard);
  canvas.addEventListener("keyup", keyboard);
  canvas.addEventListener("blur", blur);
  window.addEventListener("blur", blur);
  return {
    read: () => {
      const messages: Array<Message> = [];
      for (const event of events) {
        const message = input?.(event);
        if (message !== undefined) messages.push(message);
      }
      events = [];
      return messages;
    },
    dispose: () => {
      for (const name of pointerEvents) canvas.removeEventListener(name, pointer);
      canvas.removeEventListener("keydown", keyboard);
      canvas.removeEventListener("keyup", keyboard);
      canvas.removeEventListener("blur", blur);
      window.removeEventListener("blur", blur);
      release();
      if (previousTabIndex === null) canvas.removeAttribute("tabindex");
      canvas.style.touchAction = touchAction;
    },
  };
};

export const controls = Effect.fn("Spork.controls")(function* <Message>(
  options: Controls<Message>,
  camera: () => Camera,
  unlock: () => void,
) {
  return yield* Effect.acquireRelease(
    Effect.sync(() => listen(options, camera, unlock)),
    (listeners) => Effect.sync(listeners.dispose),
  );
});
