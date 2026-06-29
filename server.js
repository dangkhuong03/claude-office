// One process, one port: receives hook events (POST /hook), serves the
// frontend (GET /), and pushes live state to it over WebSocket (/stream).

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createStore } from "./state.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INDEX = path.join(__dirname, "..", "public", "index.html");
const MAX_BODY = 1_000_000; // 1MB cap on a hook payload

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY) {
        reject(new Error("body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

export function startServer({ preferredPort = 4517 } = {}) {
  const store = createStore();

  const server = http.createServer(async (req, res) => {
    // Hook events arrive here. Respond fast and always 200 — never block an agent.
    if (req.method === "POST" && req.url === "/hook") {
      try {
        const body = await readBody(req);
        const ev = JSON.parse(body);
        store.handleEvent(ev);
      } catch {
        /* swallow — a bad payload must not stall Claude Code */
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
      return;
    }

    // Plain JSON snapshot — handy for debugging or a no-WebSocket fallback.
    if (req.method === "GET" && req.url === "/state") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(store.snapshot()));
      return;
    }

    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      fs.readFile(INDEX, (err, buf) => {
        if (err) {
          res.writeHead(500);
          res.end("Could not read index.html");
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buf);
      });
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  });

  const wss = new WebSocketServer({ server, path: "/stream" });
  wss.on("connection", (ws) => {
    const send = (state) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: "state", agents: state }));
      }
    };
    send(store.snapshot()); // initial snapshot
    const unsubscribe = store.subscribe(send);
    ws.on("close", unsubscribe);
    ws.on("error", unsubscribe);
  });

  // Try the preferred port; step forward if it's taken.
  return new Promise((resolve, reject) => {
    let port = preferredPort;
    let attempts = 0;
    const tryListen = () => {
      server.listen(port, "127.0.0.1");
    };
    server.on("listening", () => resolve({ server, port }));
    server.on("error", (err) => {
      if (err.code === "EADDRINUSE" && attempts < 20) {
        attempts += 1;
        port += 1;
        setTimeout(tryListen, 0);
      } else {
        reject(err);
      }
    });
    tryListen();
  });
}
