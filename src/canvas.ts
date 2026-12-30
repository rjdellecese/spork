import { Effect, Record, Schema } from "effect";
import { identity, type Entity, type Scene, type Size } from "./index";

export class BrowserError extends Schema.TaggedError<
  BrowserError,
  { readonly brand: unique symbol }
>()("BrowserError", {
  stage: Schema.Literals(["canvas", "asset", "render"]),
  detail: Schema.String,
}) {}

const load = ([name, url]: readonly [string, string]) =>
  Effect.callback<readonly [string, HTMLImageElement], BrowserError>((resume) => {
    const image = new Image();
    const detach = () => {
      image.onload = null;
      image.onerror = null;
    };
    image.onload = () => {
      detach();
      resume(Effect.succeed([name, image] as const));
    };
    image.onerror = () => {
      detach();
      resume(
        Effect.fail(BrowserError.make({ stage: "asset", detail: `Cannot load image: ${name}` })),
      );
    };
    image.src = url;
    return Effect.sync(() => {
      detach();
      image.removeAttribute("src");
    });
  });

const draw = (
  ctx: CanvasRenderingContext2D,
  images: ReadonlyMap<string, HTMLImageElement>,
  entities: ReadonlyArray<Entity>,
) => {
  for (const e of entities) {
    ctx.save();
    try {
      ctx.translate(e.x, e.y);
      if (e.rotation !== undefined) ctx.rotate(e.rotation);
      if (e.scale !== undefined) ctx.scale(e.scale.x, e.scale.y);
      if (e.opacity !== undefined) ctx.globalAlpha *= e.opacity;
      if (e._tag === "Group") {
        draw(ctx, images, e.children);
        continue;
      }
      if (e._tag === "Sprite") {
        const image = images.get(e.image);
        if (image === undefined)
          throw BrowserError.make({ stage: "render", detail: `Unknown image: ${e.image}` });
        const s = e.source;
        if (s === undefined) ctx.drawImage(image, 0, 0, e.width, e.height);
        else ctx.drawImage(image, s.x, s.y, s.width, s.height, 0, 0, e.width, e.height);
        continue;
      }
      if (e.fill !== undefined) ctx.fillStyle = e.fill;
      if (e.stroke !== undefined) ctx.strokeStyle = e.stroke;
      if (e.lineWidth !== undefined) ctx.lineWidth = e.lineWidth;
      if (e._tag === "Text") {
        ctx.font = e.font;
        ctx.textAlign = e.align ?? "left";
        ctx.textBaseline = e.baseline ?? "alphabetic";
        if (e.stroke !== undefined) ctx.strokeText(e.text, 0, 0);
        if (e.fill !== undefined) ctx.fillText(e.text, 0, 0);
        continue;
      }
      ctx.beginPath();
      switch (e._tag) {
        case "Circle":
          ctx.arc(0, 0, e.radius, 0, 2 * Math.PI);
          break;
        case "Rect":
          if (e.corner === undefined) ctx.rect(0, 0, e.width, e.height);
          else ctx.roundRect(0, 0, e.width, e.height, e.corner);
          break;
        case "Path":
          for (const p of e.points) ctx.lineTo(p.x, p.y);
          if (e.closed === true) ctx.closePath();
          break;
      }
      if (e.fill !== undefined) ctx.fill();
      if (e.stroke !== undefined) ctx.stroke();
    } finally {
      ctx.restore();
    }
  }
};

export interface CanvasOptions {
  readonly canvas: HTMLCanvasElement;
  readonly viewport?: Size;
  readonly images?: Readonly<Record<string, string>>;
  readonly smoothing?: boolean;
}

export const renderer = Effect.fn("Spork.renderer")(function* (options: CanvasOptions) {
  const { canvas, viewport = canvas } = options;
  const ctx = yield* Effect.try({
    try: () => canvas.getContext("2d"),
    catch: (cause) => BrowserError.make({ stage: "canvas", detail: String(cause) }),
  });
  if (ctx === null || !(viewport.width > 0 && viewport.height > 0)) {
    return yield* BrowserError.make({
      stage: "canvas",
      detail: "Expected a 2D canvas and positive viewport",
    });
  }
  const loaded = yield* Effect.forEach(Record.toEntries(options.images ?? {}), load, {
    concurrency: 8,
  });
  const images = new Map(loaded);
  let camera = identity;
  const render = (scene: Scene) =>
    Effect.try({
      try: () => {
        camera = scene.camera ?? identity;
        if (!(camera.zoom > 0)) throw new RangeError("Expected positive camera zoom");
        const { width, height } = viewport;
        ctx.save();
        try {
          ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
          ctx.imageSmoothingEnabled = options.smoothing ?? true;
          ctx.clearRect(0, 0, width, height);
          if (scene.background !== undefined) {
            ctx.fillStyle = scene.background;
            ctx.fillRect(0, 0, width, height);
          }
          ctx.save();
          try {
            ctx.scale(camera.zoom, camera.zoom);
            ctx.translate(-camera.x, -camera.y);
            draw(ctx, images, scene.world);
          } finally {
            ctx.restore();
          }
          if (scene.hud !== undefined) draw(ctx, images, scene.hud);
        } finally {
          ctx.restore();
        }
      },
      catch: (cause) =>
        Schema.is(BrowserError)(cause)
          ? cause
          : BrowserError.make({ stage: "render", detail: String(cause) }),
    });
  return { render, camera: () => camera };
});
