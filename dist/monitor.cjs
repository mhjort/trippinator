const __file = require('node:url').pathToFileURL(__filename).href;
"use strict";

// src/server/monitor.ts
var import_node_fs = require("node:fs");

// src/server/transport.ts
var import_node_path = require("node:path");
var outboxPath = (projectDir) => (0, import_node_path.join)(projectDir, ".trip", "outbox.log");

// src/server/monitor.ts
var file = outboxPath(process.argv[2] || process.cwd());
var offset = 0;
var parent = process.ppid;
setInterval(() => {
  if (process.ppid !== parent) process.exit(0);
  let size;
  try {
    size = (0, import_node_fs.statSync)(file).size;
  } catch {
    return;
  }
  if (size < offset) offset = 0;
  if (size === offset) return;
  const buffer = Buffer.alloc(size - offset);
  const fd = (0, import_node_fs.openSync)(file, "r");
  const read = (0, import_node_fs.readSync)(fd, buffer, 0, buffer.length, offset);
  (0, import_node_fs.closeSync)(fd);
  offset += read;
  process.stdout.write(buffer.subarray(0, read));
}, 50);
