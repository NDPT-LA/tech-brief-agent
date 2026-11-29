import * as T from "three";
import { CREW_INFO, CREW_IDS, type CrewId } from "../crew";
import { clamp, ease } from "../choreography";
import type { HeistEvent } from "../types";
import { box, glow, part } from "./meshes";

const ringShape = new T.TorusGeometry(1, .035, 8, 40);
const diamond = new T.OctahedronGeometry(.28);
const diamondEdges = new T.EdgesGeometry(diamond);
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
      {
        const lock = new T.Group();
        lock.position.z = .17;
        const frame = new T.LineSegments(diamondEdges, new T.LineBasicMaterial({ color: CREW_INFO[id].color, toneMapped: false }));
        lock.add(frame);
        part(lock, diamond, glow("#fff6fb"), 0, 0, 0, .27);
        tool.add(lock);
      }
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
  const original = tool.children.map(node => ({
    node, position: node.position.clone(), rotation: node.rotation.clone(), scale: node.scale.clone(),
  }));
  const animate = (p: number) => {
    const pulse = ease((p - .18) / .34);
    original.forEach(({node, position, rotation, scale}, i) => {
      const sway = Math.sin(p * 9 - i * .43);
      node.position.copy(position);
      node.rotation.copy(rotation);
      node.scale.copy(scale);
      switch (id) {
        case "kitsu":
          node.position.x *= 1.52 - .73 * pulse;
          node.rotation.z += i < 4 ? 0 : p * 5;
          break;
        case "doc":
          node.position.x *= .27 + 1.06 * ease(p * 3.1);
          node.rotation.y += (i - 1) * .28 * pulse;
          node.position.y += sway * .095;
          break;
        case "patch":
          if (i > 1) node.position.x *= 1.65 - .65 * pulse;
          node.position.z += i < 2 ? .16 * sway : 0;
          break;
        case "ghost":
          node.rotation.y += p * (4 + i * 1.4);
          node.scale.multiplyScalar(.7 + .25 * (1 + sway));
          break;
        case "lens":
          node.position.z += (i + 1) * p * .23;
          node.scale.multiplyScalar(i < 2 ? 1.38 - .54 * pulse : .9 + .25 * pulse);
          break;
        case "riot":
          node.position.y += .20 * sway;
          node.rotation.z += .28 * sway;
          break;
        case "wire":
          node.position.y += .09 * sway;
          if (i % 2 === 0) node.scale.multiplyScalar(.62 + ease((p * 2 - i * .14 + 1) % 1) * .65);
          break;
        case "moth":
          if (i === 0) node.position.y += .79 * p - .38;
          if (i === 1) node.rotation.y += p * 5;
          if (i === 2) node.rotation.z += p * 8;
          break;
        case "vega":
          if (i) {
            node.position.x *= 1 + 1.25 * pulse;
            node.rotation.y += -1 + p * 3.7;
          }
          break;
        case "noir":
          if (i) node.position.x -= .72 * pulse;
          if (i === 0) node.rotation.y += .42 - .42 * pulse;
          break;
      }
    });
  };
  return { tool, animate };
}

function lightHalo() {
  const image = document.createElement("canvas");
  image.width = image.height = 64;
  const ctx = image.getContext("2d")!;
  const gradient = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(.25, "#ffffff70");
  gradient.addColorStop(.63, "#ffffff20");
  gradient.addColorStop(1, "#ffffff00");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new T.Sprite(new T.SpriteMaterial({
    map: new T.CanvasTexture(image), blending: T.AdditiveBlending,
    transparent: true, depthWrite: false, toneMapped: false,
  }));
}

export class StageEffects {
  private root = new T.Group();
  private tint = glow("#9ef4ff");
  private packet = part(this.root, diamond, this.tint, 0, 0, 0);
  private pages = Array.from({ length: 4 }, () => part(this.root, panel, this.tint, 0, 0, 0));
  private waves = Array.from({ length: 3 }, () => part(this.root, ringShape, this.tint, 0, 0, 0));
  private sparks = Array.from({ length: 12 }, () => part(this.root, bead, this.tint, 0, 0, 0));
  private badge = new T.Group();
  private halo = lightHalo();
  private tools = new Map(CREW_IDS.map(id => [id, roleTool(id)]));

  constructor(scene: T.Scene) {
    this.root.name = "action-effects";
    scene.add(this.root);
    this.root.add(this.badge, this.halo, ...[...this.tools.values()].map(({tool}) => tool));
    box(this.badge, this.tint, -.16, -.08, 0, .31, .095, .055).rotation.z = -.63;
    box(this.badge, this.tint, .13, .03, 0, .51, .095, .055).rotation.z = .79;
    this.hide();
  }

  hide() {
    this.root.visible = false;
  }

  update(event: Pick<HeistEvent, "action" | "ok">, crew: CrewId, actor: T.Vector3, target: T.Vector3, heading: number, p: number) {
    const action = event.action;
    this.root.visible = true;
    this.root.children.forEach(node => { node.visible = false; });
    this.tint.color.set(action === "bust" || action === "drop" || (action === "verify" && !event.ok) || action === "flag"
      ? warn : action === "clear" || action === "approve" ? ok : CREW_INFO[crew].color);

    const shape = Math.sin(p * Math.PI);
    const reveal = ease((p - .09) / .30);
    const fade = 1 - ease((p - .76) / .24);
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
        const t = clamp(p * 1.42 - i * .16);
        const crest = Math.sin(Math.PI * t);
        mesh.position.set(x, y + (floor ? .011 * i : 0), z);
        mesh.rotation.set(floor ? Math.PI / 2 : 0, 0, 0);
        mesh.scale.setScalar(Math.max(.001, size * ease(t) * crest));
      });
    };
    const tool = () => {
      const { tool: mesh, animate } = this.tools.get(crew)!;
      mesh.visible = true;
      animate(p);
      mesh.position.set(handX, 1.00 + shape * .14, handZ);
      mesh.rotation.set(-.22 + .16 * shape, Math.sin(p * 6) * .38, 0);
      mesh.scale.setScalar(reveal * fade * (1.0 + .30 * shape));
      this.halo.visible = true;
      this.halo.position.copy(mesh.position);
      this.halo.scale.setScalar(2 + .75 * shape);
      this.halo.material.color.copy(this.tint.color);
      this.halo.material.opacity = reveal * fade * (.26 + .17 * shape);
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
        tool();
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
        if (p < .76) tool();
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
