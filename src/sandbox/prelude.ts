/** Runs inside the sandbox before the proposal, and gives it `pen` and `world`. Documented in agents/proposer.md. */
export const PRELUDE = String.raw`
(() => {
  let a = SEED | 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  delete globalThis.Date;

  let idea, me = {}, draw = [], ask = [], frames = [];
  const move = (q) => {
    let [x, y] = q;
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i], px = x * f.sx, py = y * f.sy;
      x = f.x + px * f.c - py * f.s;
      y = f.y + px * f.s + py * f.c;
    }
    return [x, y];
  };
  const scale = () => frames.reduce((k, f) => k * Math.abs(f.sy), 1);
  const pen = {
    line(points, o = {}) {
      if (!Array.isArray(points)) throw new Error("pen.line needs a list of [x, y] points");
      draw.push(["line", points.map(move), { ...o, width: (o.width ?? 5) * Math.min(1, scale()) }]);
    },
    oval(x, y, rx, ry = rx, o = {}) {
      if (typeof ry === "object") { o = ry; ry = rx; }
      const n = 18;
      pen.line(Array.from({ length: n + 1 }, (_, i) => [x + Math.cos(i / n * 6.2832) * rx, y + Math.sin(i / n * 6.2832) * ry]), o);
    },
    text(text, x, y, o = {}) {
      draw.push(["text", text, { ...o, size: (o.size ?? 22) * scale() }, move([x, y])]);
    },
    at(x, y, o, inside) {
      if (typeof o === "function") { inside = o; o = {}; }
      const k = o.scale ?? 1, r = o.rotate ?? 0;
      frames.push({ x, y, sx: k * (o.flip ? -1 : 1), sy: k, c: Math.cos(r), s: Math.sin(r) });
      inside();
      frames.pop();
    },
  };
  const world = {};
  for (const what of ["gravity", "speed", "size", "dark", "jump", "turn", "act", "emote", "say", "drop"])
    world[what] = (...args) => { ask.push([what, ...args]); };
  const LOOP = 4000, mod = (n, m) => ((n % m) + m) % m;
  /** A fixed spot in the landscape for a spot on the screen, and back. */
  world.placeAt = (screenX) => screenX + world.pan;
  world.screenX = (place) => mod(place - world.pan + (LOOP - world.W) / 2, LOOP) - (LOOP - world.W) / 2;

  globalThis.__load = (o) => {
    if (!o || typeof o !== "object") throw new Error("the code must be one object: ({ ghost(me, pen, world) {}, step(me, world, dt) {}, draw(me, pen, world) {} })");
    for (const f of ["ghost", "draw"]) if (typeof o[f] !== "function") throw new Error(f + "(me, pen, world) is missing");
    idea = o;
  };
  globalThis.__run = (name, view, dt) => {
    Object.assign(world, JSON.parse(view));
    draw = []; ask = []; frames = [];
    if (name === "start") { me = {}; idea.start?.(me, world); }
    if (name === "step") { idea.step?.(me, world, dt); idea.draw(me, pen, world); }
    if (name === "ghost") idea.ghost(me, pen, world);
    return JSON.stringify({ draw, ask });
  };
})();
`;
