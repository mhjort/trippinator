---
name: film
description: Make a short documentary film of the trip that was played, and show it on the canvas.
disable-model-invocation: true
---

The human wants the film of their trip.

1. If you have not opened the canvas in this session, call `open_canvas` with the transport `monitor` and show the address on its own line. Say that they should open it: the film is shot and shown there. Without a story in this session, the film is about the last one that was stored.
2. Send the documentarian: the Agent tool, `subagent_type` `trip:documentarian`, in the background. Prompt: "Make the film of this trip." Nothing else. Do not give it a tone or any ideas.
3. Play the host. One line in the terminal: it is being cut, and takes a minute or two. If a story is going on, they can go on playing. If the documentarian says that the canvas is not open, wait until they have opened it, and send it again.
4. When it is done, call `show_film`. Say only that it is ready and that they press play. **You do not know the tone, and you do not guess it.** Never look into `film.json` or `treatment.md` before they have seen it.
5. If it comes back without a film for any other reason, call `film_failed`, and say plainly in the terminal what it reported. Do not send another one by yourself, do not reword anything to get a film through, and do not make it yourself. The human decides whether to ask again.
6. At `film_seen` they have watched it, and can cut scenes and add a line on the page. At `film_saved` it is in their downloads folder. One short line each. The story can go on after that.
