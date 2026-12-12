// Builds the raw workshop GLBs from free CC0 / CC-BY sources, recoloured to the landing palette.
// Output goes to scripts/models/out/; `pnpm models` then runs gltfjsx --types --transform on it.
// Sources are downloaded by fetch.sh into scripts/models/src/ (not committed). See public/models/CREDITS.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, prune, transformPrimitive, unpartition } from "@gltf-transform/functions";
import { PNG } from "pngjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "src");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// Landing palette (app/globals.css) plus the small gold accent the brief allows.
const P = {
  red: [0xc8, 0x10, 0x2e],
  redDeep: [0x8e, 0x0b, 0x20],
  snow: [0xff, 0xff, 0xff],
  paper: [0xf4, 0xf2, 0xef],
  line: [0xe4, 0xe1, 0xdd],
  frost: [0xd6, 0xd2, 0xcc],
  grey: [0x6b, 0x6b, 0x6b],
  ink: [0x11, 0x11, 0x11],
  gold: [0xc9, 0xa2, 0x27]
};

function hsv([r, g, b]) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
const shade = (c, v, lo = 0.8, hi = 1.06) => c.map((x) => Math.max(0, Math.min(255, Math.round(x * (lo + (hi - lo) * v)))));

/** Maps any source colour to the palette by hue family, keeping a little of the original shading. */
function toPalette(rgb) {
  const { h, s, v } = hsv(rgb);
  if (s < 0.18) {
    if (v > 0.9) return P.snow;
    if (v > 0.7) return mix(P.line, P.paper, (v - 0.7) / 0.2);
    if (v > 0.35) return mix(P.grey, P.frost, (v - 0.35) / 0.35);
    return P.ink;
  }
  if (h >= 160 && h < 265) {
    // Blues: Kenney's snow shading and cool greys.
    if (v < 0.4) return P.ink;
    return v > 0.85 && s < 0.35 ? mix(P.paper, P.snow, (v - 0.85) / 0.15) : mix(P.frost, P.line, Math.min(1, v));
  }
  if (h >= 70 && h < 160) {
    // Greens become a white flocked tree with frost shading.
    return v > 0.6 ? mix(P.line, P.snow, (v - 0.6) / 0.4) : mix(P.frost, P.line, v / 0.6);
  }
  if (h >= 42 && h < 70) return shade(P.gold, v, 0.85, 1.08);
  if (h >= 22 && h < 42) {
    // Wood and tan: cream when pale, deep red lacquer when dark.
    if (v > 0.88 && s < 0.4) return P.paper;
    return v > 0.7 ? shade(P.red, v, 0.85, 1.0) : shade(P.redDeep, v, 0.85, 1.1);
  }
  // Reds, oranges, pinks, purples.
  return v > 0.72 ? shade(P.red, v, 0.9, 1.05) : shade(P.redDeep, v, 0.9, 1.15);
}

function recolourPng(buffer) {
  const png = PNG.sync.read(Buffer.from(buffer));
  for (let i = 0; i < png.data.length; i += 4) {
    const [r, g, b] = toPalette([png.data[i], png.data[i + 1], png.data[i + 2]]);
    png.data[i] = r;
    png.data[i + 1] = g;
    png.data[i + 2] = b;
  }
  return new Uint8Array(PNG.sync.write(png));
}

