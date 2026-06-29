// Merges a single HTTP hook into the target folder's .claude/settings.json so
// every Claude Code session started in that folder reports its events to us.
// Designed to be idempotent and to leave any existing hooks untouched.

import fs from "node:fs";
import path from "node:path";

// We register on these lifecycle events. Omitting `matcher` means "all".
const EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "Notification",
  "Stop",
  "SubagentStart",
  "SubagentStop",
  "SessionEnd",
];

const HOOK_PATH = "/hook"; // our endpoint path — used to identify our own hooks

function settingsPath(dir) {
  return path.join(dir, ".claude", "settings.json");
}

function readSettings(file) {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, "utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw); // throws on malformed JSON — caller handles
}

function isOurs(hook) {
  return (
    hook &&
    hook.type === "http" &&
    typeof hook.url === "string" &&
    hook.url.includes(HOOK_PATH) &&
    (hook.url.includes("localhost") || hook.url.includes("127.0.0.1"))
  );
}

// Strip every hook we previously added (any port), so re-installing is clean.
function stripOurs(settings) {
  if (!settings.hooks) return settings;
  for (const event of Object.keys(settings.hooks)) {
    const groups = settings.hooks[event];
    if (!Array.isArray(groups)) continue;
    const kept = [];
    for (const group of groups) {
      if (!group || !Array.isArray(group.hooks)) {
        kept.push(group);
        continue;
      }
      group.hooks = group.hooks.filter((h) => !isOurs(h));
      if (group.hooks.length > 0) kept.push(group);
    }
    if (kept.length > 0) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  }
  if (settings.hooks && Object.keys(settings.hooks).length === 0) delete settings.hooks;
  return settings;
}

export function installHook(dir, port) {
  const file = settingsPath(dir);
  let settings;
  try {
    settings = readSettings(file);
  } catch (err) {
    throw new Error(
      `${file} is not valid JSON, so I won't touch it. Fix or remove it, then retry.`
    );
  }

  settings = stripOurs(settings); // remove any stale copy first
  const url = `http://localhost:${port}${HOOK_PATH}`;
  settings.hooks = settings.hooks || {};
  for (const event of EVENTS) {
    settings.hooks[event] = settings.hooks[event] || [];
    settings.hooks[event].push({
      hooks: [{ type: "http", url, timeout: 5 }],
    });
  }

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  return file;
}

export function cleanHook(dir) {
  const file = settingsPath(dir);
  if (!fs.existsSync(file)) return null;
  let settings;
  try {
    settings = readSettings(file);
  } catch {
    return null; // don't rewrite a file we can't parse
  }
  settings = stripOurs(settings);
  // If the file now only held our hooks, write back an empty object rather than delete.
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  return file;
}
