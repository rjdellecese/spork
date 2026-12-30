import { Function, Number } from "effect";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Box extends Point, Size {}

export interface Circle extends Point {
  readonly radius: number;
}

export interface Contact {
  readonly normal: Point;
  readonly depth: number;
}

const binary = <A, B, C>(
  f: (self: A, b: B) => C,
): {
  (b: B): (self: A) => C;
  (self: A, b: B): C;
} => Function.dual(2, f);

export const add = binary((a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y }));
export const subtract = binary((a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y }));
export const scale = binary((p: Point, n: number): Point => ({ x: p.x * n, y: p.y * n }));
export const length = (p: Point) => Math.hypot(p.x, p.y);
export const normalize = (p: Point): Point => {
  const size = length(p);
  return size === 0 ? { x: 0, y: 0 } : scale(p, 1 / size);
};

export const contains = binary((shape: Box | Circle, p: Point) =>
  "radius" in shape
    ? length(subtract(shape, p)) <= shape.radius
    : Number.between(p.x, { minimum: shape.x, maximum: shape.x + shape.width }) &&
      Number.between(p.y, { minimum: shape.y, maximum: shape.y + shape.height }),
);

const axial = (left: number, right: number, top: number, bottom: number): Contact | undefined => {
  const depth = Math.min(left, right, top, bottom);
  if (depth < 0) return undefined;
  if (depth === left) return { normal: { x: -1, y: 0 }, depth };
  if (depth === right) return { normal: { x: 1, y: 0 }, depth };
  return { normal: { x: 0, y: depth === top ? -1 : 1 }, depth };
};

const radial = (delta: Point, radius: number): Contact | undefined => {
  const distance = length(delta);
  if (distance > radius) return undefined;
  return {
    normal: distance === 0 ? { x: 1, y: 0 } : scale(delta, 1 / distance),
    depth: radius - distance,
  };
};

const circleBox = (a: Circle, b: Box) => {
  const right = b.x + b.width;
  const bottom = b.y + b.height;
  if (contains(b, a)) {
    return axial(
      a.x - b.x + a.radius,
      right - a.x + a.radius,
      a.y - b.y + a.radius,
      bottom - a.y + a.radius,
    );
  }
  const closest = {
    x: Number.clamp(a.x, { minimum: b.x, maximum: right }),
    y: Number.clamp(a.y, { minimum: b.y, maximum: bottom }),
  };
  return radial(subtract(a, closest), a.radius);
};

/** Move the first shape by normal × depth to separate it from the second. Touching counts. */
export const contact = binary((a: Box | Circle, b: Box | Circle): Contact | undefined => {
  if ("radius" in a) {
    return "radius" in b ? radial(subtract(a, b), a.radius + b.radius) : circleBox(a, b);
  }
  if ("radius" in b) {
    const hit = circleBox(b, a);
    return hit && { normal: scale(hit.normal, -1), depth: hit.depth };
  }
  return axial(
    a.x + a.width - b.x,
    b.x + b.width - a.x,
    a.y + a.height - b.y,
    b.y + b.height - a.y,
  );
});

/** Top-left world point and positive magnification, in logical screen units. */
export interface Camera extends Point {
  readonly zoom: number;
}

export const identity: Camera = { x: 0, y: 0, zoom: 1 };
export const centerOn = binary(
  (point: Point, { width, height, zoom = 1 }: Size & { readonly zoom?: number }): Camera => ({
    x: point.x - width / (2 * zoom),
    y: point.y - height / (2 * zoom),
    zoom,
  }),
);
export const toScreen = binary((camera: Camera, point: Point) =>
  scale(subtract(point, camera), camera.zoom),
);
export const toWorld = binary((camera: Camera, point: Point) =>
  add(camera, scale(point, 1 / camera.zoom)),
);
