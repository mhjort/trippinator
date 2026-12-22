# trippinator: implementation plan

*Hallucinate responsibly.*

A Claude Code plugin for playing with an agent instead of assigning it work. You draw something, the agent brings it to life, you add a twist, it adds another, and the session ends as a short mini-documentary about how your world came to be.

Repo: `trippinator`. Plugin name: `trip`, so the commands are `/trip:start` and `/trip:film`.

Platform facts below were checked against the Claude Code docs on 2026-12-22. Recheck anything marked **verify** before relying on it.

## Principles

When two options conflict, the higher principle wins.

1. **Something happens within a second of every human move.** The page reacts by itself. The agent improves on it afterwards.
2. **The human's drawing is never redrawn.** Animate the actual strokes, wobbles included.
3. **The main agent never disappears.** Anything over about 10 seconds goes to a background subagent while the main agent keeps playing.
4. **The agent is a player, not an assistant.** It accepts what it gets, adds one surprising thing and leaves an opening.
5. **Nothing big changes without a yes.** Proposals appear as ghosts, ready to switch on. A refusal removes them cleanly.
6. **Everything is recorded from the first stroke.** The film depends on it.

## Starting point

`prototype/index.html` is a working single-file page with no AI in it. It already has:

- drawing, and `rig()`, which guesses body, legs, arms and hair from the strokes
- walking, jumping, dancing and panicking, with a looping landscape
- objects the human draws falling into the world as obstacles
- six hand-written proposals with a ghost preview, accept, refuse and undo (`IDEAS`, `propose()`)
- thunder with sound, and an origin replay

Treat it as the reference for feel. Port it; do not start again.

## Architecture

```
 Browser canvas  <-- WebSocket -->  Local server  <-- MCP tools -->  Main agent
 draws, animates,                   world, event log,                plays and talks
 tests proposals                    proposal queue                        |
                                         ^                                | background
                                         |                                v
                                         +------- MCP tools -------- Subagents
```

One Node process is both the MCP server (stdio) and the local web server for the canvas.

### Getting human moves to the agent

This is the riskiest part, so milestone 0 tests it before anything else is built.

| Option | How it works | Catch |
|---|---|---|
| **A. Plugin monitor** (try first) | A background command prints one line per meaningful move, and Claude receives it as a notification. `"when": "on-skill-invoke:start"` starts it only when a trip begins | Does it wake an idle session, and how fast? **Verify** |
| **B. Channel** | The MCP server pushes `notifications/claude/channel` events | Research preview. A custom channel needs `--dangerously-load-development-channels`, and Team and Enterprise organizations must enable channels |
| **C. Waiting tool** | The agent calls `wait_for_move`, which returns when something happens | Works anywhere, but the agent is stuck in a tool call while waiting |

Put all three behind one `notifyAgent(move)` function so the choice can change later. C is the fallback.

Send the agent moves, not strokes. A move is "finished a character", "drew an object", "accepted a proposal" or "said something". Batch anything within about a second.

### Three speeds

| Speed | Who | Examples |
|---|---|---|
| Under 1 s | Canvas code | Scribble stands up, object falls, proposal switches on |
| About 5 to 15 s | Main agent | Names the character, adds a twist, corrects the rig |
| Minutes | Background subagents | Proposals, music, film |

### Shared state

Stored per session in `.trip/<session-id>/` in the project folder. Add `.trip/` to `.gitignore`.

- `world.json`: characters, places, rules, running jokes, active proposals and a `revision` number. **Only the main agent changes the story, through the server.** Subagents read it.
- `events.jsonl`: append-only log with a timestamp and the author on every entry. Covers strokes with timing, speech, proposals offered, accepted and refused, gameplay, and director's notes.
- `snapshots/`: PNGs of the canvas, so agents can look at the drawing.
- `proposals/`: one folder per proposal, including refused ones.

### MCP tools

| Tool | Used by | Purpose |
|---|---|---|
| `open_canvas` | Main | Start the session and return the local address |
| `look` | All | Save a snapshot; return its path and a short world summary |
| `say` | Main | Show a line on the canvas |
| `act` | Main | Make a small instant change: move, emote, name, add a simple object |
| `fix_rig` | Main | Correct which strokes are legs, arms and so on |
| `update_world` | Main | Change the story state; raises `revision` |
| `submit_proposal` | Subagents | Hand in a proposal for testing |
| `offer_proposal` | Main | Show one tested proposal as a ghost |
| `note` | Main | Add a director's note for the film |
| `wait_for_move` | Main | Fallback transport (option C) |

