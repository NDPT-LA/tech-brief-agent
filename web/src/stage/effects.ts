import * as T from "three";
import { CREW_INFO, CREW_IDS, type CrewId } from "../crew";
import { clamp, ease } from "../choreography";
import type { HeistEvent } from "../types";
import { box, glow, part } from "./meshes";

const ringShape = new T.TorusGeometry(1, .035, 8, 40);
const diamond = new T.OctahedronGeometry(.28);
const bead = new T.BoxGeometry(.095, .095, .095);
const panel = new T.BoxGeometry(.63, .84, .055);
const ok = "#b4ff9a";
const warn = "#ff6589";

function roleTool(id: CrewId) {
  const tool = new T.Group();
  const tint = glow(CREW_INFO[id].color);
  const shell = glow("#232143");
  const chip = (x: number, y: number, z: number, scale = 1) => part(tool, diamond, tint, x, y, z, scale);
  const ring = (x: number, y: number, z: number, scale = 1) => part(tool, ringShape, tint, x, y, z, scale);
  const screen = (x: number, y: number, z: number, scale = 1) => {
    const unit = new T.Group();
    unit.position.set(x, y, z);
    unit.scale.setScalar(scale);
    part(unit, panel, tint, 0, 0, 0);
    box(unit, shell, 0, 0, .034, .55, .76, .018);
    for (let i = 0; i < 3; i++) box(unit, tint, -.09 + i * .031, .17 - i * .15, .049, .31 - i * .048, .035, .018);
    tool.add(unit);
    return unit;
  };

  switch (id) {
    case "kitsu":
      for (const x of [-.40, .40]) {
        ring(x, 0, 0, .21);
        box(tool, tint, x, -.22, 0, .075, .20, .075);
      }
      chip(0, 0, .17, 1.22);
      break;
    case "doc":
      for (let i = -1; i <= 1; i++) screen(i * .38, i * .17, -.19 * Math.abs(i), .72).rotation.y = i * -.4;
      break;
    case "patch":
      box(tool, tint, 0, 0, 0, .39, .39, .22, true);
      box(tool, shell, 0, 0, .12, .25, .25, .035);
      for (const x of [-.31, .31]) {
        for (const y of [-.14, 0, .14]) box(tool, tint, x, y, 0, .23, .035, .04);
      }
      break;
    case "ghost":
      for (let i = 0; i < 3; i++) ring(0, i * .13 - .2, 0, .3 + i * .14).rotation.x = Math.PI * .4;
      break;
    case "lens":
      ring(0, 0, 0, .54);
      ring(0, 0, .14, .37);
      chip(0, 0, .21, .77);
      break;
    case "riot":
      for (let i = -1; i <= 1; i++) screen(i * .39, Math.cos(i * 2) * .19, -.24 * Math.abs(i), .53).rotation.z = -.16 * i;
      break;
    case "wire":
      for (let i = 0; i < 4; i++) {
        chip((i - 1.5) * .33, Math.sin(i * 1.7) * .16, 0, .66);
        if (i < 3) box(tool, tint, (i - 1) * .33, Math.sin(i * 1.7 + .85) * .10, 0, .43, .022, .026);
      }
      break;
    case "moth":
      ring(0, 0, 0, .61);
      ring(0, 0, 0, .56).rotation.y = Math.PI / 2;
      chip(0, 0, 0);
      break;
    case "vega":
      screen(0, 0, 0);
      for (const x of [-.53, .53]) ring(x, .04, 0, .23);
      break;
    case "noir":
      screen(0, .02, 0, .83);
      ring(.24, .16, .16, .37);
      box(tool, tint, .45, -.135, .14, .35, .09, .062).rotation.z = -.68;
      break;
  }
  return tool;
}

export class StageEffects {
  private root = new T.Group();
  private tint = glow("#9ef4ff");
  private packet = part(this.root, diamond, this.tint, 0, 0, 0);
  private pages = Array.from({ length: 4 }, () => part(this.root, panel, this.tint, 0, 0, 0));
  private waves = Array.from({ length: 3 }, () => part(this.root, ringShape, this.tint, 0, 0, 0));
  private sparks = Array.from({ length: 12 }, () => part(this.root, bead, this.tint, 0, 0, 0));
  private badge = new T.Group();
  private tools = new Map(CREW_IDS.map(id => [id, roleTool(id)]));

