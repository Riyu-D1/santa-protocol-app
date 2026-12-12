import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  MathUtils,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  type Texture
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BOT_AGENT_CONFIG, type BotAgent } from "./config";

type ColoredPart = readonly [geometry: BufferGeometry, color: string];

function paintGeometry(geometry: BufferGeometry, colorValue: string): void {
  const position = geometry.getAttribute("position");
  const color = new Color(colorValue);
  const colors = new Float32Array(position.count * 3);
  for (let index = 0; index < position.count; index += 1) {
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
}

function mergeColoredParts(parts: ColoredPart[]): BufferGeometry {
  const prepared: BufferGeometry[] = [];
  try {
    for (const [source, color] of parts) {
      const geometry = source.index ? source.toNonIndexed() : source.clone();
      paintGeometry(geometry, color);
      prepared.push(geometry);
    }
    const merged = mergeGeometries(prepared, false);
    if (!merged) throw new Error("ElfBot accessory geometry could not be merged");
    merged.computeBoundingSphere();
    return merged;
  } finally {
    for (const [source] of parts) source.dispose();
    for (const geometry of prepared) geometry.dispose();
  }
}

function createEyesGeometry(): BufferGeometry {
  const left = new SphereGeometry(0.035, 10, 8);
  left.scale(1, 1.22, 0.55);
  left.translate(-0.082, 0, 0);

  const right = new SphereGeometry(0.035, 10, 8);
  right.scale(1, 1.22, 0.55);
  right.translate(0.082, 0, 0);

  return mergeColoredParts([
    [left, "#ffffff"],
    [right, "#ffffff"]
  ]);
}

function createSantaHatGeometry(): BufferGeometry {
  const brim = new TorusGeometry(0.18, 0.04, 8, 20);
  brim.rotateX(Math.PI / 2);
  brim.scale(1.08, 0.82, 0.9);
  brim.translate(0, 0.245, 0.005);

  const cone = new ConeGeometry(0.19, 0.36, 14, 1);
  cone.rotateZ(-0.22);
  cone.translate(0.035, 0.405, 0);

  const pompom = new SphereGeometry(0.055, 10, 8);
  pompom.translate(0.105, 0.575, 0);

  return mergeColoredParts([
    [brim, "#f8f8f4"],
    [cone, "#c8102e"],
    [pompom, "#f8f8f4"]
  ]);
}

function createClipboardGeometry(): BufferGeometry {
  const board = new BoxGeometry(0.28, 0.36, 0.035);

  const paper = new BoxGeometry(0.205, 0.255, 0.012);
  paper.translate(-0.005, -0.015, 0.024);

  const clip = new BoxGeometry(0.11, 0.035, 0.025);
  clip.translate(0, 0.157, 0.038);

  const lineOne = new BoxGeometry(0.13, 0.008, 0.006);
  lineOne.translate(-0.012, 0.052, 0.032);

  const lineTwo = new BoxGeometry(0.11, 0.008, 0.006);
  lineTwo.translate(-0.022, 0.012, 0.032);

  const lineThree = new BoxGeometry(0.09, 0.008, 0.006);
  lineThree.translate(-0.032, -0.028, 0.032);

  return mergeColoredParts([
    [board, "#173328"],
    [paper, "#f4f2ef"],
    [clip, "#1F7A4D"],
    [lineOne, "#1F7A4D"],
    [lineTwo, "#58746a"],
    [lineThree, "#58746a"]
  ]);
}

function createScannerGeometry(): BufferGeometry {
  const mast = new CylinderGeometry(0.015, 0.019, 0.26, 8);
  mast.translate(0, 0.395, -0.02);

  const ring = new TorusGeometry(0.105, 0.016, 8, 18);
  ring.rotateX(-0.15);
  ring.translate(0, 0.565, 0.005);

  const lens = new CylinderGeometry(0.086, 0.086, 0.012, 16);
  lens.rotateX(Math.PI / 2 - 0.15);
  lens.translate(0, 0.565, 0.005);

  const base = new SphereGeometry(0.034, 10, 8);
  base.translate(0, 0.275, -0.02);

  const glint = new CircleGeometry(0.022, 8);
  glint.rotateX(-0.15);
  glint.translate(0.036, 0.594, 0.089);

  return mergeColoredParts([
    [mast, "#1F8A8A"],
    [ring, "#1F8A8A"],
    [lens, "#a7d8d8"],
    [base, "#f8f8f4"],
    [glint, "#ffffff"]
  ]);
}

function createHeartGeometry(): BufferGeometry {
  const shape = new Shape();
  shape.moveTo(0, -0.1);
  shape.bezierCurveTo(-0.12, -0.02, -0.15, 0.06, -0.09, 0.11);
  shape.bezierCurveTo(-0.05, 0.15, 0, 0.13, 0, 0.07);
  shape.bezierCurveTo(0, 0.13, 0.05, 0.15, 0.09, 0.11);
  shape.bezierCurveTo(0.15, 0.06, 0.12, -0.02, 0, -0.1);

  const heart = new ExtrudeGeometry(shape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.01,
    bevelThickness: 0.01,
    curveSegments: 8
  });
  heart.scale(0.76, 0.76, 1);
  heart.translate(0, 0, -0.02);

  return mergeColoredParts([[heart, "#6E5AA6"]]);
}

