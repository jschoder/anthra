import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { gameRegistries } from '../../src/game/registries';
import { ASCENSION_TICK } from '../../src/game/skirmish';
import { UnitTypeId } from '../../src/game/unitTypeId';
import { loadMatchConfig } from '../../src/harness/config';
import { runMatch } from '../../src/harness/run';
import { NEUTRAL } from '../../src/sim/config';
import { FlagKind, FlagVolume } from '../../src/sim/flags';
import type { ObserverView } from '../../src/sim/match';

const CONFIG_PATH = resolve(import.meta.dirname, '../../levels/demo.match.json');
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
/** The demo map is 96×80 with two AIs: a run of a thousand Ticks takes seconds, more under the full suite's load. */
const LONG = 60_000;

/** The demo Match, played in-process with seed 1 for `maxTicks` Ticks, watching every Tick's Observer view. The shipped bin's run of it is a Harness test. */
async function playDemo(maxTicks: number, watch: (view: ObserverView) => void = () => {}) {
  const config = loadMatchConfig(readJson(CONFIG_PATH), { seed: 1, maxTicks });
  const level = readJson(resolve(dirname(CONFIG_PATH), config.level));
  const replay = await runMatch(gameRegistries, {
    config,
    level,
    buildId: 'test-build',
    endPredicate: (view) => {
      watch(view);
      return false;
    },
  });
  return { config, replay };
}

describe('the demo Match', () => {
  test('binds two AI factions with colours and places Neutral units, all of the game roster', async () => {
    const { config, replay } = await playDemo(0);
    expect(config.factions.map((f) => [f.id, typeof f.colour])).toEqual([[1, 'string'], [2, 'string']]);
    const units = (replay.level as { units: { typeId: string; factionId: number }[] }).units;
    expect(new Set(units.map((u) => u.factionId))).toEqual(new Set([NEUTRAL, 1, 2]));
    for (const u of units) expect(Object.values(UnitTypeId)).toContain(u.typeId);
  });

  test('T58.7 nobody stands for long: every Neutral unit and every Pyramid alive at Tick 300 has moved by then', async () => {
    let last: ObserverView | undefined;
    const { replay } = await playDemo(300, (view) => (last = view));
    // Level unit k is UnitId k + 1.
    const starts = (replay.level as { units: { position: { x: number; z: number } }[] }).units.map((u) => u.position);
    const idle = last!.units.filter((u) => u.factionId === NEUTRAL || u.typeId === UnitTypeId.Pyramid);
    expect(idle.length).toBeGreaterThan(0);
    for (const u of idle) {
      expect(u.id, `unit ${u.id} is from the Level`).toBeLessThanOrEqual(starts.length);
      expect(u.position, `unit ${u.id}`).not.toEqual(starts[u.id - 1]);
    }
  }, LONG);

  test('Skirmish guards its crown with a Low Guard Flag, never sends a moveCrown, and the crown stays where it starts', async () => {
    let last: ObserverView | undefined;
    const { replay } = await playDemo(300, (view) => (last = view));
    const placed = (replay.level as { units: { typeId: string; factionId: number; position: { x: number; z: number } }[] }).units;
    // Level unit k is UnitId k + 1.
    const crowns = placed.flatMap((u, k) => (u.typeId === UnitTypeId.Crown ? [{ ...u, id: k + 1 }] : []));
    expect(crowns.map((c) => c.factionId)).toEqual([1, 2]);
    for (const { id, factionId, position } of crowns) {
      const guard = { kind: 'placeFlag', flagKind: FlagKind.Guard, volume: FlagVolume.Low, anchor: id };
      expect(replay.inputs.filter((i) => i.factionId === factionId).map((i) => i.input)).toContainEqual(guard);
      expect(last!.units.find((u) => u.id === id)?.position).toEqual(position);
    }
    expect(replay.inputs.filter((i) => i.input.kind === 'moveCrown')).toEqual([]);
  }, LONG);

  test('is watchable: both AIs place Flags, units die, Pyramids spawn, and ascension morphs Cubes into D20s', async () => {
    const flagsBy = new Set<number>();
    let deaths = 0;
    let first: ObserverView | undefined;
    let last: ObserverView | undefined;
    // Every unit ever seen as a Cube, spawned ones included: the starting ones may all die before ascension.
    const cubes = new Set<number>();
    await playDemo(ASCENSION_TICK + 300, (view) => {
      first ??= view;
      last = view;
      for (const flag of view.flags) flagsBy.add(flag.factionId);
      for (const u of view.units) if (u.typeId === UnitTypeId.Cube) cubes.add(u.id);
      deaths += view.deaths.length;
    });
    expect([...flagsBy].sort()).toEqual([1, 2]);
    expect(deaths).toBeGreaterThan(0);
    const lastId = Math.max(...last!.units.map((u) => u.id));
    expect(lastId, 'a spawned unit').toBeGreaterThan(first!.units.length);
    const morphed = last!.units.filter((u) => u.typeId === UnitTypeId.D20 && cubes.has(u.id));
    expect(morphed.length, 'a Cube that is now a D20').toBeGreaterThan(0);
  }, LONG);
});
