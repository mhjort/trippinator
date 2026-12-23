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
| Interface | React | Buttons, dialogs and lists without code by hand. The film does not need it (see 21) |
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

## 6. Live proposals

**Check of milestone 3: passed**, with a scripted person. Two 10-minute sessions on Sonnet 5.6, side by side:

| | cat | robot |
|---|---|---|
| Proposals offered (needed: 4) | 17 | 15 |
| Accepted / refused | 9 / 8 | 8 / 7 |
| Page errors, broken ideas | 0 | 0 |
| Things said to the agent, answered | 17 of 17 | 17 of 17 |
| Delay of the agent's line, median / longest | 1.9 / 7.7 s | 1.8 / 4.8 s |
| 99% of frames within | 16.8 ms | 16.8 ms |

That refusals leave no trace is checked by a test that compares the world before and after. Whether the ideas are funny takes a person.

**How it works.** The agent sends `trip:proposer` helpers to the background, each with a role. A helper looks at the scene, writes one idea as code, and hands it in with `submit_proposal`. The server rehearses it in a hidden copy of the world, built from the session's log. The helper gets back either the reason it failed, or a picture of the ghost and of the idea two seconds after the yes. Ideas that work wait until the agent calls `offer_proposal`, which rehearses again, because the world may have changed. Every idea that worked is kept in `.trip/<session>/proposals/`, refused ones too.

**The sandbox is QuickJS, not an iframe or a Worker.** The plan suggested a sandboxed iframe and asked whether an endless loop in it could freeze the page. QuickJS is a small JavaScript interpreter compiled to WebAssembly, and it avoids the question:

- The code has no page, network, files, clock or timers to reach. There is nothing to block.
- An endless loop is cut off after a counted amount of work, in about a millisecond, and the idea is thrown out.
- It runs inside the world's own step, in the browser and in Node alike. So a session with agents' code still replays exactly, and the server can rehearse without a browser.
- Price: it is slower than the browser's own JavaScript (about 0.5 ms for a busy frame), and the page and the server are each about a megabyte bigger. The page's policy now allows WebAssembly, but still no `eval` and no outside requests.

**Ideas ask, the world does.** The code never touches the world. Each frame it returns lines to draw and wishes ("half gravity", "jump", "drop this"), which the world checks and owns. The plan had each idea undo its own changes with `off()`. Now there is no `off()` to get wrong: switching an idea off removes everything it brought.

Other choices:

- During a trip only agents' ideas are offered. The prototype's six are still there without an agent, and through `change_world`.
- An offer without an answer leaves after 30 seconds.
- Five ideas fit on the stage. After that the oldest leaves, but never while an undo is open.
- A direct request, such as "I want a snail that follows us", goes to a helper too, and appears without a yes or no.
- The page saves the code of every offered idea in the log, or a replay would be impossible.

**Lines drawn on a living character stick to it.** It holds still while you draw. A line belongs to it if most of it lies on the character, or if it starts on one of its lines. Anything else falls to the ground as an object, as before.

## 7. Drawing tools

For people who can draw, without scaring those who cannot: pen, brush, fill, eraser, four widths, eight colours, smoothing, mirror, undo and redo.

- **The brush** follows the pressure of a real pen. With a mouse it follows speed: slow is thick, fast is thin. The page turns either into widths in the log, so a replay needs no timing. Drawing them took a few lines, so there is no brush library.
- **Fill is a paint bucket that understands lines.** Inside one closed line, the colour belongs to that line. Between several lines it becomes a patch, which moves with the limb it lies at but is never taken for a limb. Gaps up to 18 pixels are closed. Colours lie under all lines, as in a colouring book, so the order of work does not matter.
- **Mirror joins halves.** Half a head drawn from the axis back to the axis becomes one closed shape, which the rig recognises. Anything drawn across the axis is whole already and is left alone.
- Fill and eraser also work on the living character and on objects. The agent hears about it.
- A stroke only gained optional properties, so old logs still play and the comparison with the prototype still holds.

**Controls stay out of the way.** The tools are a strip at the left edge, open while a character is drawn and folded into one button when it comes alive. The bottom is one row: the person's words, which get most of the width and grow with the text, and one main button. The rest is under More. Everything fades while a line is drawn. Keys work with the tools folded: P, B, F, E for tools, 1 to 8 for colours, [ and ] for width, S, M, and T for the strip. During play the controls cover less than 6% of a 1000 x 700 page, and a test keeps it so.

