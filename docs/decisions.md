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

Start with `--model claude-sonnet-5-6`. The model is set at launch because a skill's own `model` setting covers only the turn that starts the skill, and every move is a new turn.

Sonnet 5.6 needs the personal account here, which is what the `claude-personal` shell function selects. Plain `claude` goes through a company gateway that refused 5.6 with `403 Forbidden` and gave Sonnet 5.5 for `sonnet`. All measurements before this note used that route; `evals/run.sh` now uses `claude-personal` when it exists.

## 3. How the engine stays repeatable

- `src/engine/` has no clock and no dice. The world moves in steps of 1/60 s, and random numbers come from a seed in the log. A test fails if `Math.random`, dates or timers appear there.
- `step()` changes the world and `drawWorld()` only draws it. The prototype did both at once.
- Everything from outside is an `Input`: pen, buttons, window size, light or dark, and the agent's lines. The log stores each with its step number, and `replay()` feeds them back.
- The port is compared with `prototype/index.html` itself, which the tests run in a pretend browser. All drawing calls must match, frame by frame. Two single frames may differ: where the egg hatches, and where the drawing gets up in the origin replay.
- One deliberate change: pressing "Watch its origin" again during a replay no longer drops objects twice.
- The agent's powers (name, feelings, dropped things, rig fixes) are inputs too, so they replay like everything else.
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

## 5. The agent takes a turn

**Check of milestone 2: passed.** In five sessions with different drawings, the first line used something really in the drawing, 2.6 to 4.3 seconds after the character came alive on Sonnet 5.6, and 3.5 to 5.2 on Sonnet 5.5 (limit: 15). See [sessions.md](sessions.md). The human side was scripted, so no person has judged it yet.

What made the difference:

- **Load the tools up front.** Claude Code normally loads MCP tools on demand. The agent then called them without knowing their parameters: the first `say` failed, and memory was lost without an error. The server now marks its tools `anthropic/alwaysLoad`, and they reject unknown parameters. First lines went from about 6.7 to 4 seconds.
- **`look` has separate views.** `character` and `object` show only the person's strokes, large and on plain paper. With a default view the agent looked at the wrong thing and guessed.
- **Speak first.** `say` comes before naming, acting and remembering.
- **Examples leak.** "Afraid of Tuesdays" in the prompt gave a Tuesday in most sessions. The favourite names are banned by name.

Choices:

- The person can talk to the agent in a box on the page. The plan had speech in the log but no way to speak.
- The world reports silence after 40 and 120 seconds, then leaves the person alone. Each report costs a turn.
- The agent's line stays for 7 seconds; the world's small remarks do not interrupt it. Its dance or panic wears off after 6 seconds.

Cost of a two-minute session with ten moves, on Sonnet 5.5: about 22 model calls, 24,000 new and 770,000 cached input tokens, 2,700 output tokens. The cached part is mostly Claude Code's own context, read again on every call.

### Requests must happen (after the first real play session)

Asked to "add eyes", the agent joked that they would come by post. It had no way to change the character or set a goal, and the prompt only taught it to answer with a line. Now:

- `change_character` draws on, recolours, erases and resizes. Points are percentages of the picture that `look` returns, and that picture's frame depends only on the person's own strokes, so it does not shift when something is added.
- `change_world` sets a goal that stays on screen and switches night, rain, low gravity, hat, friend and egg.
- `act` can drop treasure, which the character collects. This is a first taste of milestone 4, not a replacement.
- The prompt says a request must be visible in the same turn, and that a joke instead is a refusal. The agent still never changes the character unasked.

`TRIP_MODE=ask evals/run.sh` makes five plain requests per character. All 30 in six sessions on Sonnet 5.6 were carried out, most within 2 to 4 seconds and the slowest in 7. The script shows what was sent; whether it looks right has to be checked in the pictures it saves.

Known limits:

- The rig check is a judgement call. In one run the agent fixed the long neck, in another it left it swaying.
- The six proposals are still the prototype's fixed list, so it can offer a hat to someone who has one. Milestone 3 replaces them.
- Sessions longer than two minutes are not tested. On Sonnet 5.6 only the 30-second ones were.
- Two of five characters on 5.6 were named Brisket. Banning the favourite names only moves the favourite.

