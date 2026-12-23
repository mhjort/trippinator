import type { View } from "../engine/picture.ts";
import type { Entry } from "../engine/session.ts";
import type { Input } from "../engine/world.ts";
import type { Premiere } from "./Cinema.tsx";

/** What the agent can ask of the page. */
export interface Requests {
  /** What is on the page, and whether more fits. */
  stage(): unknown;
  do(input: Input): void;
  /** A film to show, or only to look at: one picture of every scene. */
  film(premiere: Premiere): void;
  noFilm(): void;
  sheet(premiere: Premiere): Promise<string>;
  look(want: { view: View } | { tapes: [string, ...unknown[]][][]; size: [number, number] }): Promise<{ png: string; summary: unknown }>;
}

/** Sends the log to the local server, and keeps what has not been confirmed so nothing is lost on a reconnect. */
export class Link {
  private waiting: Entry[] = [];
  private sent = 0;
  private socket: WebSocket | null = null;
  private requests: Requests;

  constructor(requests: Requests) {
    this.requests = requests;
    // Without a token the page was opened by `npm run dev` and plays on its own.
    if (Link.hasServer()) this.connect();
  }

  static hasServer = () => new URLSearchParams(location.search).has("token");

  add(entry: Entry) {
    if (this.socket) this.waiting.push(entry);
  }

  send() {
    if (this.socket?.readyState !== WebSocket.OPEN || this.sent === this.waiting.length) return;
    this.socket.send(JSON.stringify({ type: "log", entries: this.waiting.slice(this.sent) }));
    this.sent = this.waiting.length;
  }

  /** Something about the film. It is not a part of the story, so it is not in the log. */
  tell(film: object) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "film", ...film }));
  }

  private connect() {
    const socket = (this.socket = new WebSocket(`ws://${location.host}/live${location.search}`));
    socket.onopen = () => {
      this.sent = 0;
      this.send();
    };
    socket.onmessage = async ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === "do") for (const input of message.inputs) this.requests.do(input);
      if (message.type === "stage") socket.send(JSON.stringify({ type: "picture", id: message.id, png: "", summary: this.requests.stage() }));
      if (message.type === "film") this.requests.film(message);
      if (message.type === "no_film") this.requests.noFilm();
      if (message.type === "sheet") {
        const png = await this.requests.sheet(message).catch((e) => (console.error(e), ""));
        socket.send(JSON.stringify({ type: "picture", id: message.id, png, summary: null }));
      }
      if (message.type === "look")
        socket.send(JSON.stringify({ type: "picture", id: message.id, ...(await this.requests.look(message)) }));
      if (message.type === "ack") {
        const confirmed = this.waiting.findIndex((e) => e.n > message.n);
        const count = confirmed < 0 ? this.waiting.length : confirmed;
        this.waiting.splice(0, count);
        this.sent = Math.max(0, this.sent - count);
      }
    };
    socket.onclose = () => setTimeout(() => this.connect(), 1000);
  }
}
