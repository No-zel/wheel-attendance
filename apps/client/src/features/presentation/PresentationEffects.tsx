import { useEffect, useRef } from 'react';
import type { RaffleDraw } from '@wheel/shared';
import { createFestiveScene } from './effects';
import { presentationPhase, rememberReveal } from './model';
export function PresentationEffects({
  code,
  draw,
  serverOffset,
  particles,
  confetti,
  reducedMotion,
  fresh,
  soundReady,
  onChime,
}: {
  code: string;
  draw: RaffleDraw | null;
  serverOffset: number;
  particles: boolean;
  confetti: boolean;
  reducedMotion: boolean;
  fresh: boolean;
  soundReady: boolean;
  onChime: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    scene = useRef<ReturnType<typeof createFestiveScene> | null>(null),
    seen = useRef(new Set<string>());
  useEffect(() => {
    if (!canvas.current) return;
    const effects = createFestiveScene(canvas.current, particles, reducedMotion);
    scene.current = effects;
    return () => {
      scene.current = null;
      effects.dispose();
    };
  }, [particles, reducedMotion]);
  useEffect(() => {
    if (!draw?.winner || draw.status === 'spinning' || !fresh) return;
    const first = rememberReveal(code, draw.id, seen.current);
    if (!first) return;
    const age = Date.now() + serverOffset - Date.parse(draw.revealAt),
      phase = presentationPhase(draw);
    if (document.hidden || age < 0 || age > 8000 || !['revealed', 'confirmed'].includes(phase))
      return;
    if (confetti && !reducedMotion) scene.current?.celebrate();
    if (soundReady) onChime();
  }, [code, draw, serverOffset, confetti, reducedMotion, fresh, soundReady, onChime]);
  return <canvas className="presentation-effects" ref={canvas} aria-hidden="true" />;
}
