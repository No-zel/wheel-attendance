import { Gift, Sparkles, UsersRound } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { RaffleDraw, RaffleState } from '@wheel/shared';
import { WheelCanvas } from '../raffle/WheelCanvas';
import type { PresentationPhase } from './model';
export function RaffleStage({
  draw,
  waiting,
  phase,
  serverOffset,
  reducedMotion,
  namePicker = false,
  onSettled,
  onTick,
}: {
  draw: RaffleDraw | null;
  waiting: RaffleState['waiting'];
  phase: PresentationPhase;
  serverOffset: number;
  reducedMotion: boolean;
  namePicker?: boolean;
  onSettled: (drawId: string) => void;
  onTick?: (speed: number) => void;
}) {
  const stage = useRef<HTMLElement>(null),
    camera = useRef<HTMLDivElement>(null),
    spinning = phase === 'spinning';
  useLayoutEffect(() => {
    const viewport = stage.current,
      wheel = camera.current;
    if (!viewport || !wheel) return;
    const measure = () => {
      const width = wheel.offsetWidth;
      if (!width) return;
      // Frame only the upper arc and pointer, independently of the anonymous target.
      const diameter = Math.max(viewport.clientWidth * 1.12, viewport.clientHeight * 3.4);
      wheel.style.setProperty('--wheel-focus-scale', String(diameter / width));
      wheel.style.setProperty(
        '--wheel-focus-x',
        `${viewport.clientWidth / 2 - wheel.offsetLeft - width / 2}px`,
      );
      wheel.style.setProperty(
        '--wheel-focus-y',
        `${viewport.clientHeight * 0.025 - wheel.offsetTop}px`,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(wheel);
    measure();
    return () => observer.disconnect();
  }, []);
  const prize = phase === 'waiting' ? waiting?.prize : draw?.prize,
    image = phase === 'waiting' ? waiting?.prize?.imageUrl : draw?.imageUrl,
    count = phase === 'waiting' ? waiting?.eligibleCount : draw?.poolSize;
  return (
    <section
      ref={stage}
      className="projector-stage"
      data-phase={phase}
      aria-label="Live raffle presentation"
    >
      <div className="projector-wheel">
        <div ref={camera} className="projector-wheel-camera">
          <WheelCanvas
            namePicker={namePicker}
            draw={phase === 'waiting' ? null : draw}
            onSettled={onSettled}
            onTick={onTick}
            serverOffset={serverOffset}
            poolSize={count ?? 0}
            names={waiting?.wheelNames}
            reducedMotion={reducedMotion}
          />
        </div>
        <p className="projector-pool-count" aria-hidden={spinning}>
          <strong>{count?.toLocaleString() ?? '—'}</strong>{' '}
          {namePicker
            ? 'Total Entries'
            : phase === 'waiting'
              ? 'eligible participants'
              : 'guests in this draw'}
        </p>
      </div>
      <div className="projector-story" aria-hidden={spinning} inert={spinning}>
        <div className="projector-prize">
          {image ? (
            <img src={image} alt="Current prize" />
          ) : (
            <span className="projector-prize-icon">
              {namePicker ? (
                <UsersRound size={30} strokeWidth={1.1} />
              ) : (
                <Gift size={30} strokeWidth={1.1} />
              )}
            </span>
          )}
          <div>
            <p>
              {phase === 'waiting' ? 'UP NEXT' : (prize?.category ?? 'A LITTLE CHRISTMAS LUCK')}
            </p>
            <h2>{prize?.name ?? 'A wonderful surprise awaits'}</h2>
          </div>
        </div>
        <div className="projector-rule" aria-hidden="true">
          <span />
          <Sparkles size={15} />
          <span />
        </div>
        {phase === 'waiting' ? (
          <div className="projector-waiting">
            <span className="projector-kicker">GOOD COMPANY. GREAT MEMORIES.</span>
            <h3>Wonderful moments are on their way.</h3>
            <p>
              Settle in, enjoy the evening.
              <br />
              Your next lucky moment could be just a spin away.
            </p>
          </div>
        ) : phase === 'spinning' ? (
          <div className="projector-anticipation" role="status">
            <span className="projector-kicker">A LITTLE ANTICIPATION. A LITTLE MAGIC.</span>
            <h3>
              Someone’s evening
              <br />
              is about to sparkle.
            </h3>
            <div className="anticipation-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <p>
              The next winner will appear here.
              <br />
              Waiting for the event server’s reveal.
            </p>
          </div>
        ) : (
          draw?.winner && (
            <div
              className="projector-winner"
              key={`winner-${draw.id}`}
              data-name-size={
                draw.winner.name.length > 140
                  ? 'extended'
                  : draw.winner.name.length > 70
                    ? 'long'
                    : 'normal'
              }
              role="status"
              aria-live="polite"
            >
              <span className="projector-kicker">
                {phase === 'claimed' ? 'A GIFT. A SMILE. A MEMORY.' : 'CONGRATULATIONS'}
              </span>
              <h3>{draw.winner.name}</h3>
              {!namePicker && (
                <p className="projector-department">{draw.winner.department ?? 'Our guest'}</p>
              )}
            </div>
          )
        )}
      </div>
    </section>
  );
}
