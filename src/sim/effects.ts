import type { BehaviourResult } from './behaviour';
import { NEUTRAL } from './config';
import type { SimState } from './match';
import type { Unit } from './unit';
import type { UnitTypeRegistry } from './unitType';

/**
 * The Effects phase ([49]): every committed result's Effects, in (emitter UnitId, index) order. Damage floors health
 * at 0 and heal clamps it to the target's MaxHealth; a unit at 0 stays until Deaths, so a later heal can save it.
 * A target that no longer exists (it died in an earlier Tick) is dropped silently, and so is damage from an emitter
 * that is Neutral now, after commit, so one that converted this Tick too ([23]). Spawn and terrain: tickets 18, 19.
 */
export function resolveEffects(registry: UnitTypeRegistry, state: SimState, results: readonly (readonly [Unit, BehaviourResult])[]): void {
  for (const [emitter, result] of results) {
    for (const effect of result.effects ?? []) {
      if (effect.kind !== 'damage' && effect.kind !== 'heal') continue;
      const target = state.units.byId.get(effect.target);
      if (!target) continue;
      if (effect.kind === 'damage') {
        if (emitter.factionId !== NEUTRAL) target.health = Math.max(0, target.health - effect.amount);
      } else {
        const max = registry[target.typeId]!.maxHealth(state.factions[target.factionId]!);
        target.health = Math.min(max, target.health + effect.amount);
      }
    }
  }
}
