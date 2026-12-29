// Presentation only. The server result and interaction lock take effect immediately.
import { useEffect, useState } from 'react';

export const FINAL_FLIP_MS = 600;
export const FINAL_INSPECTION_MS = 500;

/** Start together with decoded faces or their text fallbacks. Retrying never replays a result.
 * @param {import('../game/gameClientState.js').GameClientState['completedResult']} result
 * @param {boolean} artworkReady
 * @returns {'flipping' | 'inspecting' | 'complete' | null}
 */
export function useFinalReveal(result, artworkReady) {
  const [phase, setPhase] = useState(/** @type {'flipping' | 'inspecting' | 'complete'} */ ('flipping'));
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const complete = phase === 'complete';
  useEffect(() => {
    if (!result) {
      setPhase('flipping');
      return;
    }
    if (complete || !artworkReady) return;
    if (reduced) {
      setPhase('complete');
      return;
    }
    const inspect = setTimeout(() => setPhase('inspecting'), FINAL_FLIP_MS);
    const finish = setTimeout(() => setPhase('complete'), FINAL_FLIP_MS + FINAL_INSPECTION_MS);
    return () => {
      clearTimeout(inspect);
      clearTimeout(finish);
    };
  }, [result, artworkReady, reduced, complete]);

  if (!result || (!artworkReady && !complete)) return null;
  return reduced ? 'complete' : phase;
}
