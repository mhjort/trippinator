// Prints each new outbox line. Claude Code turns every stdout line into a notification.
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { outboxPath } from "./transport.ts";

const file = outboxPath(process.argv[2] || process.cwd());
let offset = 0;
const parent = process.ppid;

setInterval(() => {
  if (process.ppid !== parent) process.exit(0); // the session was killed
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return; // no trip has started yet
  }
  if (size < offset) offset = 0; // a new trip truncated the file
  if (size === offset) return;
  const buffer = Buffer.alloc(size - offset);
  const fd = openSync(file, "r");
  const read = readSync(fd, buffer, 0, buffer.length, offset);
  closeSync(fd);
  offset += read;
  process.stdout.write(buffer.subarray(0, read));
}, 50);
