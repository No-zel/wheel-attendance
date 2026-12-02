import { useEffect, useRef, useState } from 'react';
import { attendanceJoinedSchema, type AttendanceJoined } from '@wheel/shared';
import { io } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
export function useEventConnection(
  code?: string,
  audience: 'staff' | 'public' = 'staff',
  onAttendanceJoined?: (notice: AttendanceJoined) => void,
) {
  const [connected, setConnected] = useState(false);
  const joinedCallback = useRef(onAttendanceJoined);
  useEffect(() => {
    joinedCallback.current = onAttendanceJoined;
  }, [onAttendanceJoined]);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!code) return;
    const socket = io({ autoConnect: false });
    socket.on('attendance:joined', (input: unknown) => {
      const parsed = attendanceJoinedSchema.safeParse(input);
      if (parsed.success) joinedCallback.current?.(parsed.data);
    });
    socket.on('connect', () => {
      socket.emit('event:subscribe', { code, audience }, (ack: { ok?: boolean }) => {
        setConnected(!!ack.ok);
        if (ack.ok) {
          void queryClient.invalidateQueries({ queryKey: ['overview'] });
          void queryClient.invalidateQueries({ queryKey: ['participants'] });
          void queryClient.invalidateQueries({ queryKey: ['public-event', code] });
          void queryClient.invalidateQueries({ queryKey: ['events'] });
          void queryClient.invalidateQueries({ queryKey: ['attendance-stats'] });
          void queryClient.invalidateQueries({ queryKey: ['attendance-entries'] });
          for (const key of ['prizes', 'raffle-state', 'raffle-pool', 'raffle-history'])
            void queryClient.invalidateQueries({ queryKey: [key] });
        }
      });
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    for (const name of [
      'attendance:stats',
      'attendance:updated',
      'event:updated',
      'station:updated',
      'raffle:pool-updated',
      'raffle:selection-updated',
      'raffle:confirmed',
      'raffle:started',
      'raffle:revealed',
      'raffle:redrawn',
      'prize:updated',
    ])
      socket.on(name, () => {
        void queryClient.invalidateQueries({ queryKey: ['overview'] });
        void queryClient.invalidateQueries({ queryKey: ['participants'] });
        void queryClient.invalidateQueries({ queryKey: ['events'] });
        void queryClient.invalidateQueries({ queryKey: ['stations'] });
        void queryClient.invalidateQueries({ queryKey: ['attendance-stats'] });
        void queryClient.invalidateQueries({ queryKey: ['attendance-entries'] });
        void queryClient.invalidateQueries({ queryKey: ['public-event', code] });
        for (const key of ['prizes', 'raffle-state', 'raffle-pool', 'raffle-history'])
          void queryClient.invalidateQueries({ queryKey: [key] });
      });
    socket.connect();
    return () => {
      socket.disconnect();
    };
  }, [code, audience, queryClient]);
  return connected;
}
