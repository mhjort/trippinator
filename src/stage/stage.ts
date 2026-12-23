// Draws the figures of popped-up pages with three.js and copies them onto the page. One picture buffer serves every canvas.
import { ColorManagement, LinearSRGBColorSpace, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { type Camera, depthOf, lane, small } from "../engine/depth.ts";
import type { Hero } from "../engine/hero.ts";
import { radius } from "../engine/physics.ts";
import type { Bodies, Pen } from "../engine/render.ts";
import type { Prop, World } from "../engine/world.ts";
import { Figure } from "./figure.ts";

/** More figures than that are thrown away when nobody has seen them for a while. */
const KEEP = 24, BIGGEST = 4096;

/** A thing, as something that has a body. */
const standing = (o: Prop): Hero => ({
  ss: o.ss.map((s) => ({ ...s, seg: [] })), w: o.w, h: o.h, B: { x: 0, y: 0, r: 0, b: 0, w: 0, h: 0, cx: 0, cy: 0 }, legs: false,
  x: 0, y: 0, k: 1, goal: 1, vy: 0, t: 0, age: 0, face: 1, act: "stand", state: "live", sq: 0, tilt: 0, bob: 0, twitch: 0, dx: 0, air: false, jx: 0, spin: 0,
});

/** Null where there is no WebGL: the figures then stay cut out of paper. */
export function createBodies(): Bodies | null {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    return null;
  }
  ColorManagement.enabled = false;
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(0, 0);
  let lost = false;
  renderer.domElement.addEventListener("webglcontextlost", (e) => (e.preventDefault(), (lost = true)));
  renderer.domElement.addEventListener("webglcontextrestored", () => (lost = false));

  const scene = new Scene(), eye = new PerspectiveCamera(), figures = new Map<object, { figure: Figure; used: number }>(), things = new WeakMap<Prop["ss"], Hero>();
  let time = 0, wide = 0, high = 0;
  const figureOf = (key: object) => {
    let f = figures.get(key);
    if (!f) figures.set(key, (f = { figure: new Figure(), used: 0 }));
    f.used = time;
    return f.figure;
  };
  const tidy = () => {
    if (figures.size <= KEEP) return;
    for (const [key, f] of figures) if (f.used < time - 200 || figures.size > KEEP * 4) (f.figure.clear(), figures.delete(key));
  };

  return {
    ready: () => !lost,
    paint(g: Pen, w: World, c: Camera, alpha: number) {
      const { W, H, G } = w, m = g.getTransform(), scale = Math.min(Math.hypot(m.a, m.b), BIGGEST / W, BIGGEST / H, (devicePixelRatio || 1) * 3);
      const x = Math.max(1, Math.round(W * scale)), y = Math.max(1, Math.round(H * scale));
      // It only grows: pictures of other sizes use a corner of it.
      if (x > wide || y > high) renderer.setSize((wide = Math.max(wide, x)), (high = Math.max(high, y)), false);
      renderer.setViewport(0, 0, x, y);
      renderer.setScissor(0, 0, x, y);
      renderer.setScissorTest(true);
      time++;
      scene.clear();

      const { D, pivot } = c;
      /** Stands at a spot of the flat page, at depth z. Further back it is larger, so that it looks the same. */
      const put = (f: Figure, sx: number, sy: number, z: number, k = 1) => {
        const near = (D - z) / D;
        if (w.wide) {
          // Who can walk to the back gets smaller there.
          const s = small(z);
          [sx, sy, k] = [W / 2 + (sx - W / 2) * s, G + (sy - G) * s, k * s];
        }
        f.group.position.set((sx - W / 2) * near, (H / 2 - sy) * near, z);
        f.group.scale.setScalar(near * k);
        scene.add(f.group);
      };
      const body = (key: object, h: Hero, sx: number, sy: number, z: number) => {
        const f = figureOf(key);
        f.update(h, w, { yaw: h.yaw ?? (h.face < 0 ? Math.PI : 0), k: h.k, line: 1 / Math.sqrt(h.k), thick: c.amount, sx: 1 + h.sq, sy: 1 - h.sq, tilt: h.tilt, ...(h.roll && { roll: h.roll.a, radius: radius(h) }) });
        put(f, sx + h.dx, sy - h.bob, z);
      };
      for (const o of w.props) {
        const z = lane(w, o), k = o.k ?? 1;
        if (o.body) {
          body(o.body, { ...o.body, tilt: o.body.tilt + (o.tilt ?? 0), k: o.body.k * k, sq: o.body.sq + o.sq }, o.x, o.y, z);
          continue;
        }
        let h = things.get(o.ss);
        if (!h) things.set(o.ss, (h = standing(o)));
        h.ss.forEach((s, i) => Object.assign(s, { c: o.ss[i].c, in: o.ss[i].in }));
        const f = figureOf(o.ss);
        f.update(h, w, { yaw: 0, k, line: 1, thick: c.amount, sx: (1 + o.sq) * (o.kx ?? 1), sy: (1 - o.sq) * (o.ky ?? 1), tilt: o.tilt ?? 0 });
        put(f, o.x, o.y, z);
      }
      if (w.mate && w.on.has("mate")) body(w.mate, w.mate, w.mate.x, w.mate.y, w.wide ? depthOf(w, w.mate) : -30);
      if (w.hero && !w.away) body(w.hero, w.hero, w.hero.x, w.hero.y, depthOf(w, w.hero));

      eye.fov = (2 * Math.atan(H / 2 / D) * 180) / Math.PI;
      eye.aspect = W / H;
      eye.near = D / 20;
      eye.far = D * 4;
      eye.updateProjectionMatrix();
      eye.rotation.set(-c.pitch, c.yaw, 0, "YXZ");
      eye.position.set(-pivot[0], pivot[1], D).applyEuler(eye.rotation);
      eye.position.x += pivot[0];
      eye.position.y -= pivot[1];
      renderer.render(scene, eye);

      g.save();
      g.globalAlpha *= alpha;
      g.drawImage(renderer.domElement, 0, high - y, x, y, 0, 0, W, H);
      if (w.style === "neon") glow(g, x, y);
      g.restore();
      tidy();

      function glow(g: Pen, x: number, y: number) {
        // The same picture, very small and so blurred, laid over it as light.
        const s = (soft ??= new OffscreenCanvas(1, 1)), a = Math.ceil(W / 9), b = Math.ceil(H / 9);
        [s.width, s.height] = [a, b];
        s.getContext("2d")!.drawImage(renderer.domElement, 0, high - y, x, y, 0, 0, a, b);
        g.globalCompositeOperation = "lighter";
        g.globalAlpha *= 0.55;
        g.drawImage(s, 0, 0, a, b, 0, 0, W, H);
      }
    },
  };
}
let soft: OffscreenCanvas | undefined;
