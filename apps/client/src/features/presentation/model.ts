import type { RaffleDraw } from '@wheel/shared';
export type PresentationPhase = 'waiting' | 'spinning' | 'revealed' | 'confirmed' | 'claimed';
export interface ScreenSettings {
  particles: boolean;
  confetti: boolean;
  sound: boolean;
  volume: number;
  reduceMotion: boolean;
}
export const defaultScreenSettings: ScreenSettings = {
  particles: true,
  confetti: true,
  sound: false,
  volume: 35,
  reduceMotion: false,
};
export function presentationPhase(draw: RaffleDraw | null): PresentationPhase {
  if (!draw || draw.status === 'redrawn') return 'waiting';
  if (draw.status === 'spinning' || !draw.winner) return 'spinning';
  if (draw.winner.status === 'claimed') return 'claimed';
  return draw.status === 'confirmed' ? 'confirmed' : 'revealed';
}
export function readScreenSettings(code: string): ScreenSettings {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`wheel:screen:${code}`) ?? 'null');
    if (!value || typeof value !== 'object') return { ...defaultScreenSettings };
    const source = value as Partial<ScreenSettings>;
    return {
      particles: typeof source.particles === 'boolean' ? source.particles : true,
      confetti: typeof source.confetti === 'boolean' ? source.confetti : true,
      sound: typeof source.sound === 'boolean' ? source.sound : false,
      reduceMotion: typeof source.reduceMotion === 'boolean' ? source.reduceMotion : false,
      volume:
        typeof source.volume === 'number' && Number.isFinite(source.volume)
          ? Math.max(0, Math.min(100, source.volume))
          : 35,
    };
  } catch {
    return { ...defaultScreenSettings };
  }
}
export function rememberReveal(code: string, id: string, seen: Set<string>): boolean {
  if (seen.has(id)) return false;
  let previous: string[] = [];
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(`wheel:reveals:${code}`) ?? '[]');
    if (Array.isArray(stored))
      previous = stored.filter((v): v is string => typeof v === 'string').slice(-49);
  } catch {
    /* Storage may be disabled; the in-memory set still prevents poll replays. */
  }
  seen.add(id);
  if (previous.includes(id)) return false;
  try {
    sessionStorage.setItem(`wheel:reveals:${code}`, JSON.stringify([...previous, id]));
  } catch {
    /* The page-local guard remains active. */
  }
  return true;
}
