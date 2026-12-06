# "Make way" behaviour

Type: grilling
Status: resolved

## Question

Should a stationary unit step aside for others (a path through it, a blocked Morph, a Spawn), and if so, how, without the engine writing its intent? Today stationary units simply block ([34](34-pathfinding.md)), and a Morph blocked by idle units waits forever ([35](35-morph-runtime-spawn.md)).

## Points to settle

- Whether it is needed at all, or the limitation is accepted.
- **Signal:** how a blocker learns it is in the way, using only its view: e.g. own units' `path` and `moveIntent` are already visible to own-faction Behaviours ([22](22-behavior-interface.md)). Is that enough, with no new field?
- **Scope:** own faction only, or also other factions and Neutral.
- Interaction with Flags: a unit roaming near its Flag ([44](44-flag-look-prototype.md)) stepping aside.
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [19](19-movement-model.md): only a Behaviour writes `moveIntent`.
- [34](34-pathfinding.md): a stuck re-path treats stationary visible units as blocking.
- [35](35-morph-runtime-spawn.md): rejected as special cases: a yield signal field, and the engine writing a yield intent.

## Out of Scope

- Pushing or physical separation ([10](10-collision-resolution-policy.md): moves are rejected, never resolved by push-apart).

## Answer

Resolved 2026-12-06 (grilling with the user).

- **A Behaviour pattern, with no engine change.** Own-faction Behaviours already see every field of their own units ([22](22-behavior-interface.md)): `path`, `moveIntent`, `moveOutcome` and `UnitState`. A blocker can notice an own unit's path running through it and move off. A unit waiting to morph or spawn can announce that in its own `UnitState`, and neighbours read it. 0 special cases. [35](35-morph-runtime-spawn.md)'s rejections stand (no engine yield intent, no engine signal field).
- **Own faction only, in practice.** Other factions and Neutral can't see paths or state (they aren't Observable fields), and nobody expects to yield to an enemy. Stuck movers still re-path around stationary units ([34](34-pathfinding.md)).
- **Optional per UnitType**, not a contract for every Behaviour. A heavy guard or a unit that never moves may refuse on purpose. A type that implements it tests it in its own tests. Doctrine may later expose it as a setting ([54](54-doctrine-params-flag-volumes-quota.md)).
- No ADR, no new CONTEXT terms.

## Testing Decisions

None at engine level, so there are no `T50.*` entries in [33](33-testing-strategy-scope.md#catalogue). Types that implement make-way test it themselves.
