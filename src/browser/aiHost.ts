// An AI Player's Worker ([30], ADR 0012): it sees only its faction's views and speaks the human client's protocol.
import type { AiPlayerRegistry } from '../ai/player';
import type { FactionView } from '../sim/view';
import type { FromAiWorker, ToAiWorker, ToSimWorker, ViewMessage } from './protocol';

/**
 * Runs one AI Player from `aiPlayers` (the game's, or a test entry's fixtures) once the main thread says which. It
 * answers every view on its port: the browser ignores `decisionInterval`, so an AI throttles itself ([31]). A throw,
 * a rejection or an answer that isn't an array is reported as this Worker's error; the Match goes on.
 */
export function hostAiPlayer(aiPlayers: AiPlayerRegistry): void {
  addEventListener(
    'message',
    ({ data: { factionId, ai, params, aiSeed, port } }: MessageEvent<ToAiWorker>) => {
      const factory = aiPlayers[ai];
      if (!factory) throw new Error(`AI Worker: unknown AiPlayerId ${JSON.stringify(ai)}`);
      const player = factory(aiSeed, params);
      port.onmessage = ({ data }: MessageEvent<ViewMessage<FactionView>>) =>
        Promise.resolve()
          .then(() => player.act(data.view))
          .then((inputs) => {
            if (!Array.isArray(inputs)) throw new Error(`act must return an array of Player inputs, got ${String(inputs)}`);
            port.postMessage({ type: 'inputs', factionId, inputs } satisfies ToSimWorker);
          })
          .catch(reportError);
      postMessage({ type: 'ready' } satisfies FromAiWorker);
    },
    { once: true },
  );
}
