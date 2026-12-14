import type { WorkshopAgentId } from "../../../_lib/workshop";

/**
 * Shared scene contract. Every scene file reads positions and colours from here.
 * Units are metres-ish. The floor is the XZ plane at y = 0, +Z points at the camera.
 */

/** The landing/QR palette from app/globals.css. Scene materials use only these. */
export const PALETTE = {
  paper: "#f4f2ef",
  snow: "#ffffff",
  red: "#c8102e",
  redDeep: "#8e0b20",
  ink: "#111111",
  line: "#e4e1dd"
} as const;

/** Warm bulb glow for string lights only. Kept close to snow so the palette stays intact. */
export const BULB_WARM = "#fff4e0";

export type Vec3 = [number, number, number];

export type BotState = "idle" | "walk" | "work" | "handoff" | "return" | "celebrate";

export interface Station {
  id: WorkshopAgentId;
  /** Human name of the station, shown in a11y text only. */
  label: string;
  /** Centre of the station prop on the floor. */
  position: Vec3;
  /** Where the bot stands while working, on the floor. */
  workSpot: Vec3;
  /** Y rotation the bot faces while working (radians). 0 faces +Z (camera). */
  facing: number;
}

export const STATIONS: Record<WorkshopAgentId, Station> = {
  santa: {
    id: "santa",
    label: "Santa's desk",
    position: [-5.0, 0, -1.2],
    workSpot: [-5.0, 0, -0.1],
    facing: Math.PI
  },
  interviewer: {
    id: "interviewer",
    label: "Interview booth",
    position: [-2.6, 0, -3.1],
    workSpot: [-2.6, 0, -2.0],
    facing: Math.PI
  },
  giftscout: {
    id: "giftscout",
    label: "Gift Scout's shelf",
    position: [0.6, 0, -3.7],
    workSpot: [0.6, 0, -2.6],
    facing: Math.PI
  },
  matchmaker: {
    id: "matchmaker",
    label: "Matchmaker's hat draw",
    position: [3.4, 0, -2.7],
    workSpot: [3.4, 0, -1.6],
    facing: Math.PI
  },
  treasurer: {
    id: "treasurer",
    label: "Treasurer's till",
    position: [5.4, 0, -0.8],
    workSpot: [5.4, 0, 0.3],
    facing: Math.PI
  }
};

export const STATION_ORDER: WorkshopAgentId[] = ["santa", "interviewer", "giftscout", "matchmaker", "treasurer"];

/** The Christmas tree. Bots route around a circle of TREE_RADIUS at this point. */
export const TREE_POSITION: Vec3 = [-0.55, 0, -1.8];
// Logical footprint radius: the Tree group renders at scale 0.68, so the
// collision/routing radius is the authored 1.3 scaled down to match.
export const TREE_RADIUS = 1.3 * 0.68;

/** The giant phone Santa uses to open the group chat. */
export const PHONE_POSITION: Vec3 = [-5.6, 0, 2.2];
/** Where Santa stands while using the phone. */
export const PHONE_SPOT: Vec3 = [-4.6, 0, 2.4];
/** Height of the phone screen centre, for players flying into the chat. */
export const PHONE_SCREEN: Vec3 = [-5.6, 1.9, 2.35];

/** Lobby row where player snow globes float, front centre. */
export const LOBBY_CENTER: Vec3 = [0.6, 0, 2.6];
export const LOBBY_SPACING = 1.05;

/** Poll board near the Treasurer. */
export const POLL_POSITION: Vec3 = [-2.4, 0, 3.0];

/** Snow volume. Flakes wrap inside this box. */
export const SNOW_BOUNDS = { minX: -9, maxX: 9, minY: 0, maxY: 7, minZ: -6.5, maxZ: 5.5 };

/**
 * Flat tops where snow settles lightly. y is the top height.
 * Environment owns the geometry; keep these in step with the props it builds.
 */
export interface Surface {
  center: Vec3;
  size: [number, number];
}

export const SURFACES: Surface[] = [
  // Santa's desk, right half (lamp and books sit on the left).
  { center: [-4.7, 1.02, -1.2], size: [1.0, 0.6] },
  // Interview counter top.
  { center: [-2.6, 1.0, -2.65], size: [1.6, 0.5] },
  // Gift shelf top.
  { center: [0.6, 2.32, -3.7], size: [3.0, 0.6] },
  // Matchmaker's draw table (the hat sits in the middle).
  { center: [3.4, 0.9, -2.7], size: [1.1, 0.6] },
  // Treasurer's counter, left of the register.
  { center: [5.1, 1.0, -0.45], size: [0.8, 0.5] },
  { center: [-5.6, 3.2, 2.2], size: [1.3, 0.3] }
];

/**
 * Default camera framing. CameraRig eases around this. Both sit 1.8 to the right of the scene
 * centre so the workshop clears the floating side card on the right of wide screens.
 */
export const CAMERA_HOME: Vec3 = [0.9, 3.4, 8.4];
export const CAMERA_TARGET: Vec3 = [0.9, 1.45, -1.6];
export const CAMERA_FOV = 40;

export function toVec(value: Vec3): { x: number; y: number; z: number } {
  return { x: value[0], y: value[1], z: value[2] };
}
