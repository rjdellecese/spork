import { pipe } from "effect";
import { expect, it } from "vite-plus/test";
import {
  add,
  centerOn,
  contact,
  contains,
  normalize,
  scale,
  toScreen,
  toWorld,
} from "../src/index";

const box = { x: 10, y: 10, width: 30, height: 20 };

it("inverts a zoomed camera and supports pipeable vector operations", () => {
  const player = { x: -50, y: 90 };
  const camera = centerOn(player, { width: 300, height: 200, zoom: 2 });
  expect(toScreen(camera, player)).toEqual({ x: 150, y: 100 });
  expect(toWorld(camera, { x: 130, y: 120 })).toEqual({ x: -60, y: 100 });
  expect(pipe({ x: 3, y: 4 }, normalize, scale(5), add(player))).toEqual({ x: -47, y: 94 });
  expect(normalize({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
});

it("separates boxes by the shortest displacement, including containment", () => {
  expect(contact(box, { x: 12, y: 11, width: 5, height: 3 })).toEqual({
    normal: { x: 0, y: 1 },
    depth: 4,
  });
  expect(contact({ ...box, x: 40 }, box)).toEqual({ normal: { x: 1, y: 0 }, depth: 0 });
  expect(contact(box, { ...box, y: -11 })).toBeUndefined();
  expect(contains(box, { x: 40, y: 30 })).toBe(true);
});

it("uses radial normals at corners and face normals inside a box", () => {
  const ball = { x: 7, y: 6, radius: 6 };
  expect(contact(ball, box)?.depth).toBe(1);
  expect(contact(ball, box)?.normal.x).toBeCloseTo(-0.6);
  expect(contact(box, ball)?.normal.y).toBeCloseTo(0.8);
  expect(contact({ ...ball, radius: 4 }, box)).toBeUndefined();
  expect(contact({ ...ball, x: 11, y: 20 }, box)).toEqual({ normal: { x: -1, y: 0 }, depth: 7 });
  expect(contact(ball, ball)).toEqual({ normal: { x: 1, y: 0 }, depth: 12 });
  expect(contact(ball, { ...ball, y: 16 })).toEqual({ normal: { x: 0, y: -1 }, depth: 2 });
  expect(contains(ball, { x: 12, y: 11 })).toBe(false);
});
