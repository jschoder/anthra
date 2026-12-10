// The test-only AI Worker entry: the shipped one with the fixture AI Players.
import { hostAiPlayer } from '../../src/browser/aiHost';
import { fixtureAiPlayers } from './aiPlayers';

hostAiPlayer(fixtureAiPlayers);
