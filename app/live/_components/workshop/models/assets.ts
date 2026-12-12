/**
 * Workshop model files in public/models, built by scripts/models (see public/models/CREDITS.md).
 * Draco-compressed with a self-hosted decoder in public/draco, so nothing loads from a CDN.
 */
export const DRACO_PATH = "/draco/";
export const PROPS_URL = "/models/workshop-props.glb";
export const ROBOT_URL = "/models/robot.glb";
export const HDRI_URL = "/models/studio_small_09_512.hdr";

/** Prop names in workshop-props.glb. Each is one object at the origin, Kenney units (about 1 = 1 m for holiday props). */
export const PROP_NAMES = [
  "tree",
  "pineA",
  "pineB",
  "presentACube",
  "presentARect",
  "presentARound",
  "presentBCube",
  "presentBRect",
  "presentBRound",
  "candyCane",
  "lightsRed",
  "lightsColored",
  "lantern",
  "wreath",
  "snowFlatLarge",
  "snowFlat",
  "snowPile",
  "rocksSmall",
  "sled",
  "snowman",
  "nutcracker",
  "bench",
  "reindeer",
  "desk",
  "chairDesk",
  "laptop",
  "lamp",
  "bookcase",
  "books",
  "counter",
  "counterEnd",
  "tableRound",
  "cabinet",
  "screen",
  "radio",
  "box",
  "rug",
  "phone",
  "topHat",
  "santaHat"
] as const;

export type PropName = (typeof PROP_NAMES)[number];
