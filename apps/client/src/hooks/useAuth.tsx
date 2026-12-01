import { createContext, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { User } from '@wheel/shared';
import { api, ApiError } from '../services/api';
const AuthContext = createContext<{
  user: User | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
}>({ user: null, loading: true, error: null, refresh: () => {} });
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const query = useQuery({
    queryKey: ['auth'],
    queryFn: async () => {
      try {
        return (await api<{ user: User }>('/auth/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
    staleTime: 60000,
  });
  return (
    <AuthContext.Provider
      value={{
        user: query.data ?? null,
        loading: query.isPending,
        error: query.error,
        refresh: () => {
          void query.refetch();
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export const useAuth = () => useContext(AuthContext);
export function useLogout() {
  const queryClient = useQueryClient();
  return async () => {
    await api('/auth/logout', { method: 'POST' });
    queryClient.clear();
    window.location.assign('/login');
  };
}
