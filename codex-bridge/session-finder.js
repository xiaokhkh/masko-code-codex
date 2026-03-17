"use strict";

const { readdir, stat } = require("fs/promises");
const { existsSync } = require("fs");
const { join } = require("path");
const { homedir } = require("os");

const CODEX_HOME = join(homedir(), ".codex");
const SESSIONS_DIR = join(CODEX_HOME, "sessions");

async function findLatestSession() {
  if (!existsSync(SESSIONS_DIR)) return null;

  try {
    const years = (await readdir(SESSIONS_DIR)).filter(isNumericDir).sort().reverse();
    for (const year of years) {
      const yearDir = join(SESSIONS_DIR, year);
      const months = (await readdir(yearDir)).filter(isNumericDir).sort().reverse();

      for (const month of months) {
        const monthDir = join(yearDir, month);
        const days = (await readdir(monthDir)).filter(isNumericDir).sort().reverse();

        for (const day of days) {
          const dayDir = join(monthDir, day);
          const files = await readdir(dayDir);
          const rollouts = files.filter((f) => f.startsWith("rollout-") && f.endsWith(".jsonl"));
          if (rollouts.length === 0) continue;

          let latestFile = null;
          let latestMtime = 0;

          for (const file of rollouts) {
            const filePath = join(dayDir, file);
            const fileStat = await stat(filePath);
            if (fileStat.mtimeMs > latestMtime) {
              latestMtime = fileStat.mtimeMs;
              latestFile = filePath;
            }
          }

          if (latestFile) return latestFile;
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}

function isNumericDir(name) {
  return /^\d+$/.test(name);
}

module.exports = {
  CODEX_HOME,
  SESSIONS_DIR,
  findLatestSession
};
