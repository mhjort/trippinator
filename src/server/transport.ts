import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type Transport = "monitor" | "channel" | "wait";

export interface Move {
  id: number;
  kind: string;
}

/** File the monitor process follows. One trip per project folder at a time. */
export const outboxPath = (projectDir: string) => join(projectDir, ".trip", "outbox.log");

/** The only place that knows how a human move reaches the agent. */
export class AgentLink {
  transport: Transport = "monitor";
  private queue: Move[] = [];
  private waiter?: (moves: Move[]) => void;

  constructor(
    private projectDir: string,
    private pushChannel: (move: Move) => Promise<void>,
  ) {}

  start(transport: Transport) {
    this.transport = transport;
    this.queue = [];
    if (transport !== "monitor") return;
    const file = outboxPath(this.projectDir);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "");
  }

  async notifyAgent(move: Move) {
    if (this.transport === "monitor") {
      appendFileSync(outboxPath(this.projectDir), `move id=${move.id} kind=${move.kind}\n`);
    } else if (this.transport === "channel") {
      await this.pushChannel(move);
    } else {
      this.queue.push(move);
      this.flush();
    }
  }

  /** Resolves with the queued moves, or with [] after timeoutMs or an abort. */
  wait(timeoutMs: number, signal: AbortSignal): Promise<Move[]> {
    return new Promise((resolve) => {
      const done = (moves: Move[]) => {
        clearTimeout(timer);
        if (this.waiter === done) this.waiter = undefined;
        resolve(moves);
      };
      const timer = setTimeout(() => done([]), timeoutMs);
      signal.addEventListener("abort", () => done([]), { once: true });
      this.waiter?.([]);
      this.waiter = done;
      this.flush();
    });
  }

  private flush() {
    if (this.waiter && this.queue.length) this.waiter(this.queue.splice(0));
  }
}
