// A static figure (one mesh from an image-to-3D tool, no skeleton) gets a puppet's skeleton, placed from its own
// shape, read in horizontal slices: the gap between the legs gives the hips, a hand hanging apart from the body
// gives an arm (a capsule from the shoulder down to it), the narrowest point under the head gives the neck. Its
// legs then step, its arms swing and its head nods, like a jointed vinyl toy. An arm whose hand holds something
// in front stays put, and so do legs that aren't apart (a long coat, a cape).
import * as T from "three";

export interface Puppet {
  hips: T.Bone;
  waist: T.Bone;
  head: T.Bone;
  /** The figure's left (+x when it faces +Z) and right arm; null where the arm isn't free. */
  arms: [T.Bone | null, T.Bone | null];
  /** The figure's left and right leg; null when they aren't apart (a coat to the floor, a blob). */
  legs: [T.Bone, T.Bone] | null;
}

const ROWS = 120; // slices of the height
const COLS = 200; // columns across the width

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Run { from: number; to: number } // a stretch of occupied columns, inclusive

/** The occupied stretches of one slice; a gap of a single column doesn't split them. */
function runsOf(row: Uint8Array): Run[] {
  const out: Run[] = [];
  let start = -1;
  let last = -10;
  for (let c = 0; c < row.length; c++) {
    if (!row[c]) continue;
    if (start < 0) start = c;
    else if (c - last > 2) {
      out.push({ from: start, to: last });
      start = c;
    }
    last = c;
  }
  if (start >= 0) out.push({ from: start, to: last });
  return out;
}

/** The gap nearest `mid` between two runs at least `min` wide, no further than `reach` from it. */
function middleGap(runs: Run[], mid: number, min: number, reach: number) {
  let best: { a: Run; b: Run; center: number } | undefined;
  for (let i = 0; i + 1 < runs.length; i++) {
    const a = runs[i], b = runs[i + 1];
    if (a.to - a.from + 1 < min || b.to - b.from + 1 < min) continue;
    const center = (a.to + b.from) / 2;
    if (Math.abs(center - mid) <= reach && (!best || Math.abs(center - mid) < Math.abs(best.center - mid))) {
      best = { a, b, center };
    }
  }
  return best;
}

/**
 * Give the figure in `model` a puppet's skeleton. `frame` is the group in whose space the figure stands on
 * y = 0, `height` tall, facing +Z; the bones go in it. Null when the model isn't a single static mesh.
 */
