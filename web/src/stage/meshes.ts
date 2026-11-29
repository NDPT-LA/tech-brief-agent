import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const cube = new T.BoxGeometry();
const roundCube = new RoundedBoxGeometry(1, 1, 1, 2, .17);
const sphere = new T.SphereGeometry(1, 16, 12);

export const metal = (color: T.ColorRepresentation, roughness = .68) =>
  new T.MeshStandardMaterial({ color, roughness, metalness: .12 });
export const glow = (color: T.ColorRepresentation) => new T.MeshBasicMaterial({ color, toneMapped: false });

export function part(
  parent: T.Object3D, geometry: T.BufferGeometry, material: T.Material,
  x: number, y: number, z: number, w = 1, h = w, d = w,
) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  parent.add(mesh);
  return mesh;
}

export function box(
  parent: T.Object3D, material: T.Material,
  x: number, y: number, z: number, w: number, h: number, d: number, rounded = false,
) {
  return part(parent, rounded ? roundCube : cube, material, x, y, z, w, h, d);
}

export function orb(
  parent: T.Object3D, material: T.Material,
  x: number, y: number, z: number, w: number, h = w, d = w,
) {
  return part(parent, sphere, material, x, y, z, w, h, d);
}

export function sign(text: string, width: number, height: number, ink = "#a3f3ff") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#17172f";
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, 512, 5);
  ctx.fillRect(0, 123, 512, 5);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = "bold 54px system-ui";
  ctx.fillText(text, 256, 66, 475);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({ map, side: T.DoubleSide }));
}

// Only merge meshes sharing a material and a pivot so joints remain independently animated.
export function batchRigidMeshes(parent: T.Group) {
  const batches = new Map<T.Material, T.Mesh<T.BufferGeometry, T.Material>[]>();
  for (const node of parent.children) {
    if (!(node instanceof T.Mesh) || Array.isArray(node.material) || node.material.transparent || node.material.map) continue;
    const list = batches.get(node.material) ?? [];
    list.push(node);
    batches.set(node.material, list);
  }
  for (const [material, meshes] of batches) {
    if (meshes.length < 2) continue;
    const parts = meshes.map(mesh => {
      mesh.updateMatrix();
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return geometry.applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(parts);
    parts.forEach(geometry => geometry.dispose());
    if (!merged) continue;
    parent.remove(...meshes);
    parent.add(new T.Mesh(merged, material));
  }
}
