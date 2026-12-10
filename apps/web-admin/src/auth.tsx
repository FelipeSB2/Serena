import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeUser, SessionUser } from '@serena/contracts';
import { fetchMe, postLogout, refreshSession } from './api';

/** Usuário da sessão: campos básicos no login; completos após o `/me`. */
export type AuthUser = SessionUser & Partial<Pick<MeUser, 'emailVerifiedAt' | 'twoFactorEnabled'>>;

/** Carrega a sessão: cookie válido → /me; expirado → rotação do refresh → nova tentativa. */
async function loadSession(): Promise<AuthUser | null> {
  try {
    return (await fetchMe()).user;
  } catch {
    try {
      await refreshSession();
      return (await fetchMe()).user;
    } catch {
      return null;
    }
  }
}

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  setUser: (user: AuthUser | null) => void;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const { data: user, isLoading: loading } = useQuery({
    queryKey: ['session'],
    queryFn: loadSession,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const setUser = useCallback(
    (next: AuthUser | null) => {
      queryClient.setQueryData(['session'], next);
    },
    [queryClient],
  );

  const reload = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['session'] });
  }, [queryClient]);

  const logout = useCallback(async () => {
    try {
      await postLogout();
    } finally {
      queryClient.setQueryData(['session'], null);
    }
  }, [queryClient]);

  const value = useMemo(
    () => ({ user: user ?? null, loading, setUser, reload, logout }),
    [user, loading, setUser, reload, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fora do AuthProvider');
  return ctx;
}
