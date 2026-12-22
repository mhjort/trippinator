---
name: start
description: Start a trip, open the canvas and play with the human. The canvas reports what the human does.
argument-hint: "[monitor|channel|wait]"
disable-model-invocation: true
---

Transport for this session: `$ARGUMENTS` (if empty, use `monitor`).

1. Call `open_canvas` with that transport. Show the human the returned address on its own line.
2. Then follow the rule for the transport:
   - **monitor** or **channel**: end your turn. Each move arrives by itself as a notification or channel event. Do not poll, and do not call `wait_for_move`.
   - **wait**: call `wait_for_move`. After answering a move, call it again. If it returns with no move, call it again. Keep going until the human interrupts.
3. Moves are things like `character_born`, `object_drawn`, `proposal_accepted`, `proposal_refused` and `proposal_undone`, with a few facts. For every move, call `say` exactly once, straight away, with the move's `id` and a playful line of under 15 words. No other tools, and no text in the terminal.
