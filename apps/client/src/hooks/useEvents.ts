import { useQuery } from '@tanstack/react-query';
import type { EventSummary } from '@wheel/shared';
import { api } from '../services/api';
export function useEvents() {
  return useQuery({
    queryKey: ['events'],
    queryFn: () => api<{ items: EventSummary[] }>('/events'),
    refetchInterval: 15000,
  });
}
