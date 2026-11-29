import * as T from "three";
import { orb, part } from "./meshes";

type Section = [height: number, width: number, depth: number];

function loft(sections: Section[], advance: (height: number) => number = () => 0) {
  const curve = new T.CatmullRomCurve3(sections.map(([y, x, z]) => new T.Vector3(x, y, z)));
  const positions: number[] = [];
  const uvs: number[] = [];
  const triangles: number[] = [];
  const radial = 24;
  const rows = 20;
  for (let row = 0; row <= rows; row++) {
    const radius = curve.getPoint(row / rows);
    for (let side = 0; side <= radial; side++) {
      const angle = side / radial * Math.PI * 2;
      positions.push(Math.cos(angle) * radius.x, radius.y, advance(radius.y) - Math.sin(angle) * radius.z);
      uvs.push(side / radial, row / rows);
      if (side && row) {
        const i = row * (radial + 1) + side;
        const prev = i - radial - 1;
        triangles.push(prev - 1, prev, i - 1, prev, i, i - 1);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

const shoulder = loft([
  [-.284,.046,.056], [-.254,.093,.103], [-.151,.128,.132],
  [-.058,.144,.145], [.043,.095,.108], [.08,.005,.005],
]);
const sleeve = loft([
  [-.222,.053,.060], [-.194,.085,.088], [-.101,.105,.113],
  [-.005,.107,.112], [.031,.047,.050],
]);
const sleeveBand = loft([
  [-.211,.067,.069], [-.203,.083,.089], [-.174,.089,.094], [-.167,.083,.087],
]);
const trouser = loft([
  [-.313,.067,.083], [-.27,.103,.114], [-.14,.127,.144], [-.034,.142,.157], [.032,.082,.109],
]);
const toeCurve = (y: number) => .023 + .096 * (1 - T.MathUtils.smoothstep(y, -.32, -.10));
const bootShell = loft([
  [-.36,.065,.124], [-.337,.135,.208], [-.292,.144,.227], [-.246,.139,.177],
  [-.178,.117,.131], [-.092,.112,.119], [-.058,.095,.101],
], toeCurve);
const sole = loft([
  [-.388,.046,.114], [-.381,.118,.198], [-.367,.142,.219], [-.343,.146,.225], [-.334,.13,.199],
], toeCurve);
const bootTrim = loft([
  [-.146,.114,.124], [-.138,.121,.128], [-.108,.122,.127], [-.101,.113,.119],
], toeCurve);

export function tailoredArm(upper: T.Group, lower: T.Group, coat: T.Material, cuff: T.Material, palm: T.Material, side: number) {
  part(upper, shoulder, coat, 0, 0, 0);
  part(lower, sleeve, coat, 0, 0, 0);
  part(lower, sleeveBand, cuff, 0, 0, 0);
  orb(lower, palm, 0, -.249, .017, .075, .107, .066);
  orb(lower, palm, side * -.051, -.233, .051, .034, .057, .035).rotation.z = side * -.28;
}

export function tailoredLeg(upper: T.Group, lower: T.Group, fabric: T.Material, leather: T.Material, contrast: T.Material, light: T.Material) {
  part(upper, trouser, fabric, 0, 0, 0);
  part(lower, bootShell, leather, 0, 0, 0);
  part(lower, sole, fabric, 0, 0, 0);
  part(lower, bootTrim, contrast, 0, 0, 0);
  orb(lower, light, 0, -.133, .178, .042, .022, .013);
}
