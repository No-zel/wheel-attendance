import { useQuery } from '@tanstack/react-query';
import type { Department } from '@wheel/shared';
import { api } from '../services/api';
export function useDepartments() {
  return useQuery({
    queryKey: ['departments'],
    queryFn: () => api<{ items: Department[] }>('/departments'),
  });
}