function createCoinGeometry(): BufferGeometry {
  const coin = new CylinderGeometry(0.105, 0.105, 0.04, 24);
  coin.rotateX(Math.PI / 2);

  const rim = new TorusGeometry(0.083, 0.012, 8, 20);

  const stem = new BoxGeometry(0.018, 0.105, 0.012);
  stem.translate(0, 0, 0.025);

  const barTop = new BoxGeometry(0.066, 0.014, 0.012);
  barTop.translate(0, 0.026, 0.025);

  const barBottom = new BoxGeometry(0.066, 0.014, 0.012);
  barBottom.translate(0, -0.026, 0.025);

  return mergeColoredParts([
    [coin, "#C4A35A"],
    [rim, "#e1c983"],
    [stem, "#8e743b"],
    [barTop, "#8e743b"],
    [barBottom, "#8e743b"]
  ]);
}

function createGiftGeometry(): BufferGeometry {
  const box = new RoundedBoxGeometry(0.22, 0.17, 0.18, 2, 0.024);

  const ribbonVertical = new BoxGeometry(0.04, 0.176, 0.186);
  const ribbonHorizontal = new BoxGeometry(0.226, 0.04, 0.186);

  const knot = new BoxGeometry(0.045, 0.032, 0.04);
  knot.translate(0, 0.098, 0);

  const loopLeft = new SphereGeometry(0.04, 10, 8);
  loopLeft.scale(1.25, 0.55, 0.8);
  loopLeft.rotateZ(0.35);
  loopLeft.translate(-0.045, 0.112, 0);

  const loopRight = new SphereGeometry(0.04, 10, 8);
  loopRight.scale(1.25, 0.55, 0.8);
  loopRight.rotateZ(-0.35);
  loopRight.translate(0.045, 0.112, 0);

  return mergeColoredParts([
    [box, "#c8102e"],
    [ribbonVertical, "#f8f8f4"],
    [ribbonHorizontal, "#f8f8f4"],
    [knot, "#f8f8f4"],
    [loopLeft, "#f8f8f4"],
    [loopRight, "#f8f8f4"]
  ]);
}

export const BOT_GEOMETRY = {
  body: new RoundedBoxGeometry(0.62, 0.68, 0.42, 2, 0.11),
  unitSphere: new SphereGeometry(1, 20, 14),
  eyes: createEyesGeometry(),
  arm: new CapsuleGeometry(0.075, 0.28, 4, 10),
  leg: new CapsuleGeometry(0.09, 0.25, 4, 10),
  tag: new PlaneGeometry(0.19, 0.19),
  accessories: {
    santa: createSantaHatGeometry(),
    interviewer: createClipboardGeometry(),
    giftscout: createScannerGeometry(),
    matchmaker: createHeartGeometry(),
    treasurer: createCoinGeometry()
  } satisfies Record<BotAgent, BufferGeometry>,
  gift: createGiftGeometry()
} as const;

export const BOT_MATERIALS = {
  shell: new MeshPhysicalMaterial({
    name: "ElfBot glossy shell",
    color: "#f8f8f4",
    roughness: 0.25,
    metalness: 0.02,
    clearcoat: 1,
    clearcoatRoughness: 0.16
  }),
  visor: new MeshPhysicalMaterial({
    name: "ElfBot dark visor",
    color: "#050608",
    roughness: 0.18,
    metalness: 0.04,
    clearcoat: 1,
    clearcoatRoughness: 0.08
  }),
  accessory: new MeshPhysicalMaterial({
    name: "ElfBot vertex colour accessories",
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 1,
    clearcoatRoughness: 0.18
  })
} as const;

const eyeMaterials = new Map<BotAgent, MeshStandardMaterial>();
const tagMaterials = new Map<BotAgent, MeshBasicMaterial>();

export function getBotEyeMaterial(agent: BotAgent): MeshStandardMaterial {
  const cached = eyeMaterials.get(agent);
  if (cached) return cached;
  const config = BOT_AGENT_CONFIG[agent];
  const material = new MeshStandardMaterial({
    name: `${config.displayName} glowing eyes`,
    color: "#050505",
    emissive: config.accent,
    emissiveIntensity: 2.8,
    roughness: 0.35
  });
  material.toneMapped = false;
  eyeMaterials.set(agent, material);
  return material;
}

export function prepareTagTexture(texture: Texture): void {
  if (texture.colorSpace !== SRGBColorSpace) {
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
  }
}

export function getBotTagMaterial(agent: BotAgent, texture: Texture): MeshBasicMaterial {
  prepareTagTexture(texture);
  const cached = tagMaterials.get(agent);
  if (cached) {
    if (cached.map !== texture) {
      cached.map = texture;
      cached.needsUpdate = true;
    }
    return cached;
  }
  const material = new MeshBasicMaterial({
    name: `${BOT_AGENT_CONFIG[agent].displayName} chest tag`,
    map: texture,
    toneMapped: false
  });
  tagMaterials.set(agent, material);
  return material;
}

export function wrapAngle(angle: number): number {
  return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;
}

export function dampAngle(current: number, target: number, lambda: number, delta: number): number {
  return current + wrapAngle(target - current) * (1 - Math.exp(-lambda * delta));
}
