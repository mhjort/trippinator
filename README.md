# trippinator

*Hallucinate responsibly.* A Claude Code plugin for playing with an agent instead of assigning it work. See [PLAN.md](PLAN.md).

**Status: milestone 0.** One button, and three ways for a click to reach the agent.

## Try it

`dist/` is committed, so running the plugin needs no install. Use one session per project folder at a time, because the monitor's outbox belongs to the folder.

```sh
# A. plugin monitor, and C. waiting tool
claude --plugin-dir ~/Projects/own/trippinator --allowedTools 'mcp__plugin_trip_canvas__*'

# B. channel (research preview)
claude --plugin-dir ~/Projects/own/trippinator --allowedTools 'mcp__plugin_trip_canvas__*' \
  --dangerously-load-development-channels plugin:trip@inline
```

Then type `/trip:start monitor`, `/trip:start channel` or `/trip:start wait`, open the address it prints and poke the button. The page shows the delay of every answer.

`--allowedTools` stops permission prompts for the session. To make that permanent, add `mcp__plugin_trip_canvas__*` to `permissions.allow` in your settings.

## Measure and develop

```sh
node ~/Projects/own/trippinator/scripts/bench.mjs   # in the folder of a running trip: 10 clicks, about 2 minutes
npm install && npm run typecheck && npm run build && npm run smoke
```
