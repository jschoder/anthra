# 32 — The Crown in SimCore: one per player, moved by its Player, its fall ends the Match

**What to build:** Map decision 59 in SimCore and the headless run.
- A UnitType may be a crown.
- With crowns in play, every player faction has exactly one crown, and its Player moves it with a new input.
- Recruitment, Behaviours, Spawn, Morph and Conversion leave crowns alone.
- When a crown dies, its faction loses all control and its Flags.
- The Match ends when at most one faction still has a crown.

Registries with no crown type, such as the fixture registry, behave exactly as today.

**Blocked by:** —

**Status:** ready-for-agent

Reference:
- Map decision [59](../../babylon-rts-spec/issues/59-crown-prototype.md), its third Answer.
- [ADR 0010](../../babylon-rts-spec/docs/adr/0010-indirect-control-doctrine-flags.md), Amended by 59.
- CONTEXT: **Crown**, **Player**, **Player input**, **MoveIntent**, **Flag**, **Match**.

- [ ] **`UnitType.crown?: true`.** Absent means not a crown. `validateRegistry` accepts only `true` or absent. "Crowns in play" means the registry has at least one crown type.
- [ ] **Level load.** With crowns in play, every player faction places exactly one crown unit and Neutral places none. Anything else is a load error (T59.1).
- [ ] **`validateResult`.** These are malformed, and throw (T59.2):
  - a crown's result holding `moveIntent` (`null` included), `convertToNeutral` or `morph`;
  - a Spawn Effect of a crown type, from any unit.
- [ ] **The input `{ kind: 'moveCrown', target: Cell }`**, provisional like the other input formats:
  - `checkInput`: the faction has a living crown, and the target is an on-map Cell the faction has explored, the same rule as a Flag's Cell anchor (T59.3).
  - `applyInput`: sets the crown's `moveIntent` to `{ target, style: CROWN_PATH_STYLE }` at full speed, empties `moveOutcome`, and sets `repathPending` unless `sameRoute` (T59.4).
- [ ] **Fallen factions.** With crowns in play, every input of a faction with no living crown is invalid (T59.6).
- [ ] **`recruit` skips crowns.** It never calls their `considerFlag` (T59.5).
- [ ] **Deaths.** A dead crown kills every Flag of its faction in the same phase, releasing their units (T59.6).
- [ ] **`outcome`.** `Outcome = { readonly winner: FactionId | null }`, where `null` is a draw:
  - It is set at the end of Deaths, once crowns are in play and at most one faction has a living crown.
  - It lives in `SimState`, and goes into `stateHash`, `FactionView` and `ObserverView`.
  - Once it is set, `step` throws (T59.7).
- [ ] **`run`:**
  - It ends with the reason `outcome` and its winner (`EndReason`, with a Replay format bump if one is needed).
  - It stops calling a fallen faction's AI after its crown's death Tick.
  - Replays reproduce the run (T59.9).
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): **T59.1–T59.7, T59.9**, and still every T30, T31, T44 and T46 entry.

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **A per-type flag `crown?: true`**, not a registry-level id. A registry may hold several crown types, for example one look per faction. Each faction still has exactly one crown unit.
  2. **"Crowns in play" means the registry has a crown type.** Without one, nothing changes: no end, every input valid, no Level check. The fixture registry and its Levels need no crowns, and existing tests stay as they are.
  3. **`CROWN_PATH_STYLE = { fogCost: 1, dangerCost: 0, crowdCost: 0 }`**, a SimCore constant: the plain shortest path. The Player chose the Cell, so the crown goes the direct way. Doctrine has no say, since the crown's Behaviour sets no intent.
  4. **The target must be explored**, the same rule as a Flag's Cell anchor. A human can't click void, and the browser drops anything else (T30.4).
  5. **"Fallen" is derived** (no living crown). There is no new faction field.
  6. **`outcome` is public, in every Faction view.** Through fog a faction couldn't otherwise learn that a distant crown has died.
  7. **`step` throws after the end.** The Match has no Tick after its last one. `run` and the browser Worker (35) stop before calling it.
- **Order within a Tick:** a crown dies only in Deaths. Its faction's Flags die in the same phase, then `outcome` is decided, so that Tick's views already carry it. Inputs from the fallen faction fail from the next Tick.
- **Headless strictness ([31]):** an input from a fallen faction is invalid and aborts a run. That is why `run` stops asking the fallen faction's AI. Its last answer is from before the death Tick, so it was valid when applied.
- **Out of scope:** the Crown type, the demo Level and Skirmish (33), the look (34), the browser (35).
