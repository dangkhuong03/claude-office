#!/usr/bin/env node
// claude-office — watch the Claude Code agents running in this folder.
//
//   npx claude-office          start watching the current folder
//   npx claude-office clean     remove the hook from this folder

import { spawn } from "node:child_process";
import process from "node:process";
import { startServer } from "../src/server.js";
import { installHook, cleanHook } from "../src/install-hook.js";

const args = process.argv.slice(2);
const command = args[0] && !args[0].startsWith("-") ? args[0] : "start";
const portArg = args.find((a) => a.startsWith("--port="));
const preferredPort = portArg ? Number(portArg.split("=")[1]) : 4517;

const dir = process.cwd();

function openBrowser(url) {
  const cmd =
    process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  try {
    spawn(cmd, [url], { stdio: "ignore", detached: true, shell: process.platform === "win32" }).unref();
  } catch {
    /* best effort only */
  }
}

async function main() {
  if (command === "clean") {
    const file = cleanHook(dir);
    console.log(file ? `Removed claude-office hook from ${file}` : "Nothing to clean here.");
    return;
  }

  let server, port;
  try {
    ({ server, port } = await startServer({ preferredPort }));
  } catch (err) {
    console.error("Could not start the server:", err.message);
    process.exit(1);
  }

  let hookFile;
  try {
    hookFile = installHook(dir, port);
  } catch (err) {
    console.error(err.message);
    server.close();
    process.exit(1);
  }

  const url = `http://localhost:${port}`;
  console.log("");
  console.log("  claude-office is watching this folder");
  console.log("  " + dir);
  console.log("");
  console.log("  Open:  " + url);
  console.log("  Hook:  " + hookFile);
  console.log("");
  console.log("  Start Claude Code in this folder and the agents show up here.");
  console.log("  Press Ctrl+C to stop (the hook is removed automatically).");
  console.log("");

  openBrowser(url);

  // Remove the hook on the way out so we never leave dangling config behind.
  let cleaned = false;
  const shutdown = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      cleanHook(dir);
    } catch {
      /* ignore */
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 300); // don't hang on lingering sockets
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
