# 17 — Flags & Recruitment

**What to build:** A Player places, replaces and removes Flags (Attack, Guard, Persuade, Explore). Each Flag recruits nearest-unassigned units first through `considerFlag`, at most one per Tick, up to its Quota. Serving units head for the anchor and roam within `FLAG_ROAM_RANGE`. A unit may leave its Flag or complete it. Only the owning faction ever sees its Flags.

**Blocked by:** 15, 16

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Factions, Neutral, Tech state, Doctrine, Flags, § Behaviour interface and views, § Further Notes. Map decisions 22, 23, 37, 44; ADR 0010.

- [ ] Flag inputs: Cell anchors on a known cell only; Guard alone may anchor to an own unit; one Flag per anchor per faction (placing another replaces it with a fresh `FlagId`); Neutral can't place Flags
- [ ] `FlagId` monotonic and global; FactionIds and FlagIds never reused
- [ ] Recruitment phase with a Quota contract (from volume and army size, provisional formula marked as such until Map ticket 54)
- [ ] `leaveFlag` and Flag completion applied at commit; a Flag dying clears all its assignees; a to-Neutral Conversion kills Flags anchored to the unit
- [ ] Faction view shows own Flags with kind, volume and live assigned count; the Observer view shows all Flags
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.3, T22.4, T23.2, T23.3, T23.6, T37.1, T37.3, T37.5, T44.1–T44.4
