import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState, CornerAnchor, ViewMode } from '../../shared/types';
import { getFocusedApi } from '../bridge/focusedApi';

export interface MorphState {
  direction: 'to-compact' | 'to-full';
  stage: 'start' | 'animating';
  corner: CornerAnchor;
  fullW: number;
  fullH: number;
  compactH: number;
}

interface UseWindowMorphOptions {
  onBeforeCollapse: () => void;
  onStateUpdated: (next: AppState) => void;
}

export function useWindowMorph({ onBeforeCollapse, onStateUpdated }: UseWindowMorphOptions) {
  const [morph, setMorph] = useState<MorphState | null>(null);
  const morphTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (morphTimerRef.current) {
        window.clearTimeout(morphTimerRef.current);
      }
    };
  }, []);

  const handleSetViewMode = useCallback(
    async (mode: ViewMode, compactStartH = 56) => {
      if (morphTimerRef.current) {
        window.clearTimeout(morphTimerRef.current);
        morphTimerRef.current = null;
      }

      // Always anchor morph to top-left so Windows DWM DirectComposition swapchain origin
      // stays pixel-locked (SWP_NOMOVE) with zero 1-frame crop/jump glitch on resize.
      const corner: CornerAnchor = 'top-left';

      if (mode !== 'full') {
        const fullW = Math.max(360, window.innerWidth || 420);
        const fullH = Math.max(460, window.innerHeight || 680);
        onBeforeCollapse();
        setMorph({
          direction: 'to-compact',
          stage: 'start',
          corner,
          fullW,
          fullH,
          compactH: 56,
        });

        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            setMorph(prev => (prev ? { ...prev, stage: 'animating' } : null));

            morphTimerRef.current = window.setTimeout(() => {
              morphTimerRef.current = null;
              void (async () => {
                let finished = false;
                const finishCollapse = () => {
                  if (finished) return;
                  finished = true;
                  window.removeEventListener('resize', onShrinkResize);
                  if (morphTimerRef.current) {
                    window.clearTimeout(morphTimerRef.current);
                    morphTimerRef.current = null;
                  }
                  setMorph(null);
                };
                const onShrinkResize = () => {
                  if (window.innerHeight <= 110) {
                    finishCollapse();
                  }
                };
                window.addEventListener('resize', onShrinkResize);
                morphTimerRef.current = window.setTimeout(finishCollapse, 90);

                const next = await getFocusedApi().setViewMode(mode);
                onStateUpdated(next);
                if (window.innerHeight <= 110) {
                  finishCollapse();
                }
              })();
            }, 275);
          });
        });
      } else {
        const startH = Math.max(56, compactStartH);
        setMorph({
          direction: 'to-full',
          stage: 'start',
          corner,
          fullW: 420,
          fullH: 680,
          compactH: startH,
        });

        const next = await getFocusedApi().setViewMode('full');
        onStateUpdated(next);

        let started = false;
        const beginExpand = () => {
          if (started) return;
          started = true;
          window.removeEventListener('resize', onWinResize);
          const targetW = Math.max(360, window.innerWidth || 420);
          const targetH = Math.max(460, window.innerHeight || 680);
          setMorph(prev => (prev ? { ...prev, fullW: targetW, fullH: targetH } : null));
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
              setMorph(prev => (prev ? { ...prev, stage: 'animating' } : null));
              morphTimerRef.current = window.setTimeout(() => {
                morphTimerRef.current = null;
                setMorph(null);
              }, 280);
            });
          });
        };

        const onWinResize = () => {
          if (window.innerHeight >= 360) {
            beginExpand();
          }
        };

        if (window.innerHeight >= 360) {
          beginExpand();
        } else {
          window.addEventListener('resize', onWinResize);
          morphTimerRef.current = window.setTimeout(beginExpand, 55);
        }
      }
    },
    [onBeforeCollapse, onStateUpdated],
  );

  return { morph, handleSetViewMode };
}
