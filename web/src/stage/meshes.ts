import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const cube = new T.BoxGeometry();
const roundCube = new RoundedBoxGeometry(1, 1, 1, 2, .17);
const sphere = new T.SphereGeometry(1, 16, 12);

export const metal = (color: T.ColorRepresentation, roughness = .68) =>
  new T.MeshStandardMaterial({ color, roughness, metalness: .12 });

// Cel shading for the characters: three flat bands of light instead of a plastic gradient.
export const toonRamp = (() => {
  const texture = new T.DataTexture(new Uint8Array([105, 105, 105, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 3, 1);
  texture.minFilter = texture.magFilter = T.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
})();
/**
 * The crew's look. "toy": smooth glossy vinyl figures on a miniature diorama (the default);
 * "cel": three flat bands of light and ink outlines (anime). `?look=cel` switches for comparison.
 */
export const LOOK: "toy" | "cel" = new URL(location.href).searchParams.get("look") === "cel" ? "cel" : "toy";

export const toon = (color: T.ColorRepresentation, roughness = .5): T.MeshToonMaterial | T.MeshPhysicalMaterial =>
  LOOK === "cel"
    ? new T.MeshToonMaterial({ color, gradientMap: toonRamp })
    : new T.MeshPhysicalMaterial({ // satin, not glossy: a worn figure under neon
      color, roughness: T.MathUtils.clamp(roughness * 1.1, .55, .82), metalness: 0,
      clearcoat: .1, clearcoatRoughness: .6, sheen: .18, sheenRoughness: .8, sheenColor: new T.Color("#ffd6f0"),
    });

// Ink outlines (inverted hull): a back-face copy pushed out along the normals in view space,
// thicker with distance so the line stays about the same width on screen.
const outlineUniforms = () => T.UniformsUtils.merge([T.UniformsLib.fog, {
  ink: { value: new T.Color("#120b22") }, base: { value: .0055 }, grow: { value: .00105 },
}]);
// Works for rigid and skinned meshes: three defines USE_SKINNING for a SkinnedMesh.
const outlineVertex = `
    uniform float base;
    uniform float grow;
    #include <common>
    #include <skinning_pars_vertex>
    #include <fog_pars_vertex>
    void main() {
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
      vec3 n = normalize(normalMatrix * objectNormal);
      mvPosition.xyz += n * (base + grow * -mvPosition.z);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
const outline = new T.ShaderMaterial({
  uniforms: outlineUniforms(),
  vertexShader: outlineVertex,
  fragmentShader: `
    uniform vec3 ink;
    #include <common>
    #include <fog_pars_fragment>
    void main() {
      gl_FragColor = vec4(ink, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  side: T.BackSide,
  fog: true,
});

/** Outline every lit mesh under `root` (not glows, decals or anything marked noOutline). */
export function inkOutlines(root: T.Object3D) {
  if (LOOK !== "cel") return; // the toy look has no ink lines
  const meshes: T.Mesh[] = [];
  root.traverse(node => {
    if (!(node instanceof T.Mesh) || node.userData.noOutline || node.userData.isOutline) return;
    const material = node.material as T.Material;
    if (Array.isArray(node.material) || material instanceof T.MeshBasicMaterial || material.transparent) return;
    if (!node.geometry.getAttribute("normal")) return;
    meshes.push(node);
  });
  for (const mesh of meshes) {
    if (mesh instanceof T.SkinnedMesh) {
      // a skinned hull bound to the same skeleton, beside the mesh, so it bends with the animation
      const hull = new T.SkinnedMesh(mesh.geometry, outline);
      hull.bind(mesh.skeleton, mesh.bindMatrix);
      hull.position.copy(mesh.position);
      hull.quaternion.copy(mesh.quaternion);
      hull.scale.copy(mesh.scale);
      hull.userData.isOutline = true;
      hull.frustumCulled = false;
      hull.raycast = () => {};
      mesh.parent?.add(hull);
      continue;
    }
    const hull = new T.Mesh(mesh.geometry, outline);
    hull.userData.isOutline = true;
    hull.raycast = () => {};
    mesh.add(hull);
  }
}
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
