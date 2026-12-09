import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState, CornerAnchor, MiniPlacement, ViewMode } from '../../shared/types';
import { getFocusedApi } from '../bridge/focusedApi';

const DEFAULT_COMPACT_HEIGHT_PX = 56;
const COLLAPSE_ANIMATION_MS = 275;
const EXPAND_ANIMATION_MS = 280;
const SHRINK_RESIZE_FALLBACK_MS = 90;
const EXPAND_RESIZE_FALLBACK_MS = 55;

export interface MorphState {
  direction: 'to-compact' | 'to-full';
  stage: 'start' | 'animating';
  corner: CornerAnchor;
  fullW: number;
  fullH: number;
  compactH: number;
}

interface UseWindowMorphOptions {
  miniPlacement: MiniPlacement;
  onBeforeCollapse: () => void;
  onStateUpdated: (next: AppState) => void;
}

export function useWindowMorph({
  miniPlacement,
  onBeforeCollapse,
  onStateUpdated,
}: UseWindowMorphOptions) {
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
    async (mode: ViewMode, compactStartH = DEFAULT_COMPACT_HEIGHT_PX) => {
      if (morphTimerRef.current) {
        window.clearTimeout(morphTimerRef.current);
        morphTimerRef.current = null;
      }

      // Shrinking to compact ALWAYS anchors top-left so Windows DWM stays pixel-locked (SWP_NOMOVE).
      // Expanding from a bottom-parked pill anchors bottom-left so the HUD rises from the pill.
      const corner: CornerAnchor =
        mode === 'full' && miniPlacement === 'up' ? 'bottom-left' : 'top-left';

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
          compactH: DEFAULT_COMPACT_HEIGHT_PX,
        });

        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            setMorph(prev => (prev ? { ...prev, stage: 'animating' } : null));

            morphTimerRef.current = window.setTimeout(() => {
              morphTimerRef.current = null;

              const completeCollapse = async () => {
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

                morphTimerRef.current = window.setTimeout(
                  finishCollapse,
                  SHRINK_RESIZE_FALLBACK_MS,
                );

                const next = await getFocusedApi().setViewMode(mode);
                onStateUpdated(next);

                if (window.innerHeight <= 110) {
                  finishCollapse();
                }
              };

              completeCollapse().catch(console.error);
            }, COLLAPSE_ANIMATION_MS);
          });
        });
      } else {
        const startH = Math.max(DEFAULT_COMPACT_HEIGHT_PX, compactStartH);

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
              }, EXPAND_ANIMATION_MS);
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
          morphTimerRef.current = window.setTimeout(beginExpand, EXPAND_RESIZE_FALLBACK_MS);
        }
      }
    },
    [miniPlacement, onBeforeCollapse, onStateUpdated],
  );

  return { morph, handleSetViewMode };
}
