import type { Point, Size } from "spork";

export const duration = 45;
export const target = 30;
export const tip = { x: 12, y: 105 };
export const points = { minnow: 1, clown: 2, angel: 3, puffer: 0 };
export type Kind = keyof typeof points;
export interface Fish extends Point {
  readonly kind: Kind;
  readonly speed: number;
  readonly lane: number;
}

export interface Model {
  readonly mode: "title" | "playing" | "paused" | "finished";
  readonly size: Size;
  readonly time: number;
  readonly left: number;
  readonly score: number;
  readonly best: number;
  readonly muted: boolean;
  readonly school: ReadonlyArray<Fish>;
  readonly angle: number;
  readonly direction: Point;
  readonly turn: number;
  readonly hook: Point;
  readonly line: "ready" | "casting" | "reeling";
  readonly catch: Kind | undefined;
  readonly burst: (Point & { readonly kind: Kind; readonly age: number }) | undefined;
}

export const layout = ({ width, height }: Size) => ({
  sound: { x: width - 34, y: 9, width: 26, height: 26 },
  pause: { x: width - 65, y: 9, width: 26, height: 26 },
  button: { x: width / 2 - 54, y: Math.round(101 + (height - 100) * 0.48), width: 108, height: 30 },
});

export const heading = (angle: number) => ({ x: Math.sin(angle), y: Math.cos(angle) });
