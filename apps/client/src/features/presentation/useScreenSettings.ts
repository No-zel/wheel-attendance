import { useCallback, useState, useSyncExternalStore } from 'react';
import { readScreenSettings, type ScreenSettings } from './model';
export function useScreenSettings(code: string) {
  const [settings, setSettings] = useState(() => readScreenSettings(code));
  const update = useCallback(
    (patch: Partial<ScreenSettings>) => {
      setSettings((current) => {
        const next = { ...current, ...patch };
        try {
          localStorage.setItem(`wheel:screen:${code}`, JSON.stringify(next));
        } catch {
          /* Settings work for this page even when storage is unavailable. */
        }
        return next;
      });
    },
    [code],
  );
  return { settings, update };
}
const media = () => window.matchMedia('(prefers-reduced-motion: reduce)');
const subscribeMotion = (notify: () => void) => {
  const query = media();
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};
export function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    () => media().matches,
    () => true,
  );
}
const subscribeNetwork = (notify: () => void) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};
export function useNetworkOnline() {
  return useSyncExternalStore(
    subscribeNetwork,
    () => navigator.onLine,
    () => true,
  );
}
