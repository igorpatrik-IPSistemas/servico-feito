import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Category } from './types';

/** Carrega dados de forma assíncrona, com estados de carregamento e erro. */
export function useFetch<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const run = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await loader();
      if (id === seq.current) setData(result);
    } catch (e) {
      if (id === seq.current) setError((e as Error).message);
    } finally {
      if (id === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    void run();
  }, [run]);

  return { data, setData, error, loading, reload: run };
}

let categoriesCache: Promise<Category[]> | null = null;
export function useCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => {
    categoriesCache ??= api.get<Category[]>('/categories', false).catch((e) => {
      categoriesCache = null;
      throw e;
    });
    categoriesCache.then(setCategories).catch(() => setCategories([]));
  }, []);
  return categories;
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} | Serviço Feito` : 'Serviço Feito — Encontre. Contrate. Avalie.';
  }, [title]);
}
