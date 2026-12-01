import { useQuery } from '@tanstack/react-query';
import type { RaffleState } from '@wheel/shared';
import { api } from '../../services/api';
export function useRaffleState(eventId?: string, publicCode?: string, pollInterval = 1000) {
  return useQuery({
    queryKey: ['raffle-state', eventId ?? publicCode],
    enabled: !!(eventId || publicCode),
    queryFn: async () => {
      const start = Date.now();
      const state = await api<RaffleState>(
        publicCode ? `/public/events/${publicCode}/raffle` : `/raffle/${eventId}/state`,
      );
      return {
        ...state,
        serverOffset: new Date(state.serverTime).getTime() - (start + Date.now()) / 2,
      };
    },
    refetchInterval: pollInterval,
    refetchIntervalInBackground: true,
    refetchOnReconnect: 'always',
    staleTime: 0,
  });
}
