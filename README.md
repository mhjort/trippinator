# trippinator

*Hallucinate responsibly.* A Claude Code plugin for playing with an agent instead of assigning it work. See [PLAN.md](PLAN.md) and [docs/decisions.md](docs/decisions.md).

**Status: milestone 3.** Draw someone, with a simple pen or with brush, fill and mirror, and bring them to life. The agent looks at your drawing, names them, and plays along: it talks, reacts, draws things of its own and remembers the story. Draw more, also on the character itself, or type to it on the page. Meanwhile its helpers invent surprises for your story, which you can take or refuse. The story is a book: the agent turns the page and draws a new place when the story moves on, you can turn and leaf back too, and in the end you can read, print or save it. Everything is logged and can be replayed exactly. Some [sample sessions](docs/sessions.md).

## Try it

`dist/` is committed, so running the plugin needs no install. Use one session per project folder at a time.

```sh
claude --model claude-sonnet-5-6 --plugin-dir ~/Projects/own/trippinator --allowedTools 'mcp__plugin_trip_canvas__*'
```

On the author's machine, use `claude-personal` instead of `claude`. If your account has no Sonnet 5.6, `--model sonnet` works too.

Type `/trip:start` and open the address it prints.

`--allowedTools` stops permission prompts for the session. To make that permanent, add `mcp__plugin_trip_canvas__*` to `permissions.allow` in your settings.

Two other ways for moves to reach the agent exist for comparison: `/trip:start wait`, and `/trip:start channel` with `--dangerously-load-development-channels plugin:trip@inline`.

## Develop

```sh
npm install
npm run dev        # the page alone, with instant reload; no agent, no log
npm run build      # page and server into dist/
npm run typecheck
npm test           # needs a build and Google Chrome
npm run replay -- .trip/<session-id>/events.jsonl
node scripts/bench.mjs <folder of a running trip>   # 10 moves, about a minute
```

`evals/run.sh .trip/eval/1` plays five live sessions with scripted drawings and prints what the agent did. It uses tmux, Chrome and your Claude quota. `TRIP_MODE=long` plays longer ones, `TRIP_MODE=ask` checks that plain requests really happen, and `TRIP_MODE=ideas TRIP_MINUTES=10` answers proposals. `TRIP_MODE=book` turns pages.

- `src/engine/`: rig, world, drawing and replay. No browser, no clock, no randomness.
- `src/canvas/`: the page.
- `src/sandbox/`: runs the code of agents' ideas, cut off from everything.
- `agents/proposer.md`: how a helper writes an idea.
- `src/server/`: MCP tools, web server, log, and the monitor.

Plans that are not built yet: [docs/ideas.md](docs/ideas.md).