Known limits:

- Drawing on a swinging limb uses the limb's resting place, so the line can land a little off.
- A mouse has no pressure, and no real pen or tablet has been tried yet.
- The rehearsal of a proposal shortens the waiting between moves, so changes made on a walking character may be missing from its hidden copy.

## 8. Storybook

**Check: two live books on Sonnet 5.6**, five pages each, with a scripted person. All pages were asked for in words or turned by hand, all showed the right place at a glance, and the lines after leafing back knew what had happened since. No page errors. The agent also turns pages unasked: five times in a four-minute session where nobody asked.

**One kind of trip, not two.** The person does not choose between a road and a book. Page one is the road. After it, `turn_page` opens places that the agent draws: colours from a list of twelve moods, a backdrop of up to 40 strokes that draws itself, and where the character stands, how large, or whether it is there at all. These pages do not scroll, and have no storms.

- **What stays, what travels.** Objects, ideas, light, treasure and where the character stood belong to the page, and are as they were when somebody leafs back. The character's body, its name, the goal and the story are shared. The agent can bring ideas along (`bring`), as a fresh copy. Ideas without an answer follow by themselves.
- **The person turns pages too**, with the lower corners or the arrow keys. Past the last page there is an empty one, and the agent decides where that is.
- **A closed page stands still.** Keeping all pages running would cost time for things that nobody sees.
- **The turn is one input in the log.** The other page opens at once, and the turning is only drawn: both pages, cut along a fold. So nothing has to wait for the animation, and the film can use it. With reduced motion there is no animation.
- The agent's page turn waits until the person has finished a line.
- **The book** (More, Read the book) shows every page as a picture with what was said there. Save makes one file that needs nothing else, and Print goes through the browser.

Known limits:

- "Watch its origin" replays only the open page.

## 9. The character plays by itself

Decided by the author: this is a storyteller on autoplay. There is nothing to steer, also when it becomes a game. The person has two moves, drawing and talking, and what they draw and say is the game.

- The buttons Walk, Dance and Panic are gone, and so is Stand. "Dance!" in the talk box does it. A tap still pokes the character, which is a joke and not a control.
- The turning of pages stays: it chooses what to look at, not what the character does.
- Milestone 4 in the plan was a playable level, built in stages. It is now a problem on the page that the person solves by drawing and talking.

## 10. Problems (milestone 4)

The agent puts something in the way (`set_problem`). The character walks up to it, tries, and fails, by itself and for as long as it takes. What the person draws or says is the answer, and the agent decides what it is and does (`try_answer`).

- **The engine plays, the agent decides.** Six uses (give, throw, climb, ride, wear, talk) and eight outcomes (falls, flees, shrinks, opens, sleeps, joins, eats, nothing) are ready-made animations, so the character moves at once and any drawing works with any use. Tests run all 48 pairs, on the road and on a page.
- **Never stuck.** Every step has a time limit. A thing behind the problem comes hopping to the character. Rubbing the problem out is an answer too.
- **Nothing is lost.** `works: false` is half an answer: the problem stays, a little later the character tries again.
- A solved problem is a move for the agent, which then turns the page.

## 11. Wishes as balloons

What the person types hangs on the page as a speech balloon, at once, before the agent has read it.

- **Where.** The page guesses a place from the words (a hat: the head; rain: the sky). The agent corrects it with `say` and a `promise`: head, body, feet, sky, ahead, behind, ground or a certain thing.
- **States.** Heard; promised, with a scribbling pencil; there, when it bursts at the place of the thing. Talk that asks for nothing fades when the agent answers.
- **A promise is kept.** The agent is reminded after one and two minutes. After that the balloon goes away.

## 12. Art styles

Nine styles: scribble, ink, watercolour, linocut, chalk, blueprint, comic, papercut, neon. Each has its own line, fill, colours, paper and font. The agent picks one from the first drawing and changes it when the story changes its tone.

- **A style changes how things are drawn, never what was drawn.** It is applied in the renderer, so the log, old trips and the agents' ideas work unchanged. The agent's own look at the character is always in the plain style.
- **It belongs to the page.** The book keeps all of them. A new page takes over the style of the one before.
- A change sweeps over the page from left to right. With reduced motion it is immediate.
- All nine run at 60 frames a second on the laptop it was built on, on the road and on a page.
- The fonts are inside the page, which adds about 0.4 MB. All are free to share: [licences](../THIRD_PARTY_LICENSES.txt).

## 13. Physics, when the character is a ball

