import * as T from "three";
import type { CrewId } from "../crew";
import { box, glow, orb, part, toon as metal } from "./meshes";

export const LOOKS = {
  kitsu: { coat: "#c63274", lining: "#261436", boots: "#3c2856", cut: "racer", shoulder: .96, height: .97, face: .94, eye: -.17 },
  doc: { coat: "#b67438", lining: "#453046", boots: "#683c42", cut: "field", shoulder: 1.05, height: 1.03, face: 1.04, eye: .04 },
  patch: { coat: "#639c4e", lining: "#263d45", boots: "#365851", cut: "utility", shoulder: .93, height: .91, face: 1.05, eye: -.06 },
  ghost: { coat: "#344c85", lining: "#181d3f", boots: "#233357", cut: "shell", shoulder: 1.12, height: 1.04, face: 1, eye: 0 },
  lens: { coat: "#bccde2", lining: "#374870", boots: "#57678b", cut: "flight", shoulder: .96, height: .96, face: .93, eye: .03 },
  riot: { coat: "#dc673f", lining: "#542d4f", boots: "#713c50", cut: "bomber", shoulder: 1.09, height: .97, face: 1.02, eye: -.19 },
  wire: { coat: "#4d828b", lining: "#273044", boots: "#2f505d", cut: "suit", shoulder: .98, height: 1.08, face: .94, eye: .11 },
  moth: { coat: "#9667bc", lining: "#362658", boots: "#674686", cut: "mantle", shoulder: .93, height: 1.02, face: .97, eye: .17 },
  vega: { coat: "#af3053", lining: "#45314d", boots: "#66304a", cut: "trench", shoulder: 1.13, height: 1.12, face: .97, eye: -.18 },
  noir: { coat: "#b6a0be", lining: "#4b3c62", boots: "#675576", cut: "inspector", shoulder: 1.04, height: 1.04, face: 1.04, eye: .10 },
} as const;

type Look = typeof LOOKS[CrewId];
const pearl = metal("#e7ddf3", .42);

function clothProfile(points: [number, number][], start = 0, length = Math.PI * 2) {
  const profile = new T.SplineCurve(points.map(([r, y]) => new T.Vector2(r, y)));
  return new T.LatheGeometry(profile.getPoints(24), 32, start, length);
}

const fitted = clothProfile([[.29,.70],[.34,.73],[.35,.86],[.38,1.08],[.42,1.23],[.36,1.34],[.22,1.39]]);
const bomber = clothProfile([[.28,.71],[.36,.76],[.43,.94],[.46,1.12],[.40,1.25],[.30,1.35],[.22,1.39]]);
const hem = clothProfile([[.48,.49],[.43,.57],[.40,.77],[.35,1.06],[.32,1.22]], .53, Math.PI * 2 - 1.06);
const racer = clothProfile([[.40,.67],[.39,.70],[.31,.81],[.35,1.09],[.40,1.21],[.34,1.34],[.22,1.39]]);
const cape = clothProfile([[.52,.75],[.50,.89],[.49,1.11],[.45,1.26],[.28,1.40]], .85, Math.PI * 2 - 1.7);

export function dress(body: T.Group, look: Look, accent: T.Material, signature: string) {
  const dark = metal(look.lining, .65);
  const edge = metal(new T.Color(look.coat).lerp(new T.Color("#f2d4de"), .42), .54);
  const signal = glow(signature);
  const puff = look.cut === "bomber" || look.cut === "shell";
  const mantle = look.cut === "mantle" || look.cut === "shell";
  const long = ["field", "trench", "inspector"].includes(look.cut);
  part(body, puff ? bomber : look.cut === "racer" ? racer : fitted, accent, 0, 0, 0, look.shoulder, 1, .72);
  if (long || mantle) {
    const fabric = metal(look.coat);
    fabric.side = T.DoubleSide;
    part(body, mantle ? cape : hem, fabric, 0, 0, -.026, look.shoulder, 1, .79);
  }
  orb(body, dark, 0, 1.14, .257, .206, .235, .066);
  orb(body, dark, 0, 1.37, -.027, .27, .071, .23);
  orb(body, dark, 0, .749, -.016, .351, .048, .289);
  box(body, pearl, .05, .746, .285, .15, .073, .039, true);
  for (const side of [-1,1]) {
    if (puff || look.cut === "flight") {
      orb(body, edge, side * .34 * look.shoulder, 1.225, .02, .20, .139, .264);
      box(body, signal, side * .37, 1.217, .267, .123, .028, .041, true).rotation.z = -.22 * side;
    }
    const lapel = box(body, look.cut === "flight" ? dark : edge, .172 * side, 1.245, .27, .103, .29, .052, true);
    lapel.rotation.z = -.46 * side;
    if (look.cut === "utility" || look.cut === "field") {
      box(body, dark, side * .23, .977, .269, .17, .18, .077, true);
      box(body, edge, side * .23, 1.046, .317, .17, .048, .018, true);
    }
    if (look.cut === "trench" || look.cut === "suit" || look.cut === "inspector") {
      for (const y of [.91,1.04]) orb(body, pearl, side * .102, y, .313, .024, .025, .015);
    }
  }
  if (look.cut === "racer" || look.cut === "flight") {
    box(body, pearl, .04, 1.036, .298, .022, .35, .022, true).rotation.z = -.20;
    box(body, signal, -.224, 1.103, .301, .11, .037, .019, true);
  }
  if (look.cut === "suit" || look.cut === "inspector") {
    box(body, edge, 0, 1.161, .315, .048, .235, .033, true);
  }
}
