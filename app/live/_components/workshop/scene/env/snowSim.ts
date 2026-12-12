import { Object3D, Plane, Vector3, type Camera, type InstancedMesh, type Raycaster, type Vector2 } from "three";
import { SNOW_BOUNDS, SURFACES } from "../layout";
import type { SceneRuntime } from "../runtime";
import { createRng } from "./random";

const BASE_WIND_X = 0.22;
const BASE_WIND_Z = 0.05;
const GUST_WIND = 2.6;
const GUST_DECAY = 0.6;
/** A gust jump bigger than this counts as a new beat. */
const GUST_BEAT = 0.25;
const PUSH_RADIUS = 1.6;
const PUSH_HEIGHT = 1.8;
const PUSH_STRENGTH = 9;
const PUSH_RELAX = 2.4;
const REST_MIN = 2.5;
const REST_RANGE = 2.5;
const REST_FADE = 0.8;
const CAP_MIN = 0.02;
const CAP_MAX = 0.06;
const CAP_STEP = 0.008;
const CAP_EASE = 1.4;
/** Slow melt so caps settle back between bursts of activity. */
const CAP_MELT = 0.0004;

const { minX, maxX, minY, maxY, minZ, maxZ } = SNOW_BOUNDS;
const SPAN_X = maxX - minX;
const SPAN_Z = maxZ - minZ;

/** Snow caps are domes inscribed in each SURFACES rect; flakes settle inside the same ellipse. */
const CAPS = SURFACES.map((s, i) => ({
  x: s.center[0],
  y: s.center[1],
  z: s.center[2],
  a: (s.size[0] / 2) * 0.98,
  b: (s.size[1] / 2) * 0.98,
  bias: 0.9 + ((i * 37) % 10) / 45
}));
export const CAP_COUNT = CAPS.length;

const wrap = (v: number, min: number, span: number) => (v < min ? v + span : v >= min + span ? v - span : v);

/** Height of the horizontal plane the cursor is projected onto. */
const POINTER_PLANE_Y = 1.2;

/**
 * Allocation-free snow simulation: structure-of-arrays flake state, cap heights, and the writes
 * into the instanced meshes. Lives outside React so the frame loop can mutate it freely.
 */
export class SnowSim {
  readonly count: number;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly fall: Float32Array;
  private readonly phase: Float32Array;
  private readonly size: Float32Array;
  private readonly spin: Float32Array;
  /** Seconds left resting on a surface; 0 while falling. */
  private readonly rest: Float32Array;
  private readonly capHeight = new Float32Array(CAPS.length).fill(CAP_MIN);
  private readonly capTarget = new Float32Array(CAPS.length).fill(CAP_MIN);
  private readonly rng = createRng(2024);
  private readonly dummy = new Object3D();
  private readonly pointerPlane = new Plane(new Vector3(0, 1, 0), -POINTER_PLANE_Y);
  private readonly pointerPoint = new Vector3();
  private pointerActive = false;
  private lastGust = 0;

