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
| A. Monitor on Sonnet 5.5, milestone 1 page | 2.0 s | 1.7 s | 4.1 s | 0 |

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
- **`wait_for_move` blocks the other transports.** In one channel session the agent called it by mistake and two moves went unanswered. Since milestone 1 it refuses at once outside C sessions.
- The monitor's outbox belongs to the project folder, so two trips in one folder would mix. Still open: monitors are not told the session id.
- A monitor outlives a killed session, so ours exits when its parent process goes away.
- Monitors do not start with `-p` (docs).

## 2. Trips run on Sonnet

Start with `--model sonnet`. The model is set at launch because a skill's own `model` setting may not cover later turns, and every move is a new turn.

On this machine, on 2026-12-22, `--model claude-sonnet-5-6` was refused with `403 Forbidden`, and `sonnet` gave Sonnet 5.5. Model calls here go through a company gateway, which probably decides that. Not investigated further.

## 3. How the engine stays repeatable

- `src/engine/` has no clock and no dice. The world moves in steps of 1/60 s, and random numbers come from a seed in the log. A test fails if `Math.random`, dates or timers appear there.
- `step()` changes the world and `drawWorld()` only draws it. The prototype did both at once.
- Everything from outside is an `Input`: pen, buttons, window size, light or dark, and the agent's lines. The log stores each with its step number, and `replay()` feeds them back.
- The port is compared with `prototype/index.html` itself, which the tests run in a pretend browser. All drawing calls must match, frame by frame. Two single frames may differ: where the egg hatches, and where the drawing gets up in the origin replay.
- One deliberate change: pressing "Watch its origin" again during a replay no longer drops objects twice.
- Known quirk, kept: when two limbs start at exactly the same point, `rig()` attaches the second to the first.
- A replay is exact for the same engine code. Changing the engine changes how old logs play, so the start entry has a `version`.

## 4. Web stack

| Need | Choice | Why |
|---|---|---|
| Interface | React | The film uses Remotion, which is React, so captions and tags can be shared |
| Build and development | Vite, as one HTML file | Instant reload with `npm run dev`; nothing extra to serve |
| Live connection | `ws` | Small and standard. The page resends what was not confirmed |
| Checking messages | zod | Already needed for the MCP tools |
| Browser test | Playwright with installed Chrome | Tests the real page, server and log together |
| World drawing | Plain canvas | Must match the prototype and be replayed by the film |

The font is bundled, so the page makes no outside requests, and its security policy blocks them.
