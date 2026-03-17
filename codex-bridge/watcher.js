#!/usr/bin/env node
"use strict";

const { existsSync } = require("fs");
const { createHash } = require("crypto");
const { watch } = require("chokidar");
const { CODEX_HOME, SESSIONS_DIR, findLatestSession } = require("./session-finder");
const { watchSession, watchForFirstSession } = require("./session-watcher");
const { mapCodexToMaskoEvents } = require("./event-mapper");

const DEBUG = !!process.env.BRIDGE_DEBUG;
const MASKO_HOOK_URL = process.env.MASKO_HOOK_URL || "http://localhost:49152/hook";
let watcherHandle = null;

function sessionIdFromPath(filePath) {
  return createHash("sha256").update(filePath).digest("hex").slice(0, 8);
}

async function postHook(event) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const response = await fetch(MASKO_HOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
      signal: controller.signal
    });

    if (!response.ok && DEBUG) {
      console.error(`[codex-bridge] hook post failed: ${response.status}`);
    }
  } catch (error) {
    if (DEBUG) {
      console.error(`[codex-bridge] hook post error:`, error.message || error);
    }
  } finally {
    clearTimeout(timeout);
  }
}

const sessionContext = new Map();

async function handleEntry(entry, sessionFile) {
  const sessionId = sessionIdFromPath(sessionFile);
  const context = sessionContext.get(sessionId) || {};

  if (entry?.type === "session_meta") {
    const payload = entry.payload || {};
    context.cwd = payload.cwd || payload.path || context.cwd;
    sessionContext.set(sessionId, context);
  }

  const mappedEvents = mapCodexToMaskoEvents(entry);
  if (!mappedEvents.length) return;

  for (const mapped of mappedEvents) {
    const event = {
      hook_event_name: mapped.hook_event_name,
      session_id: sessionId,
      source: "codex",
      cwd: mapped.cwd || context.cwd,
      tool_name: mapped.tool_name,
      message: mapped.message,
      title: mapped.title,
      reason: mapped.reason
    };

    for (const key of Object.keys(event)) {
      if (event[key] === undefined || event[key] === null || event[key] === "") {
        delete event[key];
      }
    }

    if (DEBUG) {
      console.error(`[codex-bridge] ${event.hook_event_name} (${sessionId})`);
    }

    await postHook(event);
  }
}

async function startSessionWatching() {
  const latestSession = await findLatestSession();

  if (latestSession) {
    if (DEBUG) console.error(`[codex-bridge] watching latest session: ${latestSession}`);
    watcherHandle = await watchSession(latestSession, handleEntry);
    return;
  }

  if (DEBUG) console.error("[codex-bridge] waiting for first Codex session...");
  watcherHandle = await watchForFirstSession(handleEntry);
}

async function start() {
  if (DEBUG) console.error(`[codex-bridge] start, sessions dir: ${SESSIONS_DIR}`);

  if (existsSync(SESSIONS_DIR)) {
    await startSessionWatching();
    return;
  }

  if (!existsSync(CODEX_HOME)) {
    console.error("[codex-bridge] ~/.codex not found. Launch Codex first, then retry.");
    process.exit(1);
  }

  const dirWatcher = watch(CODEX_HOME, { persistent: true, depth: 0, ignoreInitial: true });
  dirWatcher.on("addDir", async (dirPath) => {
    if (dirPath === SESSIONS_DIR) {
      await dirWatcher.close();
      await startSessionWatching();
    }
  });

  if (existsSync(SESSIONS_DIR)) {
    await dirWatcher.close();
    await startSessionWatching();
  }
}

async function shutdown() {
  if (watcherHandle) {
    await watcherHandle.close();
    watcherHandle = null;
  }
}

process.on("SIGTERM", () => shutdown().finally(() => process.exit(0)));
process.on("SIGINT", () => shutdown().finally(() => process.exit(0)));

start().catch((error) => {
  console.error("[codex-bridge] fatal:", error);
  process.exit(1);
});