Plugin tools are named `mcp__plugin_<plugin>_<server>__<tool>`. Permission prompts would kill the rhythm, so document the exact allow rule for these tools in the README.

## Proposals

A proposal is a finished change waiting for a yes.

```ts
interface Proposal {
  id: string
  pitch: string             // one line, under 60 characters
  basedOn: number           // world revision it was written for
  uses: string[]            // world items it depends on
  anchor: Anchor            // where the tag sits
  ghost(ctx, world, t): void
  on(world): void
  step?(world, dt): void
  off(world): void          // must fully undo on()
}
```

**Lifecycle:** written → tested → queued → offered → accepted or refused, or expired.

1. The main agent keeps **two or three** ready and asks for more only after an accept, a refusal or a new drawing. This is the main control on token use.
2. Each background subagent gets a different role: **troublemaker**, **set designer** or **callback writer**, who only reuses things from earlier in the session.
3. The canvas tests each proposal in a hidden copy of the world: draw the ghost, switch on, run 120 frames, switch off. It fails if it throws, runs too slowly or leaves the world changed.
4. The main agent drops dull ones and offers **one at a time**.
5. If something in `uses` has changed since `basedOn`, test it again or drop it.
6. A refusal removes the change but logs it. The agent learns the human's taste, and the film gets deleted scenes.

### Running generated code

Proposal code is written by a model, so treat it as untrusted.

- Run it in a sandboxed iframe without same-origin access, with a policy that blocks all network requests.
- Give it only the `world` API and a drawing context.
- Stop it if a frame takes too long. An endless loop must not freeze the main page, so **verify** that the chosen iframe setup runs in a separate process, or use a Worker.

The local server must bind to `127.0.0.1`, require a random token per session, and check the `Host` and `Origin` headers, because any website open in the browser can try to reach a local port.

## The improv prompt

`skills/start/SKILL.md` is the heart of the project. First version:

- Accept what the human made. Never correct it, and never ask what it is supposed to be.
- Add exactly one new thing per turn.
- Be specific. "He is afraid of Tuesdays" beats "he is quirky".
- Leave an opening the human can grab.
- Never say "would you like me to". Do it, or offer it as a ghost.
- Keep lines on the canvas under 15 words.
- Bring back something from at least five turns ago when it fits.
- While something is being built, ask about it in the story: "Who lives in the castle?" The answer goes into the build.
- Announce finished work inside the story: "There is a noise behind the hill."
- When the human goes quiet, do something small. Do not ask if they are still there.
- Stay kind. The joke is never the human's drawing skill.

## The documentary

`/trip:film` turns the log into a 45 to 90 second film with Remotion.

1. **Treatment.** A subagent reads the log and director's notes, then writes `treatment.md`: tone, evidence, narrator, arc and five or six moments. It must quote real events as evidence for the tone, sketch three different tones, drop the most obvious one and pick from the other two.
2. **Tone stays secret.** The human finds out when the film starts.
3. **Rough cut.** The human can veto a scene or add one line of narration.
4. **Render.** A background subagent renders while the main agent plays the host.

The tone decides the narrator, pacing, typography, colour and music, not only the script.

**Technical rule from day one:** all animation is a function of time and a seed. No `Math.random()` or wall-clock time in drawing code. The film can then replay the log with the same renderer as the canvas. The prototype breaks this rule in the thunder code, so fix it during the port.

First version: on-screen text instead of a recorded voice. Voice comes later.

**License:** Remotion is free for individuals and for companies of up to three people. Larger companies need a paid license. Say so in the README, and install Remotion only on the first `/trip:film`, into `${CLAUDE_PLUGIN_DATA}`.

## Repo layout