A round character without legs rolls (`src/engine/physics.ts`). The agent can also switch physics on for anybody, on one page or for a while, and off again.

- **Still nobody steers.** The ball has a small will of its own along the ground, and gravity does the rest. Lines that the person draws hang in the air as solid ramps, so drawing is the way to play.
- **A ramp needs no judge.** When the ball gets to the other side of a problem, over whatever was drawn, it is solved, and the agent only hears about it. Everything else (a fish, words) goes through `try_answer` as for the others.
- It cannot jump over a problem by itself: its hops are always lower than the thing.
- **Never stuck.** After two seconds without getting anywhere it tries the other way, then it hops through the line that holds it.
- What the agent drops is loose and gets knocked along. Things do not collide with each other.
- **No library.** One circle against lines is little code, and it has to give the same result in every replay. Old logs do not switch it on, so they replay as before.

## 14. Doors and zooms

The page turn is one of four ways to a new page (`way` in `turn_page`, `src/engine/gate.ts`).

- **Door.** The character walks into a thing that somebody drew, and the page opens inside it. The same door stands on the other side. If the road is long, the door comes to meet it, so it never takes more than about seven seconds.
- **A door solves the problem.** With something in the way, going through the door is the answer, without a separate use first. The page and the solution are one step for the agent.
- **Zoom in.** The person circles something with the magnifying glass, a tool that is there once the character lives. What was circled stays marked while the agent looks at it, and then turns out to hold a place.
- **Zoom out.** The old page was a small detail of the new one. This is the agent's own surprise.
- **One picture for all three.** The inner page is seen in a spot of the outer one, and the view dives into it. Leafing back runs it the other way round.
- The magnifying glass is a tool of its own, and not a circle drawn with the pen: a drawn circle is a thing, and nobody should have to guess.
- With reduced motion the page simply changes.

## 15. What kind of body it is

The drawing may be a person, an animal, a car, a ship, something that flies, a snake, a fish, something that hops, or a ball (`src/engine/form.ts`).

- **The engine guesses at once, the agent knows better.** Wheels, four legs, a hull with a mast and one long wave can be seen in the shape. A bird or a plane cannot, so the agent sets it with `moves_as` after it has seen the drawing. It can change later: "it's a rocket" makes it one.
- **Still nothing is redrawn.** Wheels turn with everything inside them, as far as the car has gone. Arms of a flyer are its wings. A ship brings its own water, also in the desert.
- **The kind is about moving, not about the story.** A car gets problems, uses things and goes through doors like everybody else.
- Flying is only drawn higher. For everything else the character is on the ground, except that it passes over low things without a jump.
- Old logs have no kind, so they replay as before.

## 16. The world waits while you draw

- From the first touch until 1.1 seconds after the last stroke, nothing moves. Picking a colour or a tool makes it wait 2.5 seconds, so a drawing in several colours stays one thing. The same goes for the eraser, and for the magnifying glass while it is held. A tap is no drawing, so the character still reacts at once.
- The canvas just takes no steps. The log counts steps, not time, so a replay is exact and has no pauses in it.
- When the wait is over the drawing lands at once (input `done`), instead of after the engine's own 0.85 seconds.
- The agent can still talk and act during the pause. Its page waits until the drawing is done.

## 17. Things live, too

- A car, a ship, an animal, a snake or a person that is drawn later comes alive by itself (`src/engine/life.ts`). It has a body like the character's own, so there is one way of moving, not two.
- **The guess is stricter than for the character.** A table has four legs, glasses are two circles, and a rope is a wave. What is not sure stays a thing, and the agent wakes it with `act` and `thing`, or makes it stand still again.
- It stays near the character and keeps up with it, because something that drives off for good is lost. It is not in the way, so nobody has to jump over it all the time.
- It holds still when it is the answer to a problem, or a door. Its wheels and legs follow from how far it really moved, so they also turn when the character rides it.
- It belongs to its page and does not come along to the next one.
- Only sessions started with `lively` do this, so old logs replay as before.

## 18. The character does not walk all the time

