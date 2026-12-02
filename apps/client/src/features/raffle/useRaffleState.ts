import { useQuery } from '@tanstack/react-query';
import type { RaffleState, NamePickerState } from '@wheel/shared';
import { api } from '../../services/api';
import { pickerPresentation } from '../name-picker/presentation';
export function useRaffleState(
  eventId?: string,
  publicCode?: string,
  pollInterval = 1000,
  namePicker = false,
) {
  return useQuery({
    queryKey: [namePicker ? 'name-picker-display' : 'raffle-state', eventId ?? publicCode],
    enabled: !!(eventId || publicCode),
    queryFn: async () => {
      const start = Date.now();
      const state = namePicker
        ? pickerPresentation(await api<NamePickerState>(`/public/events/${publicCode}/name-picker`))
        : await api<RaffleState>(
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
