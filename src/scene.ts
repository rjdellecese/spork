import type { Box, Camera, Point, Size } from "./geometry";

interface Paint {
  readonly fill?: string;
  readonly stroke?: string;
  readonly lineWidth?: number;
}

/** Each entity establishes a local origin. Children inherit its transform and opacity. */
export type Entity = Point & {
  readonly rotation?: number;
  readonly scale?: Point;
  readonly opacity?: number;
} & (
    | ({ readonly _tag: "Rect"; readonly corner?: number } & Size & Paint)
    | ({ readonly _tag: "Circle"; readonly radius: number } & Paint)
    | ({
        readonly _tag: "Path";
        readonly points: ReadonlyArray<Point>;
        readonly closed?: boolean;
      } & Paint)
    | ({
        readonly _tag: "Text";
        readonly text: string;
        readonly font: string;
        readonly align?: "left" | "center" | "right";
        readonly baseline?: "top" | "middle" | "alphabetic" | "bottom";
      } & Paint)
    | ({ readonly _tag: "Sprite"; readonly image: string; readonly source?: Box } & Size)
    | { readonly _tag: "Group"; readonly children: ReadonlyArray<Entity> }
  );

export interface Scene {
  readonly background?: string;
  readonly camera?: Camera;
  readonly world: ReadonlyArray<Entity>;
  readonly hud?: ReadonlyArray<Entity>;
}

export interface Tone {
  readonly frequency: number;
  readonly endFrequency?: number;
  readonly duration: number;
  readonly volume?: number;
  readonly wave?: "sine" | "square" | "triangle" | "sawtooth";
}
