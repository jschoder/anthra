# 25 — Browser AI Workers & cross-environment determinism

**What to build:** In the browser, each AI Player runs in its own Worker and speaks the same protocol as the human client, receiving exactly the Faction view the Renderer would get. A fixed Match config and seed give the same checkpoint hashes in a Chromium Worker as in Node. Game speed and pause never reach the sim.

**Blocked by:** 03, 08, 16

**Status:** done

Reference: [spec](../spec.md) § Architecture and boundaries, § Match API, § Testing Decisions (cross-environment). Map decisions 30, 31, 37, 45; ADR 0011, 0012.

- [x] AI Player Worker protocol: receives the Faction view each Tick, posts Player inputs back
- [x] Browser Match runs AI-vs-AI from a Match config using the AI registry from 02
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T33.1, T45.1, T37.4

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **`step`'s `onInvalid` is `'throw'` or a callback** `(factionId, index)` (user decision). The callback replaces `'drop'`. An invalid input is dropped, changes nothing, and is reported. The sim Worker stamps only the inputs it applied, so a browser record replays strictly. This closes 16's "the browser stamps nothing".
  2. **The browser Match records like `runMatch`.**
     - It stamps the applied inputs with their Tick, in (tick, factionId, index) order.
     - It hashes a checkpoint at Tick 0, every `HASH_INTERVAL` and the final Tick.
     - With `maxTicks` (a new optional `start` field), it stops after that Tick and posts `{ type: 'end', record }`, where `record` is a `MatchRecord`, `Pick<Replay, 'finalTick' | 'inputs' | 'checkpoints'>`. `maxTicks` 0 ends at once.
     - Without `maxTicks` it runs on, still recording.
  3. **Messages from the sim Worker are now tagged:** `{ type: 'view', view } | { type: 'end', record }`. `main.ts` and the sim-Worker tests changed with it.
  4. **AI Workers talk to the sim directly**, over a `MessageChannel` the main thread makes per AI-bound faction. The sim posts each port its faction's view every Tick. That is the same `match.factionView(f)` the viewer gets.
     - The AI posts the human client's `{ type: 'inputs', factionId, inputs }` message on its port.
     - The sim queues it for **the port's faction, whatever it names** ([23]: a Player drives exactly one faction).
     - An AI port can't send `speed`, `pause` or `start`. This changed after the spec review; the plan had the main thread's handler on the port.
  5. **The Tick clock starts once every AI Worker has posted `ready`.** `startBrowserMatch` awaits them before posting `start`. Otherwise AIs miss their first views while their modules load, and their stamps vary from run to run.
  6. **AI errors in the browser:**
     - a throw, a rejection, or an answer that isn't an array (`runMatch`'s check) goes to `reportError`. It is an `error` event on that AI's Worker object, and the Match goes on;
     - an unknown `AiPlayerId` throws in the AI Worker, so `startBrowserMatch` rejects.
     - The spec says nothing about browser AI errors.
  7. **`decisionInterval` is ignored in the browser** ([31]). The AI Worker calls `act` on every view and posts each answer as it settles.
  8. **T33.1's Node side replays the browser's stamped inputs** (user decision). Browser inputs land when they arrive, so the Node run is `replayMatch` over a Replay built from the browser record, config and level. A new Vitest browser command, `replayInNode`, runs it in Node.
  9. **T45.1 accepts a timing risk** (user decision): equal stamps need each AI's answer to arrive within one Tick (50 ms at 2×). No retry.
- **Structure** (`src/browser/`):
  - `simHost.ts` (`hostSim(unitTypes)`) is the old `simWorker.ts` body. `simWorker.ts` is now the 2-line shipped entry.
  - `aiHost.ts` (`hostAiPlayer(aiPlayers)`) and its entry `aiWorker.ts`: on `start` it makes the AI with `aiSeed(seed, factionId)` and the binding's `params`, wires the port and posts `ready`.
  - `browserMatch.ts`, `startBrowserMatch(options)` → `{ sim, ais }`: it takes Worker factories, because Vite bundles only a literal `new Worker(new URL(…))`. `main.ts` uses it.
  - Protocol types (`protocol.ts`): `StartMessage`, `AiPort`, `ViewMessage<View>`, `MatchRecord`, `ToAiWorker` (extends `Pick<AiBinding, 'ai' | 'params'>`) and `FromAiWorker`.
  - The demo config stays `{ factions: [] }`, so the shipped app starts no AI Worker until 26's demo config.
