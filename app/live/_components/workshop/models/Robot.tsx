"use client";

/*
 * public/models/robot.glb: RobotExpressive by Tomás Laulhé (Quaternius), CC0, modified by Don McCurdy.
 * Generated with: npx gltfjsx robot.glb --types --transform --keepnames --keepmeshes --keepmaterials --shadows --draco /draco/
 * then adapted for this app: per-instance tint, typed actions, bone slots for hats/props, no three-stdlib import.
 */
import { useEffect, useMemo, useRef } from "react";
import { useGraph, type ThreeElements } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import { Color, type AnimationAction, type AnimationClip, type Bone, type Group, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { DRACO_PATH, ROBOT_URL } from "./assets";

export type RobotAction =
  | "Dance"
  | "Death"
  | "Idle"
  | "Jump"
  | "No"
  | "Punch"
  | "Running"
  | "Sitting"
  | "Standing"
  | "ThumbsUp"
  | "Walking"
  | "WalkJump"
  | "Wave"
  | "Yes";

interface RobotClip extends AnimationClip {
  name: RobotAction;
}

type RobotGLTF = GLTF & {
  nodes: { Bone: Bone } & Record<string, Object3D>;
  materials: { Main: MeshStandardMaterial; Grey: MeshStandardMaterial; Black: MeshStandardMaterial };
  animations: RobotClip[];
};

/** Model height in its own units; scale = targetHeight / ROBOT_HEIGHT. */
export const ROBOT_HEIGHT = 4.46;

export interface RobotProps extends Omit<ThreeElements["group"], "ref"> {
  /** Body tint applied to the Main material of this instance only. */
  tint: string;
  /** Receives the actions once mounted, so the owner can cross-fade them. */
  onActions?: (actions: Partial<Record<RobotAction, AnimationAction | null>>) => void;
}

/**
 * One robot instance. Each instance clones the skeleton and its tinted material, and owns its
 * mixer through useAnimations. Children are placed in model space (multiply by scale).
 */
export function Robot({ tint, onActions, children, ...group }: RobotProps) {
  const root = useRef<Group>(null);
  const { scene, animations } = useGLTF(ROBOT_URL, DRACO_PATH) as unknown as RobotGLTF;
  const clone = useMemo(() => cloneSkinned(scene), [scene]);
  // Typed lookup of bones and parts on this instance (e.g. nodes.Head for a hat).
  useGraph(clone);
  const { actions } = useAnimations(animations, root);

  // Per-instance tint: clone only the Main material so other robots keep theirs.
  useEffect(() => {
    const owned: Material[] = [];
    clone.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const material = mesh.material as MeshStandardMaterial;
      if (material?.name === "Main" && !mesh.name.startsWith("Head")) {
        const tinted = material.clone();
        tinted.color = new Color(tint);
        tinted.roughness = 0.72;
        tinted.metalness = 0;
        mesh.material = tinted;
        owned.push(tinted);
      } else if (material?.name === "Main" && mesh.name.startsWith("Head")) {
        const face = material.clone();
        face.color = new Color("#f3eadf");
        face.roughness = 0.9;
        face.metalness = 0;
        mesh.material = face;
        owned.push(face);
      } else if (material?.name === "Grey") {
        const matte = material.clone();
        matte.color = new Color("#f0e8dc");
        matte.roughness = 0.88;
        matte.metalness = 0;
        mesh.material = matte;
        owned.push(matte);
      } else if (material?.name === "Black") {
        const soft = material.clone();
        soft.color = new Color("#3a241d");
        soft.roughness = 0.82;
        soft.metalness = 0;
        mesh.material = soft;
        owned.push(soft);
      }
    });
    return () => owned.forEach((material) => material.dispose());
  }, [clone, tint]);

  useEffect(() => {
    onActions?.(actions as Partial<Record<RobotAction, AnimationAction | null>>);
  }, [actions, onActions]);

  return (
    <group ref={root} {...group} dispose={null}>
      <primitive object={clone} />
      {children}
    </group>
  );
}

useGLTF.preload(ROBOT_URL, DRACO_PATH);
