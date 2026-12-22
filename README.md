# trippinator

*Hallucinate responsibly.* A Claude Code plugin for playing with an agent instead of assigning it work. See [PLAN.md](PLAN.md) and [docs/decisions.md](docs/decisions.md).

**Status: milestone 1.** Draw someone, bring them to life, and draw things in their way. The agent hears about it and comments. Everything is logged and can be replayed exactly.

## Try it

`dist/` is committed, so running the plugin needs no install. Use one session per project folder at a time.

```sh
claude --model sonnet --plugin-dir ~/Projects/own/trippinator --allowedTools 'mcp__plugin_trip_canvas__*'
```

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

- `src/engine/`: rig, world, drawing and replay. No browser, no clock, no randomness.
- `src/canvas/`: the page.
- `src/server/`: MCP tools, web server, log, and the monitor.
