// Runs the original prototype page in a pretend browser with a clock we control.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import type { Input } from "../src/engine/world.ts";
import { recorder } from "./recorder.ts";

const html = readFileSync(join(import.meta.dirname, "../prototype/index.html"), "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)![1];

export function runPrototype(o: { W: number; H: number; dark: boolean; calm: boolean; random: () => number }) {
  const { pen, take } = recorder();
  const root = { style: { colorScheme: "" } };
  const dark = () => (root.style.colorScheme ? root.style.colorScheme === "dark" : o.dark);
  const element = (extra = {}): any => ({
    style: {}, dataset: {}, classList: { toggle() {} }, textContent: "", innerHTML: "", hidden: false,
    setAttribute() {}, append() {}, remove() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: o.W, height: o.H }), getContext: () => pen, ...extra,
  });
  const byId = new Map<string, any>();
  const get = (id: string) => byId.get(id) ?? byId.set(id, element()).get(id);
  // What the page's HTML says before the script runs.
  get("t").textContent = html.match(/<h1 id="t">(.*?)<\/h1>/)![1];
  get("s").textContent = html.match(/<p id="s">(.*?)<\/p>/)![1];
  get("tip").hidden = true;
  const acts = ["walk", "dance", "panic"].map((m) => element({ dataset: { m } }));
  const COLOURS: Record<string, [string, string]> = {
    "var(--ink)": ["rgb(27, 25, 22)", "rgb(255, 242, 207)"],
    "var(--ground)": ["rgb(242, 96, 60)", "rgb(201, 69, 43)"],
  };

  let now = 0, frame: ((n: number) => void) | null = null, id = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  const context = vm.createContext({
    document: {
      getElementById: get, documentElement: root, body: { append() {} },
      createElement: () => element(), querySelectorAll: () => acts,
    },
    matchMedia: (q: string) => ({ matches: q.includes("reduced-motion") && o.calm, addEventListener() {} }),
    getComputedStyle: (e: any) => ({ color: COLOURS[e.style.color][dark() ? 1 : 0] }),
    requestAnimationFrame: (f: (n: number) => void) => void (frame = f),
    setTimeout: (run: () => void, ms: number) => (timers.set(++id, { at: now + ms, run }), id),
    clearTimeout: (i: number) => timers.delete(i),
    performance: { now: () => now },
    MutationObserver: class { observe() {} },
    ResizeObserver: class { observe() {} },
    navigator: { userActivation: { hasBeenActive: false } },
    devicePixelRatio: 1,
    window: {},
    random: o.random,
  });
  vm.runInContext("Math.random = random;" + script, context);

  const pointer = (at: number[]) => ({ clientX: at[0], clientY: at[1], pointerId: 1, button: 0 });
  let last = [0, 0];
  return {
    input(i: Input) {
      const c = get("c");
      switch (i.type) {
        case "down": get("pen" + i.c).onclick(); return c.onpointerdown(pointer((last = i.at)));
        case "move": return i.p.forEach((q) => c.onpointermove(pointer((last = q))));
        case "up": return c.onpointerup(pointer(last));
        case "act": return acts.find((a) => a.dataset.m === i.act).onclick();
        case "origin": return get("replay").onclick();
        case "yes": case "no":
          if (get("tip").hidden) throw new Error("Nobody can click a hidden tag");
          return get(i.type).onclick();
        case "undo": case "go": case "fresh": return get(i.type).onclick();
        default: throw new Error("The prototype has no " + i.type);
      }
    },
    /** Moves the clock and returns what was drawn, what the page says and what the tag says. */
    step(ms: number) {
      now += ms;
      for (const [k, t] of [...timers].sort((a, b) => a[1].at - b[1].at || a[0] - b[0]))
        if (t.at <= now && timers.delete(k)) t.run();
      const f = frame!;
      take();
      f(now);
      return {
        calls: take(),
        caption: { title: get("t").textContent, sub: get("s").textContent },
        tip: get("tip").hidden ? null : [get("tipT").textContent, get("tip").style.left, get("tip").style.top],
      };
    },
  };
}