  constructor(count: number) {
    this.count = count;
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.z = new Float32Array(count);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.vz = new Float32Array(count);
    this.fall = new Float32Array(count);
    this.phase = new Float32Array(count);
    this.size = new Float32Array(count);
    this.spin = new Float32Array(count);
    this.rest = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.respawn(i, minY + this.rng() * (maxY - minY));
      this.fall[i] = 0.35 + this.rng() * 0.45;
      this.phase[i] = this.rng() * Math.PI * 2;
      this.size[i] = 0.028 + this.rng() * 0.028;
      this.spin[i] = 0.4 + this.rng() * 1.6;
    }
  }

  /** Decays runtime.gust (Snow is its only decayer) and thickens caps when a new beat lands. */
  stepGust(gust: SceneRuntime["gust"], dt: number) {
    if (gust.value > this.lastGust + GUST_BEAT) {
      for (let c = 0; c < CAPS.length; c++) this.capTarget[c] = Math.min(CAP_MAX, this.capTarget[c] + CAP_STEP);
    }
    if (gust.value > 0) gust.value = Math.max(0, gust.value - dt * GUST_DECAY);
    this.lastGust = gust.value;
  }

  /**
   * Projects the cursor onto the y = POINTER_PLANE_Y plane and publishes it to the runtime.
   * `inside` is false once the cursor has left the canvas.
   */
  samplePointer(
    raycaster: Raycaster,
    ndc: Vector2,
    camera: Camera,
    inside: boolean,
    target: SceneRuntime["pointer"]
  ) {
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.ray.intersectPlane(this.pointerPlane, this.pointerPoint);
    this.pointerActive = inside && hit !== null;
    if (this.pointerActive) target.world.copy(this.pointerPoint);
    target.active = this.pointerActive;
  }

  /** Advances every flake (wind, gust, cursor push, settling) and writes its matrix. */
  step(mesh: InstancedMesh, dt: number, t: number, gust: SceneRuntime["gust"]) {
    const windX = BASE_WIND_X + gust.dir.x * gust.value * GUST_WIND;
    const windZ = BASE_WIND_Z + gust.dir.z * gust.value * GUST_WIND;
    const relax = Math.exp(-dt * PUSH_RELAX);
    const r2 = PUSH_RADIUS * PUSH_RADIUS;
    const { x: px, y: py, z: pz } = this.pointerPoint;
    const pushing = this.pointerActive;
    const { x, y, z, vx, vy, vz, rest, phase } = this;

    for (let i = 0; i < this.count; i++) {
      if (rest[i] > 0) {
        rest[i] -= dt;
        if (rest[i] <= 0) this.respawn(i, maxY);
        this.writeFlake(mesh, i, t);
        continue;
      }

      if (pushing) {
        const dx = x[i] - px;
        const dz = z[i] - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < r2 && Math.abs(y[i] - py) < PUSH_HEIGHT) {
          const d = Math.sqrt(d2) + 1e-4;
          const falloff = 1 - d / PUSH_RADIUS;
          const push = falloff * falloff * PUSH_STRENGTH * dt;
          vx[i] += (dx / d) * push;
          vz[i] += (dz / d) * push;
          vy[i] += push * 0.15;
        }
      }
      vx[i] *= relax;
      vy[i] *= relax;
      vz[i] *= relax;

      const prevY = y[i];
      x[i] = wrap(x[i] + (windX + Math.sin(t * 0.9 + phase[i]) * 0.22 + vx[i]) * dt, minX, SPAN_X);
      z[i] = wrap(z[i] + (windZ + Math.cos(t * 0.7 + phase[i] * 1.3) * 0.16 + vz[i]) * dt, minZ, SPAN_Z);
      y[i] = Math.min(maxY, prevY + (vy[i] - this.fall[i]) * dt);

      const landing = this.landingHeight(x[i], z[i], prevY, y[i]);
      if (landing >= 0 || y[i] <= minY) {
        y[i] = (landing >= 0 ? landing : minY) + 0.004;
        rest[i] = REST_MIN + this.rng() * REST_RANGE;
      }
      this.writeFlake(mesh, i, t);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Eases cap heights toward their target; returns true when they moved. */
  stepCaps(dt: number): boolean {
    let moved = false;
    const ease = 1 - Math.exp(-dt * CAP_EASE);
    for (let c = 0; c < CAPS.length; c++) {
      this.capTarget[c] = Math.max(CAP_MIN, this.capTarget[c] - dt * CAP_MELT);
      const next = this.capHeight[c] + (this.capTarget[c] - this.capHeight[c]) * ease;
      if (Math.abs(next - this.capHeight[c]) > 1e-5) moved = true;
      this.capHeight[c] = next;
    }
    return moved;
  }

  writeAllFlakes(mesh: InstancedMesh, t: number) {
    for (let i = 0; i < this.count; i++) this.writeFlake(mesh, i, t);
    mesh.instanceMatrix.needsUpdate = true;
  }

  writeCaps(mesh: InstancedMesh) {
    const { dummy } = this;
    dummy.rotation.set(0, 0, 0);
    CAPS.forEach((cap, c) => {
      dummy.position.set(cap.x, cap.y - 0.002, cap.z);
      dummy.scale.set(cap.a, this.capHeight[c] * cap.bias, cap.b);
      dummy.updateMatrix();
      mesh.setMatrixAt(c, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private respawn(i: number, y: number) {
    this.x[i] = minX + this.rng() * SPAN_X;
    this.y[i] = y;
    this.z[i] = minZ + this.rng() * SPAN_Z;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.vz[i] = 0;
    this.rest[i] = 0;
  }

  /** Height of the cap a flake crossed this step, or -1 when it crossed none. */
  private landingHeight(x: number, z: number, prevY: number, y: number): number {
    for (let c = 0; c < CAPS.length; c++) {
      const cap = CAPS[c];
      if (prevY < cap.y || y >= cap.y) continue;
      const dx = (x - cap.x) / cap.a;
      const dz = (z - cap.z) / cap.b;
      const e = dx * dx + dz * dz;
      if (e < 1) return cap.y + this.capHeight[c] * Math.sqrt(1 - e);
    }
    return -1;
  }

  private writeFlake(mesh: InstancedMesh, i: number, t: number) {
    const { dummy } = this;
    const s = this.size[i];
    dummy.position.set(this.x[i], this.y[i], this.z[i]);
    const rest = this.rest[i];
    if (rest > 0) {
      // Resting flakes lie flat and shrink away before respawning.
      const fade = Math.min(1, rest / REST_FADE);
      dummy.rotation.set(0, this.phase[i], 0);
      dummy.scale.set(s * 1.25 * fade, s * 0.3 * fade, s * 1.25 * fade);
    } else {
      const spin = this.spin[i] * t + this.phase[i];
      dummy.rotation.set(spin, spin * 0.7, 0);
      dummy.scale.setScalar(s);
    }
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
}
