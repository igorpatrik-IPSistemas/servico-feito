/** Cliente HTTP da API, com renovação automática da sessão. */

const RAW_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || '';
// Garante o prefixo /api/v1 mesmo se a URL configurada vier só com o domínio
const BASE = RAW_BASE ? (/\/api\/v\d+$/.test(RAW_BASE) ? RAW_BASE : `${RAW_BASE}/api/v1`) : '/api/v1';
const STORAGE_KEY = 'sf.session';

export interface Session {
  accessToken: string;
  refreshToken: string;
  /** timestamp (ms) em que o accessToken expira */
  expiresAt: number;
}

export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export function getSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(tokens: TokenResponse) {
  const session: Session = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: Date.now() + (tokens.expiresIn - 30) * 1000,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* navegador sem armazenamento: a sessão dura só esta aba */
  }
  memorySession = session;
}

export function clearSession() {
  memorySession = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

let memorySession: Session | null = getSession();
let refreshing: Promise<boolean> | null = null;

function current(): Session | null {
  return memorySession ?? getSession();
}

async function refreshSession(): Promise<boolean> {
  const session = current();
  if (!session) return false;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      });
      if (!res.ok) throw new Error('refresh falhou');
      saveSession((await res.json()) as TokenResponse);
      return true;
    } catch {
      clearSession();
      window.dispatchEvent(new Event('sf:session-expired'));
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

function errorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'message' in data) {
    const msg = (data as { message: unknown }).message;
    if (Array.isArray(msg)) return msg.join(' ');
    if (typeof msg === 'string') return msg;
  }
  if (status === 0) return 'Sem conexão com o servidor. Verifique sua internet.';
  if (status >= 500) return 'O servidor teve um problema. Tente novamente em instantes.';
  return 'Não foi possível concluir. Tente novamente.';
}

interface RequestOptions {
  body?: unknown;
  form?: FormData;
  auth?: boolean;
}

async function request<T>(method: string, path: string, options: RequestOptions = {}, retried = false): Promise<T> {
  const useAuth = options.auth !== false;
  let session = useAuth ? current() : null;
  if (session && session.expiresAt < Date.now() && !retried) {
    if (await refreshSession()) session = current();
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session.accessToken}`;

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: options.form ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
    });
  } catch {
    throw new ApiError(errorMessage(null, 0), 0);
  }

  if (res.status === 401 && session && !retried) {
    if (await refreshSession()) return request<T>(method, path, options, true);
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(errorMessage(data, res.status), res.status);
  return data as T;
}

export const api = {
  get: <T>(path: string, auth = true) => request<T>('GET', path, { auth }),
  post: <T>(path: string, body?: unknown, auth = true) => request<T>('POST', path, { body: body ?? {}, auth }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, { body }),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, { body }),
  del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, { body }),
  upload: <T>(path: string, file: File, fields: Record<string, string> = {}) => {
    const form = new FormData();
    form.append('file', file);
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return request<T>('POST', path, { form });
  },
};

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== false) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
