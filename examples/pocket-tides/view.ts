import { Array, Number, Option, String } from "effect";
import { add, scale, type Box, type Entity, type Scene } from "spork";
import { duration, heading, layout, points, target, tip, type Kind, type Model } from "./model";

const sprite = (
  image: string,
  x: number,
  y: number,
  width: number,
  height: number,
  source?: Box,
): Entity => ({
  _tag: "Sprite",
  image,
  x: Math.round(x),
  y: Math.round(y),
  width,
  height,
  ...(source && { source }),
});
const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  corner = 0,
): Entity => ({ _tag: "Rect", x: Math.round(x), y: Math.round(y), width, height, corner, fill });
const group = (x: number, y: number, children: ReadonlyArray<Entity>, zoom = 1): Entity => ({
  _tag: "Group",
  x: Math.round(x),
  y: Math.round(y),
  children,
  scale: { x: zoom, y: zoom },
});

const text = (value: string, x: number, y: number, color = 0, zoom = 1) =>
  group(
    x,
    y,
    Array.makeBy(value.length, (i) =>
      sprite("letters", 7 * i - Math.floor(value.length * 3.5), 0, 8, 12, {
        x: (Option.getOrThrow(String.charCodeAt(value, i)) - 32) * 8,
        y: 12 * color,
        width: 8,
        height: 12,
      }),
    ),
    zoom,
  );

const sparkle = (x: number, y: number, k: number) =>
  group(x, y, [
    rect(-1, -k, 3, k * 2 + 1, "#fff6ad"),
    rect(-k, -1, k * 2 + 1, 3, "#fff6ad"),
    rect(-1, -1, 3, 3, "#ffffff"),
  ]);

const tiles = { minnow: 0, clown: 1, angel: 2, puffer: 3 };
const fish = (kind: Kind, x: number, y: number, flip = false): Entity => ({
  _tag: "Group",
  x: Math.round(x),
  y: Math.round(y),
  scale: { x: flip ? -1 : 1, y: 1 },
  children: [
    sprite("catch", -13, -[7, 8, 10, 10][tiles[kind]]!, 26, 25, {
      x: tiles[kind] * 26,
      y: 0,
      width: 26,
      height: 25,
    }),
  ],
});

const lagoon = ({ size: { width, height }, time }: Model): ReadonlyArray<Entity> => {
  const bob = Math.round(Math.sin(time * 2) * 1.4);
  return [
    sprite("sunset", -320, 0, 640, 100),
    sprite("water", -320, 100, 640, height - 100),
    sprite("reef", -320, height - 128, 640, 128),
    ...Array.makeBy(24, (i) => {
      const x = ((i * 139) % width) - width / 2 + Math.sin(time * 1.7 + i) * 3;
      const y = height - ((43 * i + time * (9 + (i % 4))) % (height - 107));
      return {
        _tag: "Circle",
        x: Math.round(x),
        y: Math.round(y),
        radius: (i % 3) + 0.5,
        stroke: "#bfffee70",
      } as const;
    }),
    ...Array.makeBy(17, (i) =>
      rect(
        ((i * 67 + time * 6) % width) - width / 2,
        82 + ((i * 11) % 17),
        (i % 7) + 2,
        1,
        "#fff9be",
      ),
    ),
    sprite("skiff", -84, 40 + bob, 100, 64),
    rect(12, 59 + bob, 1, 44 - bob, "#322241"),
    rect(13, 59 + bob, 1, 44 - bob, "#fff4c4"),
    ...Array.makeBy(6, (i) =>
      rect(-79 + i * 16 + Math.sin(time + i) * 4, 98 + (i % 3) + bob, 9, 1, "#fffdcc"),
    ),
    rect(9, 95, 7, 7, "#242045", 2),
    rect(10, 95, 5, 4, "#ff5353", 1),
    rect(10, 99, 5, 2, "#ffffce"),
  ];
};

const legend = (y: number) =>
  group(0, y, [
    fish("minnow", -91, 0),
    text("+1", -69, -5),
    fish("clown", -41, 0),
    text("+2", -18, -5),
    fish("angel", 11, 0),
    text("+3", 34, -5),
    fish("puffer", 64, 0),
    text("-3S", 91, -5, 3),
  ]);

