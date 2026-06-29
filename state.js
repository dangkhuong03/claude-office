// In-memory store of the agents reporting into this folder.
// One Claude Code session = one agent. Subagents nest under their parent session.

function shorten(str, n = 80) {
  if (typeof str !== "string") return "";
  const s = str.replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function basename(p) {
  if (!p) return "";
  return String(p).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
}

// Turn a tool call into a one-line "what it's doing right now".
function describeTool(toolName, input = {}) {
  const t = toolName || "tool";
  switch (t) {
    case "Bash":
      return "$ " + shorten(input.command, 70);
    case "Read":
      return "Reading " + basename(input.file_path);
    case "Write":
      return "Writing " + basename(input.file_path);
    case "Edit":
    case "MultiEdit":
      return "Editing " + basename(input.file_path);
    case "Glob":
      return "Finding " + shorten(input.pattern, 50);
    case "Grep":
      return "Searching " + shorten(input.pattern || input.query, 50);
    case "WebFetch":
      return "Fetching " + shorten(input.url, 60);
    case "WebSearch":
      return "Searching the web: " + shorten(input.query, 50);
    case "Task":
      return "Delegating to a subagent" + (input.description ? ": " + shorten(input.description, 50) : "");
    default:
      if (t.startsWith("mcp__")) return "Calling " + t.replace(/^mcp__/, "").replace(/__/g, " · ");
      return "Using " + t;
  }
}

export function createStore() {
  const sessions = new Map(); // session_id -> agent
  const subscribers = new Set();

  function getOrCreate(id, cwd) {
    let s = sessions.get(id);
    if (!s) {
      s = {
        id,
        cwd: cwd || "",
        status: "active",
        activity: "Starting up",
        tool: null,
        startedAt: Date.now(),
        lastEventAt: Date.now(),
        subagents: new Map(), // agent_id -> { id, type, status, activity }
      };
      sessions.set(id, s);
    }
    if (cwd) s.cwd = cwd;
    s.lastEventAt = Date.now();
    return s;
  }

  function serialize() {
    return [...sessions.values()]
      .sort((a, b) => a.startedAt - b.startedAt)
      .map((s) => ({
        id: s.id,
        shortId: String(s.id).slice(0, 6),
        cwd: s.cwd,
        folder: basename(s.cwd),
        status: s.status,
        activity: s.activity,
        tool: s.tool,
        startedAt: s.startedAt,
        lastEventAt: s.lastEventAt,
        subagents: [...s.subagents.values()],
      }));
  }

  function emit() {
    const state = serialize();
    for (const fn of subscribers) {
      try {
        fn(state);
      } catch {
        /* a dead subscriber shouldn't break the others */
      }
    }
  }

  function subscribe(fn) {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  }

  // Core: take one hook event and update the matching agent.
  function handleEvent(ev) {
    if (!ev || typeof ev !== "object") return;
    const id = ev.session_id;
    if (!id) return;

    const event = ev.hook_event_name;
    const s = getOrCreate(id, ev.cwd);

    switch (event) {
      case "SessionStart":
        s.status = "active";
        s.activity = "Getting started";
        s.tool = null;
        break;

      case "UserPromptSubmit":
        s.status = "thinking";
        s.activity = "Reading your prompt";
        s.tool = null;
        break;

      case "PreToolUse":
        s.status = "working";
        s.tool = ev.tool_name || null;
        s.activity = describeTool(ev.tool_name, ev.tool_input);
        break;

      case "PostToolUse":
        s.status = "working";
        // keep the activity line; the agent is now thinking about the result
        break;

      case "PostToolUseFailure":
        s.status = "working";
        s.activity = (ev.tool_name || "A tool") + " failed — retrying";
        break;

      case "Notification":
        // Fires when Claude is waiting on you (permission or idle prompt).
        s.status = "waiting";
        s.activity = shorten(ev.message, 90) || "Waiting for you";
        break;

      case "Stop":
        s.status = "idle";
        s.activity = "Done — waiting for the next task";
        s.tool = null;
        break;

      case "SubagentStart": {
        const aid = ev.agent_id || "sub-" + s.subagents.size;
        s.subagents.set(aid, {
          id: aid,
          type: ev.agent_type || "subagent",
          status: "working",
          activity: "Starting",
        });
        break;
      }

      case "SubagentStop": {
        const aid = ev.agent_id;
        if (aid && s.subagents.has(aid)) s.subagents.delete(aid);
        break;
      }

      case "SessionEnd":
        sessions.delete(id);
        break;

      default:
        // Any other event just keeps the agent marked alive.
        break;
    }

    // Reflect subagent tool activity onto the subagent entry when present.
    if (ev.agent_id && s.subagents.has(ev.agent_id) && event === "PreToolUse") {
      const sub = s.subagents.get(ev.agent_id);
      sub.activity = describeTool(ev.tool_name, ev.tool_input);
    }

    emit();
  }

  return { handleEvent, subscribe, snapshot: serialize };
}
