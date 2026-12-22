// Runs agents' code in QuickJS: a separate JavaScript interpreter with no network, page, files, clock or real
// randomness. Work and memory are counted, so an endless loop ends at the same point in every replay.
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSHandle } from "quickjs-emscripten-core";
import type { Sandbox } from "../engine/script.ts";
import { PRELUDE } from "./prelude.ts";

/** One unit is roughly 0.2 ms. */
const BUDGET = { load: 40, start: 40, ghost: 25, step: 25 };
/** Only for code that slips past the counting, such as copying huge strings. */
const EMERGENCY_MS = 300;

export async function createSandbox(): Promise<Sandbox> {
  const quickjs = await newQuickJSWASMModuleFromVariant(variant);
  return (code, seed) => {
    const runtime = quickjs.newRuntime();
    runtime.setMemoryLimit(8 * 1024 * 1024);
    runtime.setMaxStackSize(256 * 1024);
    let left = 0, deadline = 0;
    runtime.setInterruptHandler(() => --left < 0 || performance.now() > deadline);
    const allow = (units: number) => {
      left = units;
      deadline = performance.now() + EMERGENCY_MS;
    };
    const context = runtime.newContext();

    const value = (r: ReturnType<QuickJSContext["evalCode"]>): QuickJSHandle => {
      if (!r.error) return r.value;
      const e = context.dump(r.error);
      r.error.dispose();
      const line = /proposal\.js:(\d+)/.exec(e?.stack ?? "")?.[1];
      const message = e?.message === "interrupted" ? "it takes too long, perhaps an endless loop" : (e?.message ?? String(e));
      throw new Error(line ? `${message} (line ${line})` : message);
    };

    let live = true;
    const dispose = () => {
      if (!live) return;
      live = false;
      context.dispose();
      runtime.dispose();
    };
    try {
      allow(BUDGET.load);
      value(context.evalCode(PRELUDE.replace("SEED", String(seed)), "prelude.js")).dispose();
      const source = code.trim().replace(/^export\s+default\s+/, "").replace(/;\s*$/, "");
      value(context.evalCode(`__load(${source}\n)`, "proposal.js")).dispose();
    } catch (error) {
      dispose();
      throw error;
    }
    return {
      call(name, view, dt) {
        allow(BUDGET[name]);
        const run = context.getProp(context.global, "__run");
        const args = [context.newString(name), context.newString(view), context.newNumber(dt)];
        try {
          const result = value(context.callFunction(run, context.undefined, ...args));
          const text = context.getString(result);
          result.dispose();
          return text;
        } finally {
          for (const h of [run, ...args]) h.dispose();
        }
      },
      dispose,
    };
  };
}
