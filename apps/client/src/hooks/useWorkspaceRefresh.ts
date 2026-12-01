import { useQueryClient } from '@tanstack/react-query';
export function useWorkspaceRefresh() {
  const client = useQueryClient();
  return async () => {
    await Promise.all(
      [
        'events',
        'participants',
        'overview',
        'departments',
        'attendance-stats',
        'attendance-entries',
        'stations',
        'attendance-history',
        'public-event',
        'prizes',
        'raffle-state',
        'raffle-pool',
        'raffle-history',
        'raffle-snapshot',
      ].map((key) => client.invalidateQueries({ queryKey: [key] })),
    );
  };
}
