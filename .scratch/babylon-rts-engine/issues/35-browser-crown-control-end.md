# 35 — Browser: play a faction, steer its Crown, see the end

**What to build:** the browser's first human input, from Map decision 59:
- bind a faction to the human;
- select its crown with a left-click, and send it to a Cell with a right-click;
- show Victory, Defeat or Draw when the Match ends, or Defeat when the human's crown falls.

**Blocked by:** [32](32-crown-simcore.md), [34](34-renderer-crown-float.md)

**Status:** ready-for-agent

Reference:
- Map decision [59](../../babylon-rts-spec/issues/59-crown-prototype.md), its second Answer.
- The prototype is [crown.html](../../babylon-rts-spec/prototypes/crown.html), control scheme 1 (`:select`).
- CONTEXT: **Selection**, **Player input**, **Match**.

- [ ] **`?play=<factionId>`** in the page URL:
  - It binds that faction to the human, so its AI isn't started, and makes it the viewer.
  - Without it, the browser spectates as today.
  - `levels/demo.match.json` stays AI against AI, for `run`.
- [ ] **Selection**, UI only:
  - A left-click on the human's crown selects it. A ground ring in its Faction colour, 1.3 × its collision radius, shows under it.
  - A left-click anywhere else clears the selection.
  - The selection clears when the crown dies.
- [ ] **Right-click**, only with the crown selected:
  - It sends `{ type: 'inputs', factionId, inputs: [{ kind: 'moveCrown', target }] }`, where `target` is the Cell under the cursor (pick the terrain).
  - A short marker shows at that Cell, as in the prototype.
  - With nothing selected, a right-click does nothing.
  - The canvas never shows the context menu.
- [ ] **End:**
  - The sim Worker stops at the `outcome` and posts its record, as it does at `maxTicks`.
  - The main thread shows Victory, Defeat or Draw from the view's `outcome`. Spectating, it names the winner by Faction colour.
  - A human whose crown has died while the Match goes on sees Defeat at once, and posts nothing more.
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): **T59.12, T59.13**, and still T30.4 and every T15 and T16 entry.

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **`?play=<factionId>`** rather than a second Match config: the demo config stays shared with `run`, which rejects a `'human'` Player (T31.9).
  2. **A click marker**, as in the prototype: a small rotated square that fades over 700 ms, in the Faction colour, or red for a Cell that can't be a target. The marker is UI only; the sim still decides validity, and drops invalid inputs (T30.4).
- **No other human input exists yet.** Flags, Doctrine and Tech have no UI. Keep the input code small, with no input framework.
- **No conflicts:** the camera uses WASD, the arrow keys, the screen edge, the wheel and Q/E, so no mouse buttons. Panning stays as it is.
- **Picking the crown:**
  - The prototype projects the crown's drawn middle to the screen and accepts clicks within 1.3 × its radius plus 4 px.
  - Picking the thin-instanced mesh is an alternative.
  - Either way, the crown floats, so pick what is drawn, not its Position.
- **The Cell under the cursor:** cast the ray against the terrain's top faces. A Blocking cell's top counts as that Cell, and the sim rejects it if it can't be a target.