- **It stops by itself** (`src/engine/beats.ts`): a rest every 9 to 16 seconds, a close look at a large thing, and a small one is picked up, carried for a while and put down. In tests it stands still for 12 to 45% of the time.
- **It talks** with everybody who lives. They face each other, and speech balloons appear one after another. A talk that it begins by itself is a scribble, like in a silent film. The agent hears `characters_met` and its words take the place of the scribbles, so nobody waits for the agent.
- **The agent sets the beats that matter** with `interact`: look, pick_up, put_down, push, sit, hug, talk, rest.
- The poses are lean, hands and seat, added to how each kind of body moves. A blob without arms leans and squashes, so every drawing can do everything.
- A problem, an answer, a door, a dance or a page turn ends the moment at once. With a problem open it does not rest by itself, because its attempts already have pauses.
- Old logs have no `acts`, so they replay as before.

## 19. Undo, and another try

- **Undo takes back one move of the person**: a drawing, a sentence, a colour, a yes, a look through the glass, even the birth or a new start, together with all that came of it, page turns included. Redo brings that version back. The world runs backwards for less than a second, so that one sees what is undone.
- **The world is built again from the log** up to that moment (3 to 5 ms for two minutes of story). It is not changed back, so nothing can be forgotten.
- **Nothing is deleted.** The log gets a line `rewind` with the place where the story goes on. `path()` gives the entries of the version that is told now; the others stay for redo, and for the film.
- **The agent's memory goes back too**: the facts of the story, and which ideas were on stage. What the person refused stays refused, because that is their taste.
- **The agent may be in the middle of something.** Until it has answered `human_took_back`, the server turns away everything that would change the page and says why. Otherwise a page for a drawing that never was would open ten seconds later.
- The engine is exact, the agent is not. The instructions ask it to go another way the next time, because that is why somebody undoes.
- After a new move, redo is gone from the strip. The version is then in the menu, under "What else happened", with its last picture. Going there keeps the one that was open.

## 20. Company, and videos

- **Friends come along.** Up to three who live or have joined the character come to the new page, through a door or when the page is turned, with the same numbers. They stay on the old page as well, as the character does. The agent can leave them behind with `alone`. Through a magnifying glass the character goes by itself. Old logs have no `company`, so they replay as before.
- **Videos are made from the log** (`npm run record -- <events.jsonl> <video.mp4>`): the story is played again in Chrome, frame by frame, and ffmpeg packs it. So any session can become a video afterwards, in 1080p and without a dropped frame. Lines that took no time in the log are drawn at the speed of a hand, and words are typed. There is no sound yet.
- `evals/story.ts` plays six stories live, for `videos/`. The human side is a script; every word of the agent is its own, and nothing is cut out. A story that did not end well is played again. Two recordings (cat, ghost) stop a few seconds early, before an offer that nobody answered.
- Videos are in Git LFS. `.lfsconfig` leaves them out when somebody clones the repository, because installing the plugin is a clone.

## 21. The film

- **No Remotion, and nothing to install.** The plan was to render with Remotion. The canvas page is open anyway, draws with the same engine, and knows the fonts. So it plays the film and saves it as well, with the video encoder of the browser and the library mediabunny (MPL-2.0). No licence question for larger companies, no ffmpeg, no download at the first film. A minute of film at 1080p takes about ten seconds to save. It needs a browser that can encode H.264, VP9 or AV1.
- **The agent writes scenes, not code.** Seven kinds: title, drawing, clip, interview, deleted, undone, card. Every scene points at a real moment in the log by its number, so nothing in the film is invented. `src/film/film.ts` checks it: the original drawing, one failure, a refused idea if there was one, and 45 to 90 seconds. The author then sees one picture of every scene.
- **Seven looks** carry the tone: letters, grade, camera, cuts, the way the narrator's words appear, and music. The tone itself is the author's, in its own words.
- **The tone stays secret.** The documentarian answers only that the film is ready, and the page says no more than that before the first picture.
- **The rough cut comes after the premiere**, since a list of scenes would give the tone away. The person can take out scenes and add one line.
- **The narrator is text.** The music is computed from the look and the length, so the same film always sounds the same.
- **Drawing has the speed of a hand**, whatever the log says: a line that took no time is drawn, and somebody who thought for a minute does not think on film.
- `npm run film -- <session folder> <film.mp4>` saves the film of a stored session. `TRIP_PLAYER=story.ts TRIP_MODE=film evals/run.sh …` plays a story, refuses an idea, and has the film made.

Captions on drawn pages have paper around the letters, because the agent does draw behind them, whatever it is told.

**Still open.** In the first three live sessions one film was made, in 40 seconds. In the other two a safety classifier stopped the documentarian after it had read the material, without saying why. Milestone 5 is not done until three different sessions have their films. (23 December: two more sessions were played, and both got their film at the first try, after 36 and 37 seconds.)

