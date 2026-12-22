import type { Pen } from "../src/engine/render.ts";

/** A pretend canvas context that writes down every drawing call, with the colours and widths in use. */
export function recorder() {
  const calls: string[] = [];
  const fresh = { strokeStyle: "", fillStyle: "", lineWidth: 1, globalAlpha: 1, lineCap: "", lineJoin: "" };
  let state = { ...fresh };
  const stack: (typeof fresh)[] = [];
  const PAINTS: Record<string, (keyof typeof fresh)[]> = {
    stroke: ["strokeStyle", "lineWidth", "globalAlpha", "lineCap", "lineJoin"],
    fill: ["fillStyle", "globalAlpha"],
    fillRect: ["fillStyle", "globalAlpha"],
  };
  const pen = new Proxy({} as Record<string, unknown>, {
    get(_, name: string) {
      if (name in state) return state[name as keyof typeof fresh];
      return (...args: (number | string)[]) => {
        if (name === "save") stack.push({ ...state });
        if (name === "restore") state = stack.pop()!;
        const paint = (PAINTS[name] ?? []).map((k) => (k === "globalAlpha" ? Number(state[k]).toFixed(9) : state[k]));
        calls.push([name, ...args.map((a) => typeof a === "string" ? a : (Math.round(a * 1e6) / 1e6 || 0).toString()), ...paint].join(" "));
      };
    },
    set: (_, name: string, value) => ((state as Record<string, unknown>)[name] = value, true),
  });
  return {
    pen: pen as unknown as Pen,
    /** The calls since the last time. */
    take: () => calls.splice(0),
  };
}
