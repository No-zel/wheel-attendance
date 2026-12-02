import { useCallback, useEffect, useRef, useState } from 'react';
import { UserRoundCheck } from 'lucide-react';
import type { AttendanceJoined } from '@wheel/shared';
import { useEventConnection } from '../../hooks/useEventConnection';

export function AttendanceToast({ code }: { code: string }) {
  const [count, setCount] = useState(0),
    seen = useRef(new Set<string>()),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onJoined = useCallback((notice: AttendanceJoined) => {
    if (document.hidden || seen.current.has(notice.id)) return;
    seen.current.add(notice.id);
    if (seen.current.size > 100) {
      const oldest = seen.current.values().next().value;
      if (oldest) seen.current.delete(oldest);
    }
    setCount((current) => current + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCount(0), 5000);
  }, []);
  useEventConnection(code, 'public', onJoined);
  useEffect(() => {
    const hide = () => {
      if (!document.hidden) return;
      clearTimeout(timer.current);
      setCount(0);
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  if (!count) return null;
  return (
    <div className="projector-attendance-toast" role="status" aria-live="polite" aria-atomic="true">
      <UserRoundCheck size={22} aria-hidden="true" />
      <div>
        <strong>
          {count === 1 ? 'A guest just checked in' : `${count} guests just checked in`}
        </strong>
        <span>Welcome to the celebration!</span>
      </div>
    </div>
  );
}
