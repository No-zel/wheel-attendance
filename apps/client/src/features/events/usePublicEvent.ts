import { useQuery } from '@tanstack/react-query';
import type { PublicEvent } from '@wheel/shared';
import { api } from '../../services/api';
export function usePublicEvent(code: string) {
  return useQuery({
    queryKey: ['public-event', code],
    queryFn: () => api<{ event: PublicEvent }>(`/public/events/${encodeURIComponent(code)}`),
    refetchInterval: 15000,
    refetchOnReconnect: 'always',
  });
}