const lin = (c) => c.map((x) => {
  const s = x / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

/** Recolours a document in place: palette textures per pixel, flat materials per name or hue. */
function recolour(doc, overrides = {}) {
  for (const tex of doc.getRoot().listTextures()) {
    if (tex.getMimeType() === "image/png" && tex.getImage()) tex.setImage(recolourPng(tex.getImage()));
  }
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setMetallicFactor(0);
    mat.setRoughnessFactor(0.75);
    if (mat.getBaseColorTexture()) continue;
    const name = mat.getName();
    const f = mat.getBaseColorFactor();
    const linearToSrgb = (x) => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
    const srgb = [linearToSrgb(f[0]), linearToSrgb(f[1]), linearToSrgb(f[2])];
    const target = overrides[name] ?? toPalette(srgb);
    mat.setBaseColorFactor([...lin(target), f[3]]);
  }
}

/** One prop: a source file and the node name it gets in the merged document. */
const H = "holiday";
const F = "furniture";
const PROPS = [
  // Holiday Kit (Kenney, CC0)
  [H, "tree-decorated-snow", "tree"],
  [H, "tree-snow-a", "pineA"],
  [H, "tree-snow-b", "pineB"],
  [H, "present-a-cube", "presentACube"],
  [H, "present-a-rectangle", "presentARect"],
  [H, "present-a-round", "presentARound"],
  [H, "present-b-cube", "presentBCube"],
  [H, "present-b-rectangle", "presentBRect"],
  [H, "present-b-round", "presentBRound"],
  [H, "candy-cane-red", "candyCane"],
  [H, "lights-red", "lightsRed"],
  [H, "lights-colored", "lightsColored"],
  [H, "lantern", "lantern"],
  [H, "wreath-decorated", "wreath"],
  [H, "snow-flat-large", "snowFlatLarge"],
  [H, "snow-flat", "snowFlat"],
  [H, "snow-pile", "snowPile"],
  [H, "rocks-small", "rocksSmall"],
  [H, "sled", "sled"],
  [H, "snowman", "snowman"],
  [H, "nutcracker", "nutcracker"],
  [H, "bench", "bench"],
  [H, "reindeer", "reindeer"],
  // Furniture Kit (Kenney, CC0)
  [F, "desk", "desk", { wood: P.paper, metal: P.redDeep }],
  [F, "chairDesk", "chairDesk", { carpet: P.red, metalMedium: P.ink }],
  [F, "laptop", "laptop", { metalDark: P.ink, metal: P.line, metalMedium: P.grey }],
  [F, "lampRoundTable", "lamp", { metal: P.gold, lamp: P.snow }],
  [F, "bookcaseOpen", "bookcase", { wood: P.paper }],
  [F, "books", "books"],
  [F, "kitchenBar", "counter", { wood: P.paper, woodDark: P.red, metal: P.line }],
  [F, "kitchenBarEnd", "counterEnd", { wood: P.paper, woodDark: P.red, metal: P.line }],
  [F, "tableRound", "tableRound", { wood: P.redDeep }],
  [F, "kitchenCabinetDrawer", "cabinet", { wood: P.paper, woodDark: P.red, metal: P.gold }],
  [F, "computerScreen", "screen", { metalDark: P.ink, metal: P.line }],
  [F, "radio", "radio", { metalMedium: P.ink, wood: P.redDeep, metal: P.gold }],
  [F, "cardboardBoxClosed", "box"],
  [F, "rugRound", "rug"],
  // poly.pizza
  ["poly", "smartphone", "phone"],
  ["poly", "tophat", "topHat", { lambert3SG: P.ink, lambert2SG: P.red }],
  ["poly", "santahat", "santaHat", { mat8: P.red, mat21: P.snow, mat23: P.ink }]
];

const files = {
  [H]: (n) => path.join(src, "holiday-kit", "Models", "GLB format", `${n}.glb`),
  [F]: (n) => path.join(src, "furniture-kit", "Models", "GLTF format", `${n}.glb`),
  poly: (n) => path.join(src, `${n}.glb`)
};

async function buildProps() {
  const doc = new Document();
  doc.createBuffer();
  const scene = doc.createScene("props");
  for (const [kit, file, name, overrides] of PROPS) {
    const part = await io.read(files[kit](file));
    recolour(part, overrides);
    const before = new Set(doc.getRoot().listScenes());
    mergeDocuments(doc, part);
    const added = doc.getRoot().listScenes().filter((s) => !before.has(s));
    // Bake every mesh of the prop into one named mesh at the origin. gltfjsx --transform flattens
    // node hierarchies, but a single multi-primitive mesh survives it as one named object.
    const mesh = doc.createMesh(name);
    for (const s of added) {
      s.traverse((node) => {
        const m = node.getMesh();
        if (!m) return;
        const matrix = node.getWorldMatrix();
        for (const prim of m.listPrimitives()) {
          const copy = prim.clone();
          transformPrimitive(copy, matrix);
          mesh.addPrimitive(copy);
        }
      });
      for (const child of s.listChildren()) child.dispose();
      s.dispose();
    }
    scene.addChild(doc.createNode(name).setMesh(mesh));
  }
  doc.getRoot().setDefaultScene(scene);
  await doc.transform(unpartition(), dedup(), prune({ keepLeaves: true }));
  await io.write(path.join(out, "props.glb"), doc);
}

async function buildRobot() {
  const doc = await io.read(path.join(src, "RobotExpressive.glb"));
  // Main is tinted per agent at runtime, so bake it white here; Grey becomes frost, Black stays ink.
  recolour(doc, { Main: P.snow, Grey: P.frost, Black: P.ink });
  for (const mat of doc.getRoot().listMaterials()) mat.setRoughnessFactor(0.55);
  await io.write(path.join(out, "robot.glb"), doc);
}

await buildProps();
await buildRobot();
for (const f of fs.readdirSync(out)) console.log(f, (fs.statSync(path.join(out, f)).size / 1024).toFixed(1), "KB");
