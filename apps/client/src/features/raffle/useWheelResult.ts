import { useCallback, useMemo, useState } from 'react';
import type { RaffleDraw } from '@wheel/shared';

// The server reveals the result; the canvas confirms it has finished landing on it.
export function useWheelResult(draw: RaffleDraw | null) {
  const [settledId, setSettledId] = useState<string | null>(null);
  const onSettled = useCallback((id: string) => setSettledId(id), []);
  const ready = !!draw?.winner && settledId === draw.id;
  const presented = useMemo(
    () => (draw?.winner && !ready ? { ...draw, status: 'spinning' as const, winner: null } : draw),
    [draw, ready],
  );
  return { ready, onSettled, presented };
}
