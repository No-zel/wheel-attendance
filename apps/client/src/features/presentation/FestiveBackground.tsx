import { useEffect, useRef } from 'react';
import { createFestiveScene } from './effects';
import { FestiveOrnaments } from './FestiveOrnaments';
import { useReducedMotion } from './useScreenSettings';
import './festive-background.css';

export function FestiveBackground({ classic }: { classic: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    reduced = useReducedMotion();
  useEffect(() => {
    if (!canvas.current) return;
    const scene = createFestiveScene(canvas.current, true, reduced);
    return () => scene.dispose();
  }, [reduced]);
  return (
    <div className="public-background" aria-hidden="true">
      <FestiveOrnaments classic={classic} />
      <canvas className="public-background-particles" ref={canvas} />
    </div>
  );
}
