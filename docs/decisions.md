# Decisions

## 1. How a human move reaches the agent

**Recommendation (2026-12-22): A, the plugin monitor. Keep C, the waiting tool, as the fallback.**

All three options sit behind `AgentLink.notifyAgent(move)` in `src/server/transport.ts`, so this can change later.

### Measured delays

Click to answer on the page. 10 scripted clicks per option, about 5 seconds after the previous answer. Target: typical delay under 5 seconds.

| Option | Median | Fastest | Slowest | Missed |
|---|---|---|---|---|
| A. Monitor, `on-skill-invoke:trip:start` | 2.0 s | 1.7 s | 4.1 s | 0 |
| A. Monitor, `always` | 2.0 s | 1.8 s | 2.4 s | 0 |
| B. Channel | 1.8 s | 1.5 s | 4.0 s | 0 |
| C. Waiting tool | 1.8 s | 1.5 s | 2.8 s | 0 |

Conditions: Claude Code 2.1.353, model setting `opusplan[1m]`, medium effort, one machine, short conversations, several sessions running at once. A gap of 0.2 s between options is too small to mean anything with 10 clicks. Expect longer delays once the agent looks at drawings and the conversation grows.

### Why A

- It wakes an idle session, which the docs do not state.
- It needs no special flag. B needs `--dangerously-load-development-channels` and shows a warning at every start.
- The agent's turn ends between moves, so the human can also type in the terminal. With C the agent is always inside a tool call.

### Not tested

- Moves that arrive while the agent is busy, and bursts of moves. The plan's batching within about a second is not built.
- Long sessions, other models, other machines.

### Found on the way

- **The trigger needs the full skill name.** `on-skill-invoke:start`, as written in PLAN.md, never starts the monitor and gives no error. `on-skill-invoke:trip:start` works.
- **No `.mcp.json` in the repo root**, unlike the layout in PLAN.md. Claude Code also reads it as project configuration, so anyone working in this repo is asked about a second `canvas` server. The server is defined in `plugin.json` instead.
- **`plugin:trip@inline` works** for a channel loaded with `--plugin-dir`, although the start screen says "plugin not installed".
- **`wait_for_move` blocks the other transports.** In one channel session the agent called it by mistake and two moves went unanswered. Remove the tool from A sessions, or make it return at once there.
- The monitor's outbox belongs to the project folder, so two trips in one folder would mix. Fix with a session id in milestone 1.
- A monitor outlives a killed session, so ours exits when its parent process goes away.
- Monitors do not start with `-p` (docs).
