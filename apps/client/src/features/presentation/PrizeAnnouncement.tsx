import { useEffect, useRef, useState } from 'react';
import { Gift, TreePine } from 'lucide-react';
import type { RaffleState } from '@wheel/shared';

export function PrizeAnnouncement({
  selection,
  waiting,
  enabled,
}: {
  selection: string | null | undefined;
  waiting: RaffleState['waiting'];
  enabled: boolean;
}) {
  const previous = useRef<string | null | undefined>(undefined),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    [announcement, setAnnouncement] = useState<{
      id: string;
      prize: NonNullable<NonNullable<RaffleState['waiting']>['prize']>;
    } | null>(null);
  useEffect(() => {
    if (selection === undefined) return;
    const changed = previous.current !== undefined && previous.current !== selection;
    previous.current = selection;
    if (!changed || !selection || !waiting?.prize || !enabled || document.hidden) return;
    clearTimeout(timer.current);
    // Start on the next frame of work so rapid selections replace the announcement cleanly.
    timer.current = setTimeout(() => {
      setAnnouncement({ id: selection, prize: waiting.prize! });
      timer.current = setTimeout(() => setAnnouncement(null), 4800);
    }, 0);
  }, [selection, waiting, enabled]);
  useEffect(() => {
    const hide = () => {
      if (!document.hidden) return;
      clearTimeout(timer.current);
      setAnnouncement(null);
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  if (!enabled || !announcement || announcement.id !== selection) return null;
  return (
    <div
      className="projector-prize-announcement"
      key={announcement.id}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className="projector-prize-announcement-card">
        {['left', 'right'].map((side) => (
          <svg
            key={side}
            className={`prize-christmas-sprig ${side}`}
            viewBox="0 0 200 160"
            fill="none"
            aria-hidden="true"
          >
            <path
              className="prize-pine-stem"
              d="M0 14Q65 24 135 94M22 23 24 58m12-30 27-8M46 39l-2 39m17-27 33-7M76 65l-2 35m18-22 31-3M0 40q30 31 45 74M13 58l-9 24m19-7 23-4M29 89l-7 21"
            />
            <path className="prize-ornament-line" d="M145 0v43m-8 0h16v7h-16z" />
            <circle className="prize-christmas-bauble" cx="145" cy="70" r="21" />
            <path className="prize-ornament-line" d="m145 57 3 9 9 4-9 3-3 10-3-10-10-3 10-4z" />
            <g className="prize-holly-berries">
              <circle cx="62" cy="44" r="5" />
              <circle cx="73" cy="46" r="5" />
              <circle cx="67" cy="55" r="5" />
            </g>
          </svg>
        ))}
        <span className="projector-kicker prize-christmas-ribbon">
          <TreePine size={18} strokeWidth={1.5} aria-hidden="true" /> NEXT CHRISTMAS SURPRISE
        </span>
        <div className="projector-prize-announcement-art">
          {announcement.prize.imageUrl ? (
            <img src={announcement.prize.imageUrl} alt="Upcoming prize" />
          ) : (
            <Gift size={100} strokeWidth={1} aria-hidden="true" />
          )}
        </div>
        <p className="projector-kicker">{announcement.prize.category}</p>
        <h2>{announcement.prize.name}</h2>
        <p className="projector-prize-announcement-caption">A little Christmas magic awaits.</p>
      </div>
    </div>
  );
}