  constructor(scene: T.Scene) {
    this.root.name = "action-effects";
    scene.add(this.root);
    this.root.add(this.badge, ...this.tools.values());
    box(this.badge, this.tint, -.16, -.08, 0, .31, .095, .055).rotation.z = -.63;
    box(this.badge, this.tint, .13, .03, 0, .51, .095, .055).rotation.z = .79;
    this.hide();
  }

  hide() {
    this.root.visible = false;
  }

  update(event: HeistEvent, crew: CrewId, actor: T.Vector3, target: T.Vector3, heading: number, p: number) {
    const action = event.action;
    this.root.visible = true;
    this.root.children.forEach(node => { node.visible = false; });
    this.tint.color.set(action === "bust" || action === "drop" || (action === "verify" && !event.ok) || action === "flag"
      ? warn : action === "clear" || action === "approve" ? ok : CREW_INFO[crew].color);

    const shape = Math.sin(p * Math.PI);
    const handX = actor.x + Math.sin(heading) * .8;
    const handZ = actor.z + Math.cos(heading) * .8;
    const from = new T.Vector3(handX, 1.36, handZ);
    const beam = new T.Vector3(target.x, 1.42, target.z);
    const packet = (x: number, y: number, z: number, size = 1) => {
      this.packet.visible = true;
      this.packet.position.set(x, y, z);
      this.packet.rotation.set(p * 4, p * 13, p * 3);
      this.packet.scale.setScalar(size);
    };
    const waves = (x: number, y: number, z: number, size: number, floor = true) => {
      this.waves.forEach((mesh, i) => {
        mesh.visible = true;
        const t = (p + i / 3) % 1;
        mesh.position.set(x, y + (floor ? .011 * i : 0), z);
        mesh.rotation.set(floor ? Math.PI / 2 : 0, 0, 0);
        mesh.scale.setScalar(Math.max(.1, size * t));
      });
    };
    const tool = () => {
      const mesh = this.tools.get(crew)!;
      mesh.visible = true;
      mesh.position.set(handX, 1.30 + shape * .21, handZ);
      mesh.rotation.set(-.22 + .16 * shape, Math.sin(p * 6) * .38, 0);
      mesh.scale.setScalar(ease(p * 6) * (.94 + .34 * shape));
    };
    const burst = (x: number, y: number, z: number, phase: number) => {
      this.sparks.forEach((mesh, i) => {
        mesh.visible = true;
        const angle = i * 2.399;
        const r = (.57 + (i % 4) * .23) * phase;
        mesh.position.set(x + Math.cos(angle) * r, y + phase * (.25 + (i % 4) * .16), z + Math.sin(angle) * r);
        mesh.rotation.set(angle, phase * 6, 0);
        mesh.scale.setScalar(Math.max(.03, 1 - phase));
      });
    };
    const badge = (x: number, y: number, z: number) => {
      this.badge.visible = true;
      this.badge.position.set(x, y, z);
      this.badge.scale.setScalar(ease(p * 4) * .78);
    };

    switch (action) {
      case "enter":
        waves(actor.x, .064, actor.z, .94);
        if (p < .72) burst(actor.x, .18, actor.z, p);
        break;
      case "approach":
        waves(target.x, .045, target.z, 1.35);
        packet(target.x, 1.32 + shape * .35, target.z, .48 + shape * .38);
        break;
      case "seed":
        this.pages.forEach((mesh, i) => {
          const flow = ease(p * 1.68 - i * .15);
          mesh.visible = true;
          mesh.position.set(beam.x + (from.x - beam.x) * flow + (i - 1.5) * .23, 1.26 + i * .14 + shape * .65,
            beam.z + (from.z - beam.z) * flow);
          mesh.rotation.set(-.24, i * .2 + p * 3, -.29 + i * .14);
          mesh.scale.setScalar(.39 + shape * .20);
        });
        break;
      case "case":
        tool();
        waves(actor.x, .05, actor.z, 1.14);
        break;
      case "bust":
        waves(target.x, 1.35, target.z + .11, .89, false);
        this.pages.slice(0, 2).forEach((mesh, i) => {
          mesh.visible = true;
          mesh.position.set(beam.x, 1.49, beam.z + .18);
          mesh.rotation.set(0, 0, i ? -.78 : .78);
          mesh.scale.set(.18, .91, .8);
        });
        burst(beam.x, 1.25, beam.z, p);
        break;
      case "peek":
        tool();
        this.pages.forEach((mesh, i) => {
          const fan = .35 + ease(p * 4) * i * .15;
          mesh.visible = true;
          mesh.position.set(handX + (i - 1.5) * fan, 1.51 + i * .12, handZ + i * .10);
          mesh.rotation.set(-.23, (i - 1.5) * .22, (i - 1.5) * .09);
          mesh.scale.setScalar(.56);
        });
        break;
      case "grab": {
        const flow = ease((p - .13) * 1.3);
        if (p < .48) tool();
        beam.lerp(from, flow);
        packet(beam.x, beam.y + .70 * Math.sin(flow * Math.PI), beam.z, 1.1 - flow * .38);
        burst(beam.x, beam.y, beam.z, p);
        break;
      }
      case "exit":
        waves(actor.x, .049, actor.z, .95);
        if (p > .55) packet(actor.x, .65 + shape * .59, actor.z, .55 * (1 - p));
        break;
      case "verify":
        tool();
        packet(handX, 1.28, handZ, .83);
        waves(handX, 1.12 + ease(p) * .76, handZ, .68);
        if (event.ok && p > .51) badge(handX, 2.31, handZ);
        break;
      case "drop":
        packet(handX + p * .74, 1.52 - p ** 2 * 1.4, handZ, Math.max(.03, 1 - p));
        if (p > .5) burst(handX + p * .74, .18, handZ, (p - .5) * 2);
        break;
      case "clear":
        badge(handX, 1.18 + shape * 1.08, handZ);
        waves(handX, .048, handZ, 1.45);
        burst(handX, 1.65, handZ, p);
        break;
      case "search":
        tool();
        waves(handX, 1.45, handZ + .18, 1.38, false);
        if (p > .31) burst(handX, 1.45, handZ, (p - .31) / .69);
        break;
      case "message": {
        const flow = ease((p - .08) * 1.16);
        const flight = from.clone().lerp(beam, flow);
        const short = from.distanceTo(beam) < 1.05;
        flight.y += Math.sin(flow * Math.PI) * (short ? .7 : 1.8);
        const envelope = this.pages[0];
        envelope.visible = p < .88;
        envelope.position.copy(flight);
        envelope.scale.set(1.36, .53, 1);
        envelope.rotation.set(-.22 + shape * .3, p * 4.8, -.24 * shape);
        if (p > .69) waves(beam.x, .057, beam.z, 1.15);
        if (p < .18) burst(from.x, 1.45, from.z, p * 4.5);
        break;
      }
      case "draft":
        tool();
        this.pages.slice(0, 3).forEach((mesh, i) => {
          const flow = ease(p * 1.5 - i * .12);
          mesh.visible = true;
          mesh.position.set(handX + (i - 1) * (.82 - flow * .63), 1.42 + i * .19 + shape * .35, handZ + .45);
          mesh.rotation.set(-.26, (i - 1) * (.58 - flow * .35), (i - 1) * .12);
          mesh.scale.setScalar(.61 + flow * .14);
        });
        if (p > .55) packet(handX, 2.26 + shape * .25, handZ, .72);
        break;
      case "flag":
        tool();
        this.pages.slice(0, 2).forEach((mesh, i) => {
          mesh.visible = p > .22;
          mesh.position.set(handX, 1.92 + shape * .51, handZ + .31);
          mesh.rotation.set(.05, 0, i ? -.79 : .79);
          mesh.scale.set(.15, Math.max(.06, shape) * .95, 1);
        });
        if (p > .32) burst(handX, 1.98, handZ, (p - .32) / .68);
        break;
      case "approve":
        tool();
        badge(handX, 1.62 + ease(p) * .88, handZ + .25);
        waves(handX, 1.53 + p, handZ, 1.43, false);
        break;
      case "publish":
        tool();
        packet(actor.x, 1.55 + ease(p) * 2.11, actor.z, 1.02 + shape);
        waves(actor.x, 2 + p, actor.z, 3.6, false);
        burst(actor.x, 2.2 + p * 1.4, actor.z, clamp(p * 1.2));
        break;
    }
  }
}