```
trippinator/
├── .claude-plugin/
│   ├── plugin.json
│   └── marketplace.json
├── .mcp.json
├── skills/
│   ├── start/SKILL.md
│   └── film/SKILL.md
├── agents/
│   ├── proposer.md           # role is passed in when it starts
│   ├── builder.md
│   └── documentarian.md
├── monitors/monitors.json
├── src/
│   ├── server/               # MCP, web server, log, proposal queue
│   ├── canvas/               # drawing page
│   ├── engine/               # rig, world, renderer; shared with the film
│   └── film/                 # Remotion project
├── dist/                     # built files, committed so installing needs no build
├── prototype/index.html
├── evals/
└── README.md
```

TypeScript throughout. `engine/` must not import from `canvas/` or `film/`.

Plugin agents cannot set `permissionMode`, `hooks` or `mcpServers` in their own file; Claude Code ignores those fields. `background` and `tools` are supported.

## Milestones

Each one ends with something you can play. Do not start the next until its check passes.

### 0. Prove the connection
Bare plugin, a page with one button, and options A, B and C.
**Done when:** a click makes an idle Claude Code session answer on the page, with the delay measured 10 times per option. Record the choice in `docs/decisions.md`. Target: a typical delay under 5 seconds.

### 1. Port the prototype
Split it into `engine/` and `canvas/`, make it deterministic, and write the event log.
**Done when:** it feels the same as the prototype, and replaying a log twice gives identical frames.

### 2. The agent takes a turn
Add `look`, `say`, `act`, `fix_rig`, `update_world` and the improv prompt.
**Done when:** in five sessions with different drawings, the agent's first line refers to something actually in the drawing, and arrives within 15 seconds.

### 3. Live proposals
Add proposer subagents, testing, the queue and the sandbox.
**Done when:** in a 10-minute session the agent offers at least four proposals, none break the page, every refusal leaves no trace, and the main agent answers while proposals are being written.

### 4. From story to game
The character always plays by itself. Nobody steers it, and there is no score and no losing. The person's moves are drawing and talking, and those make it a game.

1. The agent sets a **problem** that belongs to the page: a river, a locked door, a hungry guard.
2. The character goes to it, tries by itself, and fails in a funny way.
3. The person draws or says something: a bridge, a bribe, "the guard is afraid of soup".
4. The agent decides what it is and gives it a **use**: stand on, climb, open, carry, scare or feed. The character goes and uses it.
5. It works, or half works, with a consequence. A strange answer that fits the story beats a sensible one. Solving the problem turns the page.

Needed in the engine: objects with a use, a character that goes to a thing and uses it, and obstacles that stop it until something changes.

**Done when:** in five sessions with different drawings, each has at least two problems that are solved by something drawn and one by something said; the character starts using a drawn answer within 15 seconds; and at least one odd answer works in a way that nobody planned.

### 5. The documentary
**Done when:** three very different sessions produce films with clearly different tones, and each film shows the original drawing, one failure and one refused idea.

### 6. Release
README with a demo film, install steps, token cost of a typical session, and a clean install on a second machine.

## Testing

- **Engine:** unit tests for the rig on a saved set of drawings (stick figure, blob, animal, single line, chaos), and frame comparison for replays.
- **Proposals:** deliberately bad ones that throw, loop forever, try the network or fail to undo.
- **Improv:** saved world states scored on: one new thing, specific, leaves an opening, no assistant phrases.
- **Fun:** five people who have not seen it. Watch without helping. Count laughs, and note when they stop drawing.

## Risks

| Risk | Response |
|---|---|
| Moves reach the agent too slowly | Milestone 0 decides early; the canvas always reacts on its own |
| The agent becomes polite and bland | Improv evals; the refusal log as taste feedback |
| Proposals feel like a menu | One at a time, with quiet gaps |
| Token cost | Two or three ready at most; a cheaper model for proposers; show usage at the end |
| Film rendering is slow or hard to install | Install on demand; the canvas replay is the fallback |

## Not in the first version

Several people on one canvas, hosted sessions, recorded voices, agents other than Claude Code, sharing worlds.

## First prompt for Claude Code

> Read PLAN.md and prototype/index.html. Do milestone 0 only. Check the current Claude Code docs for plugin monitors and channels before writing code. Build the smallest plugin that tests options A, B and C, tell me exactly how to run each one, and record the measured delays and your recommendation in docs/decisions.md. Stop there so I can try it.
