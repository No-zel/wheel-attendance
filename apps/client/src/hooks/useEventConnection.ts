import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
export function useEventConnection(code?: string, audience: 'staff' | 'public' = 'staff') {
  const [connected, setConnected] = useState(false);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!code) return;
    const socket = io({ autoConnect: false });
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
