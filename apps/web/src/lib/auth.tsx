import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, clearSession, getSession, saveSession, type TokenResponse } from './api';
import { Redirect, useRouter } from './router';
import type { Me, UserRole } from './types';

interface AuthValue {
  user: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<Me>;
  completeAuth: (res: TokenResponse & { user: Me }) => Me;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(() => !!getSession());

  const reload = useCallback(async () => {
    if (!getSession()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      setUser(await api.get<Me>('/auth/me'));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const onExpired = () => setUser(null);
    window.addEventListener('sf:session-expired', onExpired);
    return () => window.removeEventListener('sf:session-expired', onExpired);
  }, [reload]);

  const completeAuth = useCallback((res: TokenResponse & { user: Me }) => {
    saveSession(res);
    setUser(res.user);
    return res.user;
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.post<TokenResponse & { user: Me }>('/auth/login', { email, password }, false);
      return completeAuth(res);
    },
    [completeAuth],
  );

  const logout = useCallback(async () => {
    // Encerra localmente na hora; o aviso ao servidor segue em segundo plano.
    const session = getSession();
    clearSession();
    setUser(null);
    if (session) void api.post('/auth/logout', { refreshToken: session.refreshToken }, false).catch(() => undefined);
  }, []);

  const value = useMemo(() => ({ user, loading, login, completeAuth, logout, reload }), [user, loading, login, completeAuth, logout, reload]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fora do AuthProvider');
  return ctx;
}

export function homeFor(user: Me): string {
  if (user.role === 'ADMIN') return '/admin';
  if (user.role === 'PROFESSIONAL') return '/area-profissional';
  return '/minha-conta';
}

/** Protege uma página: exige login e, se informado, um dos perfis. */
export function RequireAuth({ roles, children }: { roles?: UserRole[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const { path, search } = useRouter();
  if (loading) {
    return (
      <div className="page-center">
        <div className="spinner" aria-label="Carregando" />
      </div>
    );
  }
  if (!user) return <Redirect to={`/entrar?next=${encodeURIComponent(path + search)}`} />;
  if (roles && !roles.includes(user.role)) return <Redirect to={homeFor(user)} />;
  return <>{children}</>;
}
