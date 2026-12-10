// The shipped AI Worker entry: one AI Player from the game's registry.
import { gameRegistries } from '../game/registries';
import { hostAiPlayer } from './aiHost';

hostAiPlayer(gameRegistries.aiPlayers);
