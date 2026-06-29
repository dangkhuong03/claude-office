# claude-office

See your Claude Code agents working in a folder — live.

Run one command in any folder where you use Claude Code, open the URL it prints, and watch every agent in that folder: how many are running and what each one is doing right now.

```bash
npx claude-office
```

> Not published to npm yet? Clone it and run `npm install && npm start` in the folder you want to watch.

That's it. No config, no API keys, no second terminal. Start Claude Code in the folder and the agents appear.

## How it works

1. `claude-office` adds an HTTP hook to the folder's `.claude/settings.json`, so every Claude Code session running there reports its lifecycle events to a tiny local server.
2. The server keeps track of each session — its status (working, waiting for you, idle) and what tool it's using right now — and streams that to the page over WebSocket.
3. The page shows one card per agent, updating live. Nothing leaves your machine.

When you stop `claude-office` (Ctrl+C), it removes its own hook automatically. To remove it manually:

```bash
npx claude-office clean
```

## Options

```bash
npx claude-office --port=4517   # pick a starting port (auto-steps if taken)
```

## Requirements

- Node.js 18+
- Claude Code with hooks support

## Notes

- Only sessions **started after** `claude-office` is running pick up the hook. Restart a session to have it report in.
- Status comes from Claude Code's own lifecycle events: tool calls show as "working", a prompt waiting on you shows as "needs you", and a finished turn shows as "idle".

MIT
