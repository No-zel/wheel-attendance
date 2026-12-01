import { useCallback, useEffect, useRef, useState } from 'react';
import type { RaffleDraw } from '@wheel/shared';
import { PresentationAudio } from './audio';
import { wheelMotion } from '../raffle/wheelMotion';
export function usePresentationAudio(
  draw: RaffleDraw | null,
  serverOffset: number,
  volume: number,
) {
  const engine = useRef<PresentationAudio | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const audio = new PresentationAudio();
    engine.current = audio;
    const hide = () => {
      if (document.hidden) audio.silence();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      engine.current = null;
      document.removeEventListener('visibilitychange', hide);
      void audio.dispose().catch(() => {});
    };
  }, []);
  useEffect(() => {
    engine.current?.setVolume(volume);
  }, [volume]);
  const enable = useCallback(async () => {
    try {
      const active = (await engine.current?.activate()) ?? false;
      setReady(active);
      setError(
        active ? '' : 'Audio is unavailable or blocked. Try enabling it again on this screen.',
      );
      return active;
    } catch {
      setReady(false);
      setError('Audio could not start. Check this browser’s sound permissions.');
      return false;
    }
  }, []);
  const mute = useCallback(() => {
    engine.current?.silence();
    setReady(false);
  }, []);
  const reveal = useCallback(() => {
    engine.current?.reveal();
  }, []);
  useEffect(() => {
    if (!ready || draw?.status !== 'spinning') return;
    let previous = -1;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const motion = wheelMotion(draw, Date.now() + serverOffset);
      if (!motion.spinning) return;
      const segment = Math.floor(motion.rotation / motion.step);
      if (previous !== -1 && segment !== previous) engine.current?.tick();
      previous = segment;
    }, 30);
    return () => {
      window.clearInterval(timer);
      engine.current?.silence();
    };
  }, [draw, ready, serverOffset]);
  return { ready, error, enable, mute, reveal };
}