**When there is no film**, the agent says so with `film_failed`, and the page asks the person whether to try again. The agent never tries again by itself, since a refusal may have a reason. If no answer comes at all, the page stops waiting after six minutes. A finished film stays in the menu, so "Later" is not "never".

## 22. Pages that pop up

A page can rise out of the paper: the place gets depth, the drawings get round bodies, and the camera moves. The agent does it with `deep` in `turn_page` and `act`, the person in the menu. It belongs to its page, like the style, and is meant as a rare surprise.

- **3D is another way to draw a page, not another world.** The coordinates are those of the flat page, and the log and undo know nothing of it. At first the story stayed in one plane, too. Part 23 tells how that changed.
- **People draw as before.** The pointer is translated to the spot of the story under it. The camera follows the clock of the world, which stands still while somebody draws.
- **Seen straight on, everything is where it was.** What stands further back is larger, to make up for the distance.
- **The camera follows from the world alone** (`src/engine/depth.ts`), so replays, the book and the film show the same.
- **A closed line swells like a cushion** (`src/stage/puff.ts`), other lines stay lines. Faces are there on both sides. So turning around gives the same picture as mirroring did, and nobody has to invent a back. Wheels stand on both sides of the car.
- **The place is not 3D.** Its strokes are sorted into at most six sheets, drawn by the same code as ever, on a slant. So all styles work, and it still draws itself.
- **Only the figures need WebGL.** They are drawn with three.js and copied onto the ordinary canvas. That is why turning pages, the book and the film work without changes. Without WebGL the figures stay flat and stand in the depth, like a paper theatre.
- **Every style has its own surface**: hatching, dots, knife marks, wash, paper, glass with light in it.
- Old logs have no `deep`, so they replay as before.

Cost: 1 to 8 ms for the body of a new drawing. A character with three friends in front of 40 strokes runs at 60 frames a second in all nine styles, at 2880 x 1800 on the laptop it was built on. three.js adds 0.5 MB to `dist/main.cjs`, which is now 5.0 MB.

Known limits:

- Blank shapes become solid, since a body cannot be seen through.
- Stick figures gain little: only their heads get a body.
- Sheets are placed exactly at the ends of the ground, and up to about 15 pixels off elsewhere. The agents' ideas and the balloons are exact near the character.
- Ideas of agents stay flat.
- "Watch its origin" shows the flat page.

**Check: four live sessions on Sonnet 5.6**, with a scripted person. "Make this 3D" was done after 2.2 and 2.9 seconds. A forest "where everything comes out of the paper" came popped up both times, after 7.8 and 12 seconds. In two books where nobody asked, the agent used it once in one (inside a wall) and not at all in the other. No page errors. Answers took 5.7 seconds in the middle, against 3.2 to 5.6 in the sessions of the day before; what causes the difference has not been measured. The sessions also showed that agents draw a filled shape and then the same line as its outline: that is now one body.

## 23. Walking into the depth

The first one to play with a page that had popped up said: the world is 3D, but the movement is still a flat plane. Now everybody there has a depth (`z`), too. The character wanders to the back and to the front, goes over to treasures and around large things, and still jumps over small ones. Nobody steers it, as before.

- **Whoever stands at the same depth shares the same coordinates**, those of the flat page. So the rules for problems, talks, doors, touching and carrying stay as they are. They only wait until the character has come to the depth of the thing (`apart` in `src/engine/roam.ts`).
- **What is far away is small**, a little more than half as large at the very back. That is more than the camera would give, because the drawn ground is not deep.
- **The person draws at the depth where the character stands.** So a line lands under the pen, and drawing on the character works anywhere. The eraser and the paint look for each thing where it is seen.
- **A problem cannot be walked around.** It has to stay a problem.
- **What was drawn on top of something else stays with it** when the page pops up. Large things stand further back, so that they hide nobody.
- **Speech, names and balloons keep their size**, wherever the character is.
- **The places of the story are behind all this.** Nobody disappears behind a house.
- Pages with a ball stay in one plane: a ramp that is drawn flat has no clear depth.
- Agents say `depth` "near" or "far" for what they drop.
- Stories begin with `roams` in the log. Those without it replay and look exactly as before, which was compared for five real ones.

The same game showed an older mistake: several treasures were spread 450 pixels apart, also on a drawn page, which has edges. The third sausage lay 400 pixels outside, where nobody could find it. Now they share the room that is left.

## 24. Room and silence