- **Test tooling:**
  - `test/fixtures/simWorker.ts` and `aiWorker.ts` are test entries over the fixture registries, as `test/fixtures/cli.ts` is.
  - `test/fixtures/browserCommands.ts` holds `replayInNode`, registered in `vitest.config.ts`'s renderer-browser project.
- **Tests:**
  - Scenario, `inputs.test.ts`: **T30.4** also asserts that the callback gets exactly the invalid input's (factionId, index). `flags.test.ts` passes `() => {}`.
  - Chromium, `browser-match.test.ts`. The fixture level (8×8) has both factions' Movers heading for Cell (0, 0) past blocks and a Neutral Blocker, plus Rollers and Counters. Two `Slow` AIs answer chosen views:
    - **AI-vs-AI:**
      - the exact stamps (view Tick + 1, (factionId, index) order);
      - the invalid `tech: 0.5` is left out;
      - both factions' Flags show in the Observer view.
    - **aiSeed:** two `Throw` AIs fail only when their seed is `aiSeed(SEED, 2)`, and exactly faction 2's error event arrives.
    - **`maxTicks` 0** ends at once with the Tick-0 record.
    - **T37.4:** the test owns faction 1's AI port, with viewer 1. The port's views deep-equal the main thread's, Tick by Tick.
    - **T45.1:** 20 Ticks at 1×, at 2×, and at 1× paused for 3 Ticks after view 7 (an answered view), run concurrently. The records are equal, and the stamps come from both factions.
    - **T33.1:** 1000 Ticks at 50×. The test checks every checkpoint Tick and that an input was stamped after Tick 500, then `replayInNode` must meet every checkpoint.
  - `sim-worker.test.ts`: unwraps `view` messages, `ais: []`.
  - Stability: the file was run about 10 times and the whole Chromium project 3 times, with no flake.
  - Mutation checks, run by hand; each caught as listed:
    - the AI gets another faction's view: T37.4;
    - dropped inputs stamped: AI-vs-AI and T33.1;
    - pause empties the queue: T45.1;
    - stamp Tick − 1: AI-vs-AI;
    - raw match seed for the AI: aiSeed;
    - AI errors swallowed: aiSeed;
    - `maxTicks` 0 scheduled: the `maxTicks` 0 test (a timeout).
  - The full suite passes, and both builds bundle (`aiWorker` and `simWorker` chunks).
- **Limitations and follow-ups:**
  - **Timing:** T45.1 and the AI-vs-AI test assume an AI answers within one Tick. On a loaded machine they could flake. Late timers still step every due Tick in one burst (03), so answers then land at N+k.
  - **One mutation was equivalent:** an extra `step` on a `speed` message. The 2× run sets its speed before Tick 1, when nothing is queued.
  - **T33.1 doesn't see a one-Tick stamp shift:** its inputs (Tech, Guard Flags that fixture units decline) set state that doesn't evolve. The AI-vs-AI test pins exact stamps.
  - **T33.1 runs on the fixture registry.** 26 could add a run on the game roster.
  - **A live match keeps its record forever:** a full-state hash every `HASH_INTERVAL` Ticks (noticeable on 1024² maps), and every stamped input. Nothing reads it without `maxTicks`.
  - **Review leftovers:**
    - stamping keys dropped inputs as `` `${factionId}:${k}` `` strings and repeats `applyInputs`' ascending-faction order;
    - the final-checkpoint rule is written differently from `runMatch`'s;
    - `ended()` is checked in 4 places;
    - `main.ts` reads only `ViewMessage`, which relies on it never setting `maxTicks`.
