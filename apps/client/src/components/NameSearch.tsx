import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import './name-search.css';

export function useNameSuggestions<T>(path: string, text: string, enabled: boolean) {
  const name = text.trim();
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(name), 250);
    return () => window.clearTimeout(timer);
  }, [name]);
  const ready = enabled && name.length >= 2 && debounced === name;
  const query = useQuery({
    queryKey: ['name-search', path, debounced],
    queryFn: () => api<T[]>(path, { method: 'POST', body: JSON.stringify({ name: debounced }) }),
    enabled: ready,
    retry: false,
    gcTime: 0,
  });
  return {
    ready,
    data: ready ? query.data : undefined,
    isError: query.isError,
    isFetching: query.isFetching,
  };
}

export function NameSearch({ children }: { children: ReactNode }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [open]);

  return (
    <div
      ref={anchor}
      className="name-search"
      data-suggestions-open={open || undefined}
      onFocus={() => setOpen(true)}
      onInput={() => setOpen(true)}
      onPointerDown={() => setOpen(true)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        // Touch can blur the field without moving focus before a suggestion receives its click.
        if (next && next !== document.body && !event.currentTarget.contains(next)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      {children}
    </div>
  );
}
