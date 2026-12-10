// The test-only sim Worker entry: the shipped one with the fixture UnitTypes. Browser Match tests start it.
import { hostSim } from '../../src/browser/simHost';
import { fixtureRegistry } from './registry';

hostSim(fixtureRegistry);
