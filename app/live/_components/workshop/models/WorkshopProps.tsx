"use client";

/*
 * Typed access to public/models/workshop-props.glb.
 * Generated with: npx gltfjsx props.glb --types --transform --keepnames --keepmeshes --keepmaterials --shadows --draco /draco/
 * then adapted: the generated component drew every prop at the origin, so this keeps its types
 * and exposes each prop as a placeable clone instead.
 */
import { useMemo } from "react";
import { Clone, useGLTF } from "@react-three/drei";
import type { ThreeElements } from "@react-three/fiber";
import type { Object3D } from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACO_PATH, PROPS_URL, type PropName } from "./assets";

type PropsGLTF = GLTF & { scene: Object3D };

/** Loads (suspends) the prop library once; every caller shares the cached result. */
export function usePropLibrary(): Object3D {
  return (useGLTF(PROPS_URL, DRACO_PATH) as unknown as PropsGLTF).scene;
}

/** The source object for one prop. Do not mount it directly; clone it (see Prop). */
export function usePropSource(name: PropName): Object3D {
  const scene = usePropLibrary();
  return useMemo(() => {
    const found = scene.getObjectByName(name);
    if (!found) throw new Error(`workshop-props.glb has no ${name}`);
    return found;
  }, [scene, name]);
}

export interface PropProps extends Omit<ThreeElements["group"], "ref" | "children"> {
  name: PropName;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/** One placed prop. Clones share geometry and materials with the cached library. */
export function Prop({ name, castShadow = true, receiveShadow = true, ...group }: PropProps) {
  const source = usePropSource(name);
  return (
    <group {...group}>
      <Clone object={source} castShadow={castShadow} receiveShadow={receiveShadow} position={[0, 0, 0]} rotation={[0, 0, 0]} />
    </group>
  );
}

useGLTF.preload(PROPS_URL, DRACO_PATH);
