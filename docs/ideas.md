# Ideas

From playing with it. Not built yet, unless it says so.

## Better drawing tools

For people who can draw, without scaring those who cannot. The first screen stays as simple as now: draw, bring it to life.

- **Brush that feels like a brush**: line width follows pen pressure, or speed when there is no pen. The `perfect-freehand` library does this and is small.
- **Three or four widths**, more colours (the agent already has gold, green, brown, pink and black), and **fill**.
- **Eraser** for whole strokes, and **redo** next to undo.
- **Smoothing** that takes the tremble out without redrawing the line.
- **Mirror**, for faces and bodies.
- Perhaps later: move, scale and rotate a stroke; a layer behind the body; an onion of the original while changing a living character.

To keep in mind: a stroke needs a width per point (`Stroke` has only a colour and fill now), the rig must ignore filled areas when it looks for limbs, and the log and the replay must carry it all. Old logs must still play.

## Storybook: pages instead of a side-scroller

A second way to tell the story. Each page is a scene with its own place, light, objects and a line or two of text. When the story moves on, the page turns like in a book, and the character steps onto the next one.

- The agent turns the page when the story does: "Meanwhile, under the sea." The person can turn it too, and leaf back.
- A page is a composition, not a stretch of road: the character may stand, sit, be small in a corner, or be missing.
- Everything on a page keeps its life. Leafing back shows it moving, as it was left.
- The finished book is something to keep: a page per scene, to read, print or share. The film can use the page turns as cuts.

How it could work: the world gets a list of pages, each with its own place, objects and switched-on ideas. The character, the story and the running jokes are shared. A page turn is one more input in the log, so replays and the film get it for free. The turn itself is drawn from pictures of the two pages. The side-scroller becomes one kind of page.

Open questions: does the person choose book or road at the start, or does the agent mix them? Do proposals belong to a page or to the character?
