"use strict";

const { stat, open } = require("fs/promises");
const { watch } = require("chokidar");
const { SESSIONS_DIR } = require("./session-finder");

const DEBUG = !!process.env.BRIDGE_DEBUG;
const MAX_CHUNK_BYTES = 5 * 1024 * 1024;

function parseJsonlChunk(chunk, previousRemainder = "") {
  const combined = previousRemainder + chunk;
  const lines = combined.split("\n");
  let remainder = lines.pop() ?? "";

  const entries = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // Skip malformed lines.
    }
  }

  if (remainder.trim()) {
    try {
      entries.push(JSON.parse(remainder));
      remainder = "";
    } catch {
      // Keep remainder for next read.
    }
  }

  return { entries, remainder };
}

async function watchSession(sessionFile, onEvent) {
  const files = new Map();

  async function addFile(filePath, skipExisting) {
    let offset = 0;
    if (skipExisting) {
      try {
        const fileStat = await stat(filePath);
        offset = fileStat.size;
      } catch {
        offset = 0;
      }
    }

    files.set(filePath, { offset, lineRemainder: "", reading: false, dirty: false });
    fileWatcher.add(filePath);
  }

  async function processFile(filePath, state) {
    if (!state) return;

    if (state.reading) {
      state.dirty = true;
      return;
    }

    state.reading = true;
    state.dirty = false;

    try {
      const fileStat = await stat(filePath);
      if (fileStat.size <= state.offset) return;

      const bytesToRead = Math.min(fileStat.size - state.offset, MAX_CHUNK_BYTES);
      const fd = await open(filePath, "r");

      try {
        const buf = Buffer.alloc(bytesToRead);
        const { bytesRead } = await fd.read(buf, 0, buf.length, state.offset);
        if (bytesRead === 0) return;

        state.offset += bytesRead;
        state.dirty = state.offset < fileStat.size;

        const newContent = buf.toString("utf8", 0, bytesRead);
        if (DEBUG) console.error(`[codex-bridge] read ${bytesRead} bytes from ${filePath}`);

        const parsed = parseJsonlChunk(newContent, state.lineRemainder);
        state.lineRemainder = parsed.remainder;

        for (const entry of parsed.entries) {
          onEvent(entry, filePath);
        }
      } finally {
        await fd.close();
      }
    } catch {
      // File may disappear during rotation.
    } finally {
      state.reading = false;
      if (state.dirty) {
        state.dirty = false;
        processFile(filePath, state);
      }
    }
  }

  const usePolling = process.platform === "win32";
  const fileWatcher = watch([], {
    persistent: true,
    ...(usePolling ? { usePolling: true, interval: 500 } : {})
  });

  fileWatcher.on("change", (changedPath) => {
    const state = files.get(changedPath);
    processFile(changedPath, state);
  });

  await addFile(sessionFile, true);

  let dirWatcher = null;
  try {
    dirWatcher = watch(SESSIONS_DIR, {
      persistent: true,
      depth: 3,
      ignoreInitial: true
    });

    dirWatcher.on("add", (newPath) => {
      if (!newPath.endsWith(".jsonl") || !newPath.includes("rollout-") || files.has(newPath)) {
        return;
      }

      addFile(newPath, false).then(() => {
        processFile(newPath, files.get(newPath));
      });
    });
  } catch {
    // Directory may not exist yet.
  }

  return {
    async close() {
      await fileWatcher.close();
      if (dirWatcher) await dirWatcher.close();
    }
  };
}

async function watchForFirstSession(onEvent) {
  let sessionWatcher = null;
  let found = false;

  const dirWatcher = watch(SESSIONS_DIR, {
    persistent: true,
    depth: 3,
    ignoreInitial: true
  });

  dirWatcher.on("add", async (newPath) => {
    if (found) return;
    if (!newPath.endsWith(".jsonl") || !newPath.includes("rollout-")) return;

    found = true;
    await dirWatcher.close();
    sessionWatcher = await watchSession(newPath, onEvent);
  });

  return {
    async close() {
      if (sessionWatcher) {
        await sessionWatcher.close();
      } else {
        await dirWatcher.close();
      }
    }
  };
}

module.exports = {
  parseJsonlChunk,
  watchSession,
  watchForFirstSession
};
