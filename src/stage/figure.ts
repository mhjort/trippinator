// A puffed-up drawing as three.js meshes that move like the flat one.
import { BackSide, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, ShaderMaterial } from "three";
import { jitter, type Point } from "../engine/geometry.ts";
import { type Hero, posed } from "../engine/hero.ts";
import { palette, penColour } from "../engine/render.ts";
import { LOOKS } from "../engine/styles.ts";
import { PEN, type World } from "../engine/world.ts";
import { type Body, puff, type Wire } from "./puff.ts";

const FILLS = ["flat", "hatch", "wash", "carved", "dots", "shadow", "glow"] as const;
/** Light in few steps, as if it was coloured in and not photographed. Every style has its own way to do that, as on the flat page. */
const skinOf = () => new ShaderMaterial({
  side: DoubleSide,
  uniforms: { colour: { value: new Color() }, paper: { value: new Color() }, fill: { value: 0 }, grain: { value: 1 } },
  vertexShader: `varying vec3 n, at; void main() { n = normalMatrix * normal; at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 colour, paper; uniform int fill; uniform float grain; varying vec3 n, at;
    float soft(float edge, float v) { float w = max(fwidth(v), 0.001); return smoothstep(edge - w, edge + w, v); }
    void main() {
      vec3 m = normalize(n);
      float l = dot(m, normalize(vec3(-0.45, 0.75, 0.6))), lit = soft(0.04, l), shine = soft(0.945, l);
      vec2 p = at.xy * grain;
      vec3 dark = colour * vec3(0.71, 0.7, 0.74), c = mix(dark, colour, lit);
      if (fill == 0) c = mix(c, vec3(1.0), 0.34 * shine);
      else if (fill == 1) {
        // Pen strokes, and across them where there is no light.
        float a = abs(fract((p.x + p.y) / 7.0) - 0.5), b = abs(fract((p.x - p.y) / 7.0) - 0.5);
        c = mix(paper, colour, 0.32);
        c = mix(c, colour, 0.85 * (1.0 - soft(0.14, a)) * (1.0 - shine));
        c = mix(c, colour * 0.4, 0.8 * (1.0 - soft(0.13, b)) * (1.0 - soft(0.22, l)));
      } else if (fill == 2) {
        float spots = sin(p.x * 0.045 + sin(p.y * 0.06) * 2.0) * sin(p.y * 0.05 + sin(p.x * 0.04) * 2.0);
        c = mix(paper, colour, 0.62 + 0.14 * smoothstep(-0.2, 0.3, spots) + 0.24 * (1.0 - smoothstep(-0.5, 0.6, l)));
      } else if (fill == 3) {
        // The knife went through where the light falls.
        float a = abs(fract((p.x * 0.5 + p.y) / 11.0) - 0.5), gap = soft(0.7, sin(p.x * 0.05 + floor((p.x * 0.5 + p.y) / 11.0) * 2.4) + l);
        c = mix(colour, paper, 0.8 * (1.0 - soft(0.1, a)) * gap * lit);
      } else if (fill == 4) {
        vec2 q = fract(vec2(p.x + p.y, p.x - p.y) / 10.0) - 0.5;
        c = mix(colour, colour * 0.45, (1.0 - soft(0.44 * smoothstep(0.55, -0.5, l), length(q))));
        c = mix(c, vec3(1.0), 0.7 * shine);
      } else if (fill == 5) c = colour * (0.84 + 0.16 * smoothstep(-0.4, 0.7, l));
      else {
        // Glass with light in it, brightest at the edge.
        float rim = pow(1.0 - abs(m.z), 1.6);
        c = mix(paper, colour, 0.26 + 0.6 * rim) + 0.25 * shine;
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
});
/** The skin once more, a little larger and seen from inside: a contour from every side. It shivers like a line. */
const contourOf = () => new ShaderMaterial({
  side: BackSide,
  uniforms: { colour: { value: new Color() }, wide: { value: PEN }, beat: { value: 0 } },
  vertexShader: `uniform float wide, beat;
    void main() {
      float s = sin(position.x * 0.09 + beat * 2.1) + sin(position.y * 0.11 + beat * 4.3) + sin(position.z * 0.13 + beat);
      vec4 at = modelViewMatrix * vec4(position + normal * wide * (1.0 + 0.13 * s), 1.0);
      // A little further away, on the same line of sight: else it breaks through the skin at the seam.
      at.xyz *= 1.0 + 14.0 / length(at.xyz);
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `uniform vec3 colour; void main() { gl_FragColor = vec4(colour, 1.0); }`,
});
const lineOf = () => new ShaderMaterial({
  uniforms: { colour: { value: new Color() } },
  vertexShader: `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 colour; void main() { gl_FragColor = vec4(colour, 1.0); }`,
});

interface Part { mesh: Mesh<BufferGeometry, ShaderMaterial>; hull?: Mesh<BufferGeometry, ShaderMaterial>; update(h: Hero, w: World, k: number): void }

function bodyPart(b: Body): Part {
  const { xy, z, normal, tri } = b.skin, N = xy.length, copies = b.twice && b.off ? [1, -1] : [0], halves = copies.flatMap((o) => [[o, 1], [o, -1]]);
  const spots = new BufferAttribute(new Float32Array(N * 3 * halves.length), 3), normals = new Float32Array(N * 3 * halves.length), index: number[] = [];
  halves.forEach(([, side], c) => {
    normal.forEach((v, i) => normals.set([v[0], -v[1], v[2] * side], (c * N + i) * 3));
    for (let i = 0; i < tri.length; i += 3) index.push(c * N + tri[i], c * N + tri[i + (side > 0 ? 1 : 2)], c * N + tri[i + (side > 0 ? 2 : 1)]);
  });
  const g = new BufferGeometry().setAttribute("position", spots).setAttribute("normal", new BufferAttribute(normals, 3)).setIndex(index);
  const mesh = new Mesh(g, skinOf()), hull = b.contour ? new Mesh(g, contourOf()) : undefined;
  mesh.frustumCulled = false;
  if (hull) hull.frustumCulled = false;
  return {
    mesh, hull,
    update(h, w, k) {
      const now = posed(h, b.n, w.T, xy, () => 0);
      halves.forEach(([o, side], c) => now.forEach((q, i) => spots.setXYZ(c * N + i, q[0], -q[1], (o ? o * b.off : b.off) + side * z[i])));
      spots.needsUpdate = true;
      const s = h.ss[b.line];
      const skin = mesh.material.uniforms;
      skin.colour.value.setStyle(b.colour === null ? blank(w, h.ss[b.n].c) : penColour(w, b.colour));
      skin.paper.value.setStyle(palette(w).paper);
      skin.fill.value = FILLS.indexOf(LOOKS[w.style].fill);
      skin.grain.value = 1 / k ** 2;
      if (!hull) return;
      const { colour, wide, beat } = hull.material.uniforms;
      colour.value.setStyle(penColour(w, s.u ? 0 : s.c));
      wide.value = PEN * 0.72 * k * (s.s ?? 1) * LOOKS[w.style].width;
      beat.value = w.calm ? 0 : Math.floor(w.T * 7) % 3;
    },
  };
}

/** Nobody coloured it in: paper, with a breath of the pen's colour. */
function blank(w: World, c: number) {
  const paper = w.style === "scribble" ? new Color(w.dark ? "#2b3a78" : "#fffaf0") : new Color().setStyle(palette(w).paper).lerp(new Color(w.dark ? "#8090c0" : "#ffffff"), w.dark ? 0.16 : 0.6);
  return c ? `#${paper.lerp(new Color().setStyle(penColour(w, c)), 0.3).getHexString()}` : `#${paper.getHexString()}`;
}

const SIDES = 8, CAP = 3;
function wirePart(l: Wire): Part {
  // One rounding of the corners, like the curves of the flat pen.
  const M = l.at.length < 3 ? 2 : (l.at.length - 1) * 2, rings = M + CAP * 2, copies = l.twice ? [1, -1] : [1];
  const spots = new BufferAttribute(new Float32Array(rings * SIDES * 3 * copies.length), 3), index: number[] = [];
  copies.forEach((_, c) => {
    for (let i = 0; i < rings - 1; i++)
      for (let j = 0; j < SIDES; j++) {
        const a = (c * rings + i) * SIDES + j, b = (c * rings + i) * SIDES + ((j + 1) % SIDES);
        index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
  });
  const material = lineOf();
  material.side = DoubleSide;
  const mesh = new Mesh(new BufferGeometry().setAttribute("position", spots).setIndex(index), material);
  mesh.frustumCulled = false;
  return {
    mesh,
    update(h, w, k) {
      const s = h.ss[l.n], f = w.calm ? 0 : (Math.floor(w.T * 7) % 3) + 1, shake = 1.4 * LOOKS[w.style].shake, wide = k * LOOKS[w.style].width;
      const now = posed(h, l.n, w.T, l.at.map((i) => s.p[i]), (i) => l.at[i]);
      type Ring = [x: number, y: number, z: number, r: number];
      const knots = now.map((q, i): Ring => [q[0] + jitter(i + l.n * 7, f) * shake, -q[1] - jitter(i + l.n * 7, f + 9) * shake, l.z[i], l.r[i] * wide]);
      if (knots.length < 2) knots.push([knots[0][0] + 0.1, knots[0][1], knots[0][2], knots[0][3]]);
      const mix = (a: Ring, b: Ring, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Ring;
      const path = knots.length < 3 ? knots : knots.slice(1).flatMap((b, i) => [mix(knots[i], b, i ? 0.25 : 0), mix(knots[i], b, i === knots.length - 2 ? 1 : 0.75)]);
      let at = 0;
      for (const side of copies) {
        const ring = ([x, y, z, r]: Ring, t: number[], push = 0) => {
          // Two directions across the line: one in the paper, one out of it.
          const flat = Math.hypot(t[0], t[1]) || 1, a = [-t[1] / flat, t[0] / flat, 0], b = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]];
          for (let j = 0; j < SIDES; j++) {
            const c = Math.cos((j / SIDES) * 6.2832) * r, d = Math.sin((j / SIDES) * 6.2832) * r;
            spots.setXYZ(at++, x + a[0] * c + b[0] * d + t[0] * push, y + a[1] * c + b[1] * d + t[1] * push, side * (z + a[2] * c + b[2] * d + t[2] * push));
          }
        };
        const way = (i: number) => {
          const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], n = Math.hypot(...d) || 1;
          return d.map((v) => v / n);
        };
        const cap = (p: Ring, t: number[], end: number) => {
          for (let i = 0; i < CAP; i++) {
            const u = ((end < 0 ? i : CAP - 1 - i) / CAP) * 1.5708;
            ring([p[0], p[1], p[2], p[3] * Math.sin(u)], t, end * p[3] * Math.cos(u));
          }
        };
        cap(path[0], way(0), -1);
        path.forEach((p, i) => ring(p, way(i)));
        cap(path.at(-1)!, way(path.length - 1), 1);
      }
      spots.needsUpdate = true;
      material.uniforms.colour.value.setStyle(penColour(w, s.c));
    },
  };
}