const action = (model: Model): ReadonlyArray<Entity> => {
  const {
    hook,
    burst,
    size: { width, height },
  } = model;
  const guide = heading(model.angle);
  return [
    ...Array.map(model.school, (f) => fish(f.kind, f.x, f.y, f.speed < 0)),
    ...(model.line === "ready"
      ? Array.makeBy(24, (i) => {
          const p = add(tip, scale(guide, 12 + i * 10));
          return rect(p.x - 1, p.y - 1, 2, 2, "#fff9d4bb");
        })
      : [
          {
            _tag: "Path" as const,
            x: 0,
            y: 0,
            points: [tip, hook],
            stroke: "#fffede",
            lineWidth: 1.3,
          },
        ]),
    sprite("catch", hook.x - 7, hook.y - 5, 15, 15, { x: 0, y: 25, width: 15, height: 15 }),
    ...(model.catch !== undefined ? [fish(model.catch, hook.x, hook.y + 6)] : []),
    ...(burst !== undefined
      ? [
          ...Array.makeBy(9, (i) => {
            const p = add(burst, scale(heading(i * 0.7), 12 + burst.age * 45));
            const r = Math.ceil(2 - burst.age * 3);
            return rect(p.x, p.y, r, r, burst.kind === "puffer" ? "#ff817a" : "#ffed6d");
          }),
          text(
            burst.kind === "puffer" ? "-3S" : `+${points[burst.kind]}`,
            Number.clamp(burst.x, { minimum: -width / 2 + 23, maximum: width / 2 - 23 }),
            burst.y - 18 - burst.age * 35,
            burst.kind === "puffer" ? 3 : 1,
            2,
          ),
        ]
      : []),
    ...(model.left > duration - 5 && model.score === 0
      ? [text("CAST AGAIN TO REEL IN", 0, height - 18)]
      : [legend(height - 14)]),
  ];
};

const menu = ({ mode, time, score, best, size }: Model): ReadonlyArray<Entity> => {
  const { width, height } = size;
  const y = layout(size).button.y;
  const center = Math.floor((100 + y) / 2);
  const wave = Math.sin(time * 2);
  const k = Math.min(1, (width - 10) / 247);
  const side = Math.min(width * 0.37, 163);
  const wide = width > 350;
  const over = mode === "finished";
  const paused = mode === "paused";
  return [
    ...(wide
      ? [
          fish("clown", -side + 7 * wave, y - 10),
          fish("angel", side + 4 * wave, y - 1, true),
          fish("minnow", side - 22 + wave * 7, y + 19, true),
          fish("minnow", -side + 24 + wave * 6, y - 29),
        ]
      : [fish("clown", -side + 4 * wave, y + 15), fish("angel", side + 4 * wave, y + 15, true)]),
    ...(!over && !paused
      ? [
          sprite(
            "logo",
            (-247 * k) / 2,
            center - 36 + wave,
            Math.round(247 * k),
            Math.round(43 * k),
          ),
          ...(width > 287
            ? [
                sparkle(-133, center - 15, 4 + Math.round(wave)),
                sparkle(132, center - 23, 4 - Math.round(wave)),
              ]
            : []),
          text("CATCH FISH. DODGE PUFFERS!", 0, center + 13),
          ...(height >= 440 ? [legend(center + 51)] : []),
        ]
      : [
          text(
            paused ? "PAUSED" : score >= target ? "GOAL MET!" : "TIME'S UP",
            0,
            center - 30,
            1,
            2,
          ),
          text(`SCORE ${score} / ${target}   BEST ${Math.max(score, best)}`, 0, center + 3),
        ]),
    sprite("buttons", -54, y, 108, 30, {
      x: 0,
      y: paused ? 30 : over ? 60 : 0,
      width: 108,
      height: 30,
    }),
    ...(paused
      ? [rect(-50, y + 34, 100, 23, "#141936", 4), text("RESTART  /  R", 0, y + 40)]
      : [
          text("TAP TO CAST  *  < > + SPACE", 0, y + 36),
          text(`${target} POINTS IN ${duration} SECONDS`, 0, y + (height >= 357 ? 65 : 54), 1),
          ...(!over && best > 0 ? [text(`BEST ${best}`, 0, height - 19, 1)] : []),
        ]),
  ];
};

const icon = (index: number, box: Box) =>
  sprite("icons", box.x + 1, box.y + 1, 24, 24, { x: index * 24, y: 0, width: 24, height: 24 });

export const view = (model: Model): Scene => {
  const { size, score, mode, left } = model;
  const { pause, sound } = layout(size);
  const playing = mode === "playing";
  return {
    camera: { x: -size.width / 2, y: 0, zoom: 1 },
    world: [...lagoon(model), ...(playing ? action(model) : menu(model))],
    hud: [
      icon(model.muted ? 2 : 1, sound),
      ...(playing || mode === "paused" ? [icon(playing ? 0 : 3, pause)] : []),
      ...(playing
        ? [
            rect(9, 10, 81, 24, "#171534", 5),
            fish("minnow", 24, 22),
            text(`${score}/${target}`, 61, 16, score >= target ? 1 : 0),
            rect(size.width / 2 - 22, 10, 44, 24, "#171534", 5),
            text(`${Math.ceil(left)}S`, size.width / 2, 16, left <= 10 ? 3 : 1),
          ]
        : []),
    ],
  };
};
