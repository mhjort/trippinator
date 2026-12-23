# <img src="docs/trippinator-logo.png" alt="trippinator" width="480">

*Hallucinate responsibly.* A Claude Code plugin for playing with an agent instead of assigning it work. See [PLAN.md](PLAN.md) and [docs/decisions.md](docs/decisions.md).

## Watch

[![A drawn ghost, a moth and a deleted scene, from a film that trippinator made](docs/film.gif)](videos/film.mp4)

Every trip can end as a documentary about itself. This is *The Fearless Ghost*: [watch it with its music](videos/film.mp4) (1:28). An agent wrote it from what had happened in the story, and decided by itself to be a nature programme that is wrong about its animal.

The stories themselves, six of them, played live. The human side is a script, the agent's words are its own, and nothing is cut out. There is no sound.

- [The cat who never paid](videos/cat.mp4) (1:35)
- [The boat that was afraid of water](videos/boat.mp4), and says it is a restaurant (1:49)
- [The monster who wanted to be invited](videos/monster.mp4), with a cake that is taken back (2:08)
- [The tank who would rather grow flowers](videos/tank.mp4), with a battle, because somebody asks for one (1:40)
- [The whale with a bus ticket](videos/whale.mp4), where the sea comes out of the paper in 3D (1:32)
- [The ghost who was afraid of the dark](videos/ghost.mp4), and somebody who is afraid of her (1:42)

## Start

Copy this, and paste it into [Claude Code](https://claude.com/claude-code). It installs trippinator, and then you play.

```text
Set up trippinator for me, so that we can go on a trip together. It is a Claude Code plugin: I draw a character in my browser, you bring it to life, and we take turns making the story stranger. The source is https://github.com/mhjort/trippinator

1. Check that `node --version` is 20 or newer. If it is not, tell me how to get it, and stop.
2. Install the plugin. Run these one after the other:
   claude plugin marketplace add mhjort/trippinator
   claude plugin install trip@trippinator
3. Ask me one question: may the canvas tools of this plugin run without asking me each time? Playing is no fun otherwise. If I say yes, add "mcp__plugin_trip_canvas__*" to permissions.allow in .claude/settings.local.json in this folder, and keep everything else that is in that file.
4. Then tell me to type these two commands, one at a time, and nothing more:
   /reload-plugins
   /trip:start
   The second one prints an address. I open it in my browser and draw someone.

If a step fails, show me the error and say what you would do about it. Do not work around it.
```

Next time, `/trip:start` is all you need, in any folder. Trips are saved in `.trip` in the folder where you start. It works well on Sonnet, which is fast: `/model sonnet`.

When the story has gone far enough, choose **Make a film of it** in the menu, or type `/trip:film`. You get a documentary of about a minute about how your world came to be. In what tone, you find out when it starts. You can cut it, add a line of your own, and save it as a video.

To update: `claude plugin marketplace update trippinator` and `claude plugin update trip@trippinator`. To remove it: `claude plugin uninstall trip@trippinator`.

Only Claude Code is supported for now.

## What it is

**Status: milestone 4.** Draw someone, with a simple pen or with brush, fill and mirror, and bring them to life. The agent looks at your drawing, names them, and plays along: it talks, reacts, draws things of its own and remembers the story. Draw more, also on the character itself, or type to it on the page. Meanwhile its helpers invent surprises for your story, which you can take or refuse. The story is a book: the agent turns the page and draws a new place when the story moves on, you can turn and leaf back too, and in the end you can read, print or save it. Things get in the character's way, and what you draw or say is the answer. What you ask for hangs on the page as a balloon until it is there. Draw a door and your character goes in; circle something with the magnifying glass and there is a place inside it. Draw a person, a dog, a car, a boat, a bird, a fish or a snake, and it moves like one. So does what you draw later: the car drives about, the dog trots along. Your character stops to rest, picks things up, sits down on them, and talks with whoever it meets. Undo takes your last move back with everything that came of it, so you can see what else could have happened. Draw a ball and it rolls: your lines are its ramps. The art style follows the story. A page keeps to one thing at a time and leaves pauses, unless you ask for chaos. Now and then a page pops up into 3D: your flat drawing gets a round body and walks off into the distance, and you go on drawing as before. Everything is logged and can be replayed exactly. Some [sample sessions](docs/sessions.md).

## Run it from the source

`dist/` is committed, so this needs no `npm install`. Use one session per project folder at a time.

```sh
claude --model sonnet --plugin-dir <path to this repository> --allowedTools 'mcp__plugin_trip_canvas__*'
```

Then type `/trip:start`.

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

`evals/run.sh .trip/eval/1` plays five live sessions with scripted drawings and prints what the agent did. It uses tmux, Chrome and your Claude quota. `TRIP_MODE=long` plays longer ones, `TRIP_MODE=ask` checks that plain requests really happen, and `TRIP_MODE=ideas TRIP_MINUTES=10` answers proposals. `TRIP_MODE=book` turns pages, `TRIP_MODE=game` answers problems, `TRIP_MODE=ways` draws a door and uses the magnifying glass, and `TRIP_MODE=deep` asks for 3D.

- `src/engine/`: rig, world, drawing and replay. No browser, no clock, no randomness.
- `src/canvas/`: the page.
- `src/stage/`: gives drawings a body on pages that pop up, with three.js.
- `src/sandbox/`: runs the code of agents' ideas, cut off from everything.
- `agents/proposer.md`: how a helper writes an idea.
- `agents/director.md`: who keeps a page calm from behind the scenes.
- `src/server/`: MCP tools, web server, log, and the monitor.

Plans that are not built yet: [docs/ideas.md](docs/ideas.md).

## Licence

Copyright 2026 Markus Hjort. Licensed under the [Apache License 2.0](LICENSE). The built files in `dist/` contain other software and fonts under their own licences: [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).