export function rigPuppet(model: T.Object3D, frame: T.Object3D, height: number): Puppet | null {
  const meshes: T.Mesh[] = [];
  model.traverse(node => {
    if (node instanceof T.Mesh) meshes.push(node);
  });
  const mesh = meshes.length === 1 ? meshes[0] : undefined;
  if (!mesh || mesh instanceof T.SkinnedMesh || !mesh.parent) return null;
  frame.updateWorldMatrix(true, true);
  const toFrame = frame.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const position = mesh.geometry.getAttribute("position");
  const n = position.count;
  const H = height;
  const half = .6 * H;
  const rowH = H / ROWS;
  const colW = 2 * half / COLS;
  const xs = new Float32Array(n), ys = new Float32Array(n), zs = new Float32Array(n);
  const rowOf = new Int16Array(n);
  const grid = Array.from({ length: ROWS }, () => new Uint8Array(COLS));
  const frontGrid = Array.from({ length: ROWS }, () => new Uint8Array(COLS)); // what a backpack or cape doesn't hide
  const frontOf = -.02 * H;
  const v = new T.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(toFrame);
    xs[i] = v.x;
    ys[i] = v.y;
    zs[i] = v.z;
    const r = Math.min(ROWS - 1, Math.max(0, Math.floor(v.y / rowH)));
    rowOf[i] = r;
    const c = Math.min(COLS - 1, Math.max(0, Math.floor((v.x + half) / colW)));
    grid[r][c] = 1;
    if (v.z > frontOf) frontGrid[r][c] = 1;
  }
  // each slice with its neighbours: limbs come out solid, while the gaps between them stay open
  const slices = (cells: Uint8Array[]) => cells.map((_, r) => {
    const row = new Uint8Array(COLS);
    for (let k = Math.max(0, r - 1); k <= Math.min(ROWS - 1, r + 1); k++) {
      for (let c = 0; c < COLS; c++) row[c] |= cells[k][c];
    }
    return runsOf(row);
  });
  const runs = slices(grid);
  const frontRuns = slices(frontGrid);
  const xAt = (c: number) => (c + .5) * colW - half;
  const colAt = (x: number) => (x + half) / colW - .5;
  const cols = (length: number) => length / colW;

  // the legs: from the ground up, two runs either side of a gap near the middle, until the gap closes
  let crotch = -1, gapSum = 0, gapRows = 0, misses = 0;
  for (let r = 0; r < ROWS * .5; r++) {
    const gap = middleGap(runs[r], COLS / 2, cols(.03 * H), cols(.12 * H));
    if (gap) {
      crotch = r;
      gapSum += gap.center;
      gapRows++;
      misses = 0;
    } else if (crotch >= 0 && ++misses > 2) break;
  }
  const legsApart = gapRows * rowH >= .05 * H;
  const cx = legsApart ? xAt(gapSum / gapRows) : 0;
  const crotchY = legsApart ? (crotch + 1.5) * rowH : .27 * H;
  const mid = colAt(cx);

  // the body's run in a slice: the two legs below the crotch, else the run at the middle
  const bodyOf = (r: number, slice = runs): Run | undefined => {
    if (legsApart && r <= crotch) {
      const gap = middleGap(slice[r], mid, 1, cols(.12 * H));
      if (gap) return { from: gap.a.from, to: gap.b.to };
    }
    let best: Run | undefined, distance = Infinity;
    for (const run of slice[r]) {
      const d = mid < run.from ? run.from - mid : mid > run.to ? mid - run.to : 0;
      if (d < distance) {
        distance = d;
        best = run;
      }
    }
    return best;
  };

  // the neck: the narrowest the body gets between the shoulders and the widest part of the head
  let top = ROWS - 1;
  while (top > 0 && !runs[top].length) top--;
  const widthAt = (r: number) => {
    const body = bodyOf(r);
    return body ? body.to - body.from : 0;
  };
  let wide = top, wideWidth = -1;
  for (let r = Math.floor(.55 * ROWS); r <= top; r++) {
    if (widthAt(r) > wideWidth) {
      wideWidth = widthAt(r);
      wide = r;
    }
  }
  let neck = -1, neckWidth = Infinity;
  for (let r = Math.floor((crotchY + .12 * H) / rowH); r < wide; r++) {
    if (widthAt(r) < neckWidth) {
      neckWidth = widthAt(r);
      neck = r;
    }
  }
  const neckY = Math.min(.66 * H, Math.max(.4 * H, neck < 0 ? .53 * H : (neck + .5) * rowH));
  const waistY = crotchY + .4 * (neckY - crotchY);
  const rowAt = (y: number) => Math.min(ROWS - 1, Math.max(0, Math.floor(y / rowH)));

  // the hands: a run beside the body, apart from it, about hip high, where a hanging arm ends (a hand holding
  // something in front has no gap beside it: that arm stays put). The arm is then a capsule from the shoulder,
  // just under the head, down to the hand. Slices of the front half: a backpack or a cape behind hides no gap.
  const besides = [0, 1].map(s => frontRuns.map((list, r) => {
    const body = bodyOf(r, frontRuns);
    if (!body) return undefined;
    return s === 0 ? list.find(run => run.from > body.to) : [...list].reverse().find(run => run.to < body.from);
  }));
  const beside = (r: number, s: number) => besides[s][r];
  const shoulderY = neckY - .045 * H;
  const arms = [0, 1].map(s => {
    if (!legsApart) return null; // wrapped in a cape or a long robe: what hangs beside it is cloth
    const sign = s ? -1 : 1;
    let best: [number, number] | undefined;
    let start = -1, miss = 0;
    const from = rowAt(crotchY - .12 * H), to = rowAt(shoulderY - .04 * H);
    for (let r = from; r <= to + 1; r++) {
      if (r <= to && beside(r, s)) {
        if (start < 0) start = r;
        miss = 0;
        continue;
      }
      if (start < 0 || (++miss <= 1 && r <= to)) continue;
      const block: [number, number] = [start, r - miss];
      // a chibi's hands hang between about a sixth and two fifths of its height (a coat's hem misleads the crotch)
      const tall = (block[1] - block[0] + 1) * rowH; // a hand and forearm, not a cape's edge
      const fits = tall >= .04 * H && tall <= .2 * H && block[0] * rowH <= .42 * H && (block[1] + 1) * rowH >= .16 * H;
      if (fits && (!best || block[1] - block[0] > best[1] - best[0])) best = block;
      start = -1;
      miss = 0;
    }
    if (!best) return null;
    // the hand: the vertices of those runs
    const hand = new T.Vector3();
    let count = 0, low = Infinity, wideHand = 0;
    for (let r = best[0]; r <= best[1]; r++) {
      const run = beside(r, s);
      if (run) wideHand = Math.max(wideHand, (run.to - run.from + 1) * colW);
    }
    for (let i = 0; i < n; i++) {
      const r = rowOf[i];
      if (r < best[0] || r > best[1] || zs[i] <= frontOf) continue;
      const run = beside(r, s);
      const c = colAt(xs[i]);
      if (!run || c < run.from - 1 || c > run.to + 1) continue;
      hand.x += xs[i];
      hand.z += zs[i];
      count++;
      low = Math.min(low, ys[i]);
    }
    if (!count) return null;
    hand.set(hand.x / count, low + .015 * H, hand.z / count);
    const body = bodyOf(rowAt(shoulderY));
    const outer = body ? Math.abs(xAt(s ? body.from : body.to) - cx) : .15 * H;
    const shoulder = new T.Vector3(cx + sign * Math.max(.06 * H, Math.min(outer - .04 * H, Math.abs(hand.x - cx))),
      shoulderY, 0);
    return { shoulder, hand, radius: Math.min(.07 * H, Math.max(.04 * H, wideHand * .7)) };
  });
  // a hand found on one side only (the other touches the hip): mirror it, if there is a hand at that spot
  for (const s of [0, 1]) {
    const other = arms[1 - s];
    if (arms[s] || !other) continue;
    const mirror = (point: T.Vector3) => new T.Vector3(2 * cx - point.x, point.y, point.z);
    const hand = mirror(other.hand);
    let near = 0;
    for (let i = 0; i < n && near < 60; i++) {
      const dx = xs[i] - hand.x, dy = ys[i] - hand.y, dz = zs[i] - hand.z;
      if (dx * dx + dy * dy + dz * dz < other.radius * other.radius) near++;
    }
    if (near >= 60) arms[s] = { shoulder: mirror(other.shoulder), hand, radius: other.radius };
  }

  // the legs: below the crotch and within the two legs' runs (not a tail or a hand hanging beside them)
  const legSpan = (r: number) => {
    const body = legsApart ? bodyOf(Math.min(r, crotch)) : undefined;
    return body ? [xAt(body.from) - colW, xAt(body.to) + colW] : undefined;
  };

  // the weights: each vertex follows the head, the waist, the hips, a leg or an arm, blended at the joints
  const BONES = 7; // hips, waist, head, left leg, right leg, left arm, right arm
  const share = new Float32Array(n * BONES);
  const sums = Array.from({ length: BONES }, () => new T.Vector3());
  const counts = new Float32Array(BONES);
  const axis = new T.Vector3(), rel = new T.Vector3();
  for (let i = 0; i < n; i++) {
    const x = xs[i], y = ys[i], z = zs[i];
    const side = x >= cx ? 0 : 1;
    const head = smooth(neckY - .025 * H, neckY + .035 * H, y);
    let arm = 0;
    const a = arms[side];
    if (a) { // nearness to the capsule's axis, fading in below the shoulder
      axis.subVectors(a.hand, a.shoulder);
      rel.set(x - a.shoulder.x, y - a.shoulder.y, z - a.shoulder.z);
      const t = Math.min(1, Math.max(0, rel.dot(axis) / axis.lengthSq()));
      const d = rel.sub(axis.multiplyScalar(t)).length();
      arm = (1 - smooth(.85 * a.radius, 1.25 * a.radius, d)) * smooth(0, .3, t) * (1 - head);
    }
    let leg = 0;
    if (legsApart && y < crotchY + .03 * H) {
      const span = legSpan(rowOf[i]);
      if (span && x >= span[0] && x <= span[1]) {
        leg = (1 - smooth(crotchY - .015 * H, crotchY + .03 * H, y)) * (1 - arm);
      }
    }
    const legLeft = leg * smooth(-.01 * H, .01 * H, x - cx);
    const rest = Math.max(0, 1 - head - arm - leg);
    const upper = smooth(crotchY + .02 * H, waistY, y);
    const w = [rest * (1 - upper), rest * upper, head, legLeft, leg - legLeft,
      side === 0 ? arm : 0, side === 1 ? arm : 0];
    for (let b = 0; b < BONES; b++) {
      share[i * BONES + b] = w[b];
      if (w[b] > .95) {
        sums[b].x += x;
        sums[b].y += y;
        sums[b].z += z;
        counts[b]++;
      }
    }
  }
  const centre = (b: number, fallbackZ = 0) => counts[b] ? sums[b].z / counts[b] : fallbackZ;
  const meanX = (b: number, fallback: number) => counts[b] ? sums[b].x / counts[b] : fallback;

  // the joints, where the parts meet
  const hipsAt = new T.Vector3(cx, crotchY + .02 * H, centre(0));
  const waistAt = new T.Vector3(cx, waistY, centre(1, hipsAt.z));
  const headAt = new T.Vector3(cx, neckY, (centre(1, hipsAt.z) + centre(2, hipsAt.z)) / 2);
  const bones: T.Bone[] = [];
  const slot = new Int8Array(BONES).fill(-1);
  const joint = (b: number, name: string, at: T.Vector3, parent?: [T.Bone, T.Vector3]) => {
    const bone = new T.Bone();
    bone.name = name;
    bone.position.copy(at);
    if (parent) {
      bone.position.sub(parent[1]);
      parent[0].add(bone);
    }
    slot[b] = bones.length;
    bones.push(bone);
    return bone;
  };
  const hips = joint(0, "hips", hipsAt);
  const waist = joint(1, "waist", waistAt, [hips, hipsAt]);
  const head = joint(2, "head", headAt, [waist, waistAt]);
  const legs = legsApart ? [3, 4].map((b, s) => joint(b, s ? "leg.R" : "leg.L",
    new T.Vector3(meanX(b, cx + (s ? -1 : 1) * .06 * H) * .7 + cx * .3, crotchY, centre(b, hipsAt.z)),
    [hips, hipsAt])) as [T.Bone, T.Bone] : null;
  const armBones = arms.map((a, s) => a
    ? joint(5 + s, s ? "arm.R" : "arm.L", a.shoulder.setZ(waistAt.z), [waist, waistAt]) : null) as
    [T.Bone | null, T.Bone | null];

  // four influences per vertex: the strongest, renormalised
  const index = new Uint16Array(n * 4);
  const weight = new Float32Array(n * 4);
  const order = [0, 1, 2, 3, 4, 5, 6];
  for (let i = 0; i < n; i++) {
    const w = share.subarray(i * BONES, i * BONES + BONES);
    order.sort((p, q) => w[q] - w[p]);
    let total = 0;
    for (let k = 0; k < 4; k++) total += slot[order[k]] >= 0 ? w[order[k]] : 0;
    for (let k = 0; k < 4; k++) {
      const b = order[k];
      const usable = slot[b] >= 0 && total > 0;
      index[i * 4 + k] = usable ? slot[b] : 0;
      weight[i * 4 + k] = usable ? w[b] / total : k === 0 ? 1 : 0;
    }
  }
  const geometry = mesh.geometry;
  geometry.setAttribute("skinIndex", new T.Uint16BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new T.Float32BufferAttribute(weight, 4));

  const skinned = new T.SkinnedMesh(geometry, mesh.material);
  skinned.name = mesh.name;
  skinned.position.copy(mesh.position);
  skinned.quaternion.copy(mesh.quaternion);
  skinned.scale.copy(mesh.scale);
  skinned.castShadow = mesh.castShadow;
  skinned.receiveShadow = mesh.receiveShadow;
  skinned.frustumCulled = false;
  skinned.userData = { ...mesh.userData };
  const parent = mesh.parent;
  parent.add(skinned);
  parent.remove(mesh);
  frame.add(hips);
  frame.updateWorldMatrix(true, true);
  skinned.bind(new T.Skeleton(bones));
  return { hips, waist, head, arms: armBones, legs };
}

/** Paint each vertex by the bones it follows (the gallery's ?bones=1), to check where the joints landed. */
export function paintBones(root: T.Object3D) {
  const palette = ["#7a7a8c", "#f2f2f2", "#ffd84a", "#ff4f4f", "#4f8bff", "#4fff7a", "#ff4fff"]
    .map(c => new T.Color(c));
  root.traverse(node => {
    if (!(node instanceof T.SkinnedMesh) || node.userData.isOutline) return;
    const geometry = node.geometry;
    const index = geometry.getAttribute("skinIndex");
    const weight = geometry.getAttribute("skinWeight");
    const bones = node.skeleton.bones.map(b => ["hips", "waist", "head", "leg.L", "leg.R", "arm.L", "arm.R"]
      .indexOf(b.name));
    const colors = new Float32Array(index.count * 3);
    const c = new T.Color();
    for (let i = 0; i < index.count; i++) {
      c.setRGB(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = weight.getComponent(i, k);
        if (w > 0) c.add(palette[bones[index.getComponent(i, k)]].clone().multiplyScalar(w));
      }
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  });
}
