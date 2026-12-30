import { Deferred, Effect, Fiber } from "effect";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { mount, type Input } from "../src/browser";
import { make } from "../src/index";

afterEach(() => vi.unstubAllGlobals());

const surface = () => {
  const context = {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
  };
  const target = Object.assign(new EventTarget(), {
    width: 640,
    height: 400,
    style: { touchAction: "pan-y" },
    getContext: () => context,
    getAttribute: () => null,
    removeAttribute: vi.fn(),
    getBoundingClientRect: () => ({ left: 20, top: 10, width: 160, height: 100 }),
    focus: vi.fn(),
    hasPointerCapture: () => false,
  });
  const window = new EventTarget();
  vi.stubGlobal("window", window);
  return { target, context, canvas: target as unknown as HTMLCanvasElement, window };
};

it("maps input through the last rendered camera, suppresses repeats and disposes on interruption", () =>
  Effect.gen(function* () {
    const { target, canvas, window, context } = surface();
    const next = yield* Deferred.make<FrameRequestCallback>();
    const second = yield* Deferred.make<FrameRequestCallback>();
    const rendered = yield* Deferred.make<void>();
    let request = 0;
    const cancel = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      request++;
      if (request === 1) Deferred.doneUnsafe(next, Effect.succeed(callback));
      if (request === 2) Deferred.doneUnsafe(second, Effect.succeed(callback));
      if (request === 3) Deferred.doneUnsafe(rendered, Effect.void);
      return request;
    });
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const inputs: Array<Input> = [];
    const game = make<number, Input>({
      init: () => 0,
      update: (model) => ({ model }),
      view: () => ({ world: [], camera: { x: 10, y: -5, zoom: 2 } }),
    });
    const fiber = yield* Effect.forkChild(
      mount(game, {
        canvas,
        viewport: { width: 320, height: 200 },
        preventDefault: ["Space"],
        input: (event) => {
          inputs.push(event);
          return event;
        },
      }),
    );
    const frame = yield* Deferred.await(next);
    frame(0);
    const tick = yield* Deferred.await(second);
    const key = () => Object.assign(new Event("keydown", { cancelable: true }), { code: "Space" });
    expect(target.dispatchEvent(key())).toBe(false);
    target.dispatchEvent(key());
    target.dispatchEvent(
      Object.assign(new Event("pointerdown"), {
        clientX: 100,
        clientY: 60,
        pointerId: 1,
        buttons: 1,
        button: 0,
      }),
    );
    window.dispatchEvent(new Event("blur"));
    tick(20);
    yield* Deferred.await(rendered);
    expect(context.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
    expect(inputs).toEqual([
      { _tag: "Key", down: true, code: "Space" },
      {
        _tag: "Pointer",
        phase: "down",
        id: 1,
        screen: { x: 160, y: 100 },
        world: { x: 90, y: 45 },
        buttons: 1,
        button: 0,
      },
      { _tag: "Blur" },
    ]);
    yield* Fiber.interrupt(fiber);
    expect(target.dispatchEvent(key())).toBe(true);
    expect(cancel).toHaveBeenCalledWith(3);
    expect(target.style.touchAction).toBe("pan-y");
    expect(target.removeAttribute).toHaveBeenCalledWith("tabindex");
  }).pipe(Effect.runPromise));

it("returns typed render failures without leaking transform state or handlers", () =>
  Effect.gen(function* () {
    const { target, canvas, context } = surface();
    const broken = make<number, never>({
      init: () => 0,
      update: (model) => ({ model }),
      view: () => ({
        world: [{ _tag: "Sprite", x: 2, y: 3, image: "missing", width: 8, height: 8 }],
      }),
    });
    const error = yield* Effect.flip(mount(broken, { canvas }));
    expect(error).toMatchObject({
      _tag: "BrowserError",
      stage: "render",
      detail: "Unknown image: missing",
    });
    expect(context.save.mock.calls.length).toBe(3);
    expect(context.restore.mock.calls.length).toBe(3);
    expect(target.style.touchAction).toBe("pan-y");
  }).pipe(Effect.runPromise));

it("aborts pending image loads before input starts", () =>
  Effect.gen(function* () {
    const { canvas, target } = surface();
    const loading = yield* Deferred.make<void>();
    const remove = vi.fn();
    class Image {
      set src(_url: string) {
        Deferred.doneUnsafe(loading, Effect.void);
      }
      removeAttribute = remove;
    }
    vi.stubGlobal("Image", Image);
    const game = make<number, never>({ init: () => 0, update: (model) => ({ model }) });
    const fiber = yield* Effect.forkChild(mount(game, { canvas, images: { tiles: "tiles.png" } }));
    yield* Deferred.await(loading);
    yield* Fiber.interrupt(fiber);
    expect(remove).toHaveBeenCalledWith("src");
    expect(target.removeAttribute).not.toHaveBeenCalled();
  }).pipe(Effect.runPromise));
