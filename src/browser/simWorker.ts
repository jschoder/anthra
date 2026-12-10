// The shipped sim Worker entry: SimCore over the game's UnitTypes.
import { gameRegistries } from '../game/registries';
import { hostSim } from './simHost';

hostSim(gameRegistries.unitTypes);
