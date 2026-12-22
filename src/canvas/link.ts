import type { Entry } from "../engine/session.ts";

/** Sends the log to the local server, and keeps what has not been confirmed so nothing is lost on a reconnect. */
export class Link {
  private waiting: Entry[] = [];
  private sent = 0;
  private socket: WebSocket | null = null;
  private onSay: (line: string) => void;

  constructor(onSay: (line: string) => void) {
    this.onSay = onSay;
    // Without a token the page was opened by `npm run dev` and plays on its own.
    if (new URLSearchParams(location.search).has("token")) this.connect();
  }

  add(entry: Entry) {
    if (this.socket) this.waiting.push(entry);
  }

  send() {
    if (this.socket?.readyState !== WebSocket.OPEN || this.sent === this.waiting.length) return;
    this.socket.send(JSON.stringify({ type: "log", entries: this.waiting.slice(this.sent) }));
    this.sent = this.waiting.length;
  }

  private connect() {
    const socket = (this.socket = new WebSocket(`ws://${location.host}/live${location.search}`));
    socket.onopen = () => {
      this.sent = 0;
      this.send();
    };
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === "say") this.onSay(message.line);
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