export interface Stance {
  /** 0 looks to the right as it was drawn, half a turn to the left. */
  yaw: number;
  /** Size, and what makes up for it in the width of lines. */
  k: number;
  line: number;
  /** 0 is flat, 1 has its whole body. */
  thick: number;
  sx: number;
  sy: number;
  tilt: number;
  /** A ball turns around its middle. */
  roll?: number;
  radius?: number;
}

/** Somebody who was drawn, with a body. (0, 0) is between the feet and y points up. */
export class Figure {
  readonly group = new Group();
  private leaning = new Group();
  private turning = new Group();
  private made: unknown[] = [];
  private parts: Part[] = [];

  constructor() {
    this.group.add(this.leaning);
    this.leaning.add(this.turning);
  }

  update(h: Hero, w: World, s: Stance) {
    // A new line, a hat, another colour, a wheel or a leg that was taken for an arm.
    const now = h.ss.flatMap((e) => [e.p, e.c, e.in, e.wheel, e.seg[0]?.kind, e.seg[0]?.ph]);
    if (now.length !== this.made.length || now.some((v, i) => v !== this.made[i])) {
      this.clear();
      this.made = now;
      const { bodies, wires } = puff(h.ss);
      this.parts = [...bodies.map(bodyPart), ...wires.map(wirePart)];
      for (const p of this.parts) this.turning.add(...(p.hull ? [p.mesh, p.hull] : [p.mesh]));
    }
    for (const p of this.parts) p.update(h, w, s.line);
    this.leaning.rotation.z = s.roll === undefined ? -s.tilt : -s.roll;
    this.leaning.position.y = s.radius ?? 0;
    this.turning.position.y = s.roll === undefined ? 0 : (-h.h * s.k) / 2;
    this.turning.rotation.y = s.roll === undefined ? s.yaw : 0;
    this.turning.scale.set(s.k * s.sx, s.k * s.sy, s.k * s.sx * Math.max(0.02, s.thick));
  }

  clear() {
    for (const p of this.parts) (p.mesh.geometry.dispose(), p.mesh.material.dispose(), p.hull?.material.dispose());
    this.turning.clear();
    this.parts = [];
    this.made = [];
  }
}