The person who plays most said: there is too much noise on a page, the reader cannot follow the story, and pauses matter. The log of their last game agreed. Lines came as little as 2.4 seconds apart, up to eight things of the agent stood about, and thunder struck eight times in 139 seconds. The storyteller had the rule "add exactly one new thing per turn" all along. It could not see the sum of its own lines, the helpers' ideas and what the world does by itself.

**So the canvas keeps the calm, and the prompt only explains it** (`src/engine/pace.ts`):

- **What nobody asked for waits its turn**: until the last line has been read (4 to 7 seconds, by its length), a talk is over, and some silence has followed. Of two lines that wait only the newer is said, and none is said late.
- **The person never waits.** An answer to them, or what they asked for, comes at once. The server knows, because the tools carry the number of the move or the wish.
- **What belongs to a line comes with it**: "The dragon arrives", and there it is.
- **A page has room for two things of the agent.** A problem, a creature, a hunt or an idea takes one place each. On a full page the tool says no, and what is there. What the person draws or asks for does not count against them. `act` can `clear` things, never those of the person.
- **By itself, once a page**: one thunder, one talk, one offer, each only when it is quiet.
- A backdrop has 14 strokes at most.
- **Chaos on request**: `crowded` belongs to the page. Then there are many things, but still not many speeches.
- All of it runs on the clock of the world, so replays and undo are exact. Stories begin with `paced` in the log; those without it play as before.

**The director** (`agents/director.md`) looks at a page from behind, when it is full or much has happened and the person is doing nothing: at most once a page and once a minute. It can clear, switch off, call a silence, or leave a note, which reaches the storyteller with the result of its next tool. It cannot touch what the person drew or asked for, nor an open problem, and it comes too late when the page has been turned. `TRIP_DIRECTOR=off` leaves it out.

**Check: live sessions on Sonnet 5.6** with a scripted person, before and after (`TRIP_MODE=pace`, measured with `scripts/pace.ts`):

| | before, 3 stories | after, 4 stories |
|---|---|---|
| Shortest time before a line nobody asked for | 0.7 s | 4.2 s |
| Such lines after less than 4 seconds | 8 of 25 | 0 of 21 |
| Most things of the agent on a page nobody wanted crowded | 7 | 2 |
| Strokes in a backdrop | 9 to 17 | 7 to 11 |
| Answers to the person, in the middle / longest | 4.2 / 14.6 s | 5.1 / 12.5 s |

- **"Lots of tanks" was first lost.** The storyteller left the battle to a helper, and the desert stayed empty for 103 seconds. Now it has to drop the crowd itself. In three more games 7 to 8 tanks were there about 9 seconds after the words. In these games 2 of 34 unasked lines came after about a second: one was an answer to the person after all, the other a page that turned too early, which has been corrected since. Where the person had asked for targets, up to 6 things stood on the page.
- **The director is quick and careful**: 4 to 8 seconds, and most often it changes nothing. In twelve looks it switched off one idea, called two silences and left seven notes. Whether the notes make a story better has not been measured.
- Answers took a little longer in these few stories. What part of that is chance is not known.

## 25. Boats and horses

Somebody told a story about Santa and asked three times that he should use the boat. The storyteller wrote "Captain Santa boards", and Santa stood next to it. There was only `sit`, for a moment, and on anything alive it did nothing at all. On the next page the boat had lost the mark that it was asked for, and the director cleared it away.

- **Riding is a state, not a moment** (`src/engine/ride.ts`). `interact` with `ride` puts the character in or on a thing, which carries it from then on, at the speed of the thing, in the air if it flies, also through page turns and doors, until `get_off`. `drop` with `ride` draws a boat and puts it in at once.
- **In or on.** In ships and cars it stands, and the hull hides its legs, even when the boat is only an outline: the largest wide shape counts as the hull, also with an open side. On all else it sits, at the lowest place on top.
- **A thing that is too small grows** until somebody fits, at most to 1.8 times its size.
- **What is being ridden is never cleared**, and things keep the mark that the person asked for them when they come along.
- `sit` on something that carries people means `ride`. `ride` on something that is not there is refused, with a list of what is there, so that no line says "aboard" when nobody is.
- New stories have `rides` in their log. Old ones play as before, and cannot ride.

**Check**: two live stories on Sonnet 5.6 with a boat drawn as an open outline ("Santa should go to the boat", "they sail to the first house", "now he rides on a reindeer"). All of it happened, in both. The call came 2 to 6 seconds after the words.
