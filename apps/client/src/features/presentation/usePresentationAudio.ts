import { useCallback, useEffect, useRef, useState } from 'react';
import { PresentationAudio } from './audio';
export function usePresentationAudio(volume: number) {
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
  const tick = useCallback((speed: number) => engine.current?.tick(speed), []);
  return { ready, error, enable, mute, reveal, tick: ready ? tick : undefined };
}
