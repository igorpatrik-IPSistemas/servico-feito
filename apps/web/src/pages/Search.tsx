import { useEffect, useState } from 'react';
import { CityPicker, type CityValue } from '../components/pickers';
import { ProfessionalCard } from '../components/ProfessionalCard';
import { Alert, Button, EmptyState, Pagination, SelectField, Spinner, Toggle } from '../components/ui';
import { api, qs } from '../lib/api';
import { useCategories, useDocumentTitle, useFetch } from '../lib/hooks';
import { useRouter } from '../lib/router';
import type { Paginated, ProfessionalCard as Card } from '../lib/types';

type Result = Paginated<Card> & { location: { city: string; uf: string; neighborhood: string | null } | null };

const SORTS = [
  { value: 'relevance', label: 'Mais relevantes' },
  { value: 'rating', label: 'Melhor avaliação' },
  { value: 'reviews', label: 'Mais avaliações' },
  { value: 'price_asc', label: 'Menor preço' },
  { value: 'price_desc', label: 'Maior preço' },
  { value: 'newest', label: 'Novos na plataforma' },
];

export default function Search() {
  const { query, navigate } = useRouter();
  const categories = useCategories();
  const params = {
    q: query.get('q') ?? '',
    category: query.get('category') ?? '',
    cityId: query.get('cityId') ?? '',
    cep: query.get('cep') ?? '',
    local: query.get('local') ?? '',
    neighborhood: query.get('neighborhood') ?? '',
    available: query.get('available') === '1',
    sort: query.get('sort') ?? 'relevance',
    page: Number(query.get('page') ?? 1) || 1,
  };
  const key = query.toString();

  const category = categories.find((c) => c.slug === params.category);
  useDocumentTitle(category ? `${category.name}${params.local ? ` em ${params.local}` : ''}` : 'Buscar profissionais');

  const { data, error, loading } = useFetch<Result>(
    () =>
      api.get<Result>(
        `/search/professionals${qs({
          q: params.q,
          category: params.category,
          cityId: params.cityId,
          cep: params.cep,
          neighborhood: params.neighborhood,
          available: params.available ? 'true' : undefined,
          sort: params.sort,
          page: params.page,
        })}`,
        false,
      ),
    [key],
  );

  const update = (patch: Record<string, string | number | boolean | undefined>) => {
    const next: Record<string, string | number | boolean | undefined> = { ...params, available: params.available ? 1 : undefined, page: 1, ...patch };
    if (next.sort === 'relevance') next.sort = undefined;
    if (next.page === 1) next.page = undefined;
    navigate(`/buscar${qs(next)}`, { keepScroll: true });
  };

  // filtros de texto locais (aplicados ao clicar)
  const [text, setText] = useState(params.q);
  const [hood, setHood] = useState(params.neighborhood);
  useEffect(() => setText(params.q), [params.q]);
  useEffect(() => setHood(params.neighborhood), [params.neighborhood]);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const city: CityValue = { cityId: params.cityId ? Number(params.cityId) : undefined, cep: params.cep || undefined, label: params.local };

  const title = [category?.name ?? (params.q ? `“${params.q}”` : 'Profissionais'), params.local && `em ${params.local}`].filter(Boolean).join(' ');

  return (
    <div className="container search-page">
      <div className="search-head">
        <h1>{title}</h1>
        {data && (
          <p className="muted">
            {data.total} {data.total === 1 ? 'profissional encontrado' : 'profissionais encontrados'}
            {data.location?.neighborhood && ` · perto de ${data.location.neighborhood}`}
          </p>
        )}
        <Button variant="secondary" size="sm" className="filters-toggle" onClick={() => setFiltersOpen((o) => !o)}>
          {filtersOpen ? 'Ocultar filtros' : 'Filtros'}
        </Button>
      </div>

      <div className="search-layout">
        <aside className={`filters${filtersOpen ? ' filters-open' : ''}`} aria-label="Filtros">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              update({ q: text.trim() || undefined, neighborhood: hood.trim() || undefined });
            }}
          >
            <div className="field">
              <label htmlFor="f-q">Serviço ou nome</label>
              <input id="f-q" className="input" value={text} placeholder="Ex.: chuveiro, Maria" onChange={(e) => setText(e.target.value)} />
            </div>
            <SelectField label="Categoria" value={params.category} onChange={(e) => update({ category: e.target.value || undefined })}>
              <option value="">Todas</option>
              {categories.map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            <CityPicker
              label="Cidade ou CEP"
              value={city}
              onChange={(c) => (c.cityId || c.cep || !c.label) && update({ cityId: c.cityId, cep: c.cep, local: c.label || undefined })}
            />
            <div className="field">
              <label htmlFor="f-hood">Bairro</label>
              <input id="f-hood" className="input" value={hood} placeholder="Ex.: Aldeota" onChange={(e) => setHood(e.target.value)} />
            </div>
            <SelectField label="Ordenar por" value={params.sort} onChange={(e) => update({ sort: e.target.value })}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </SelectField>
            <Toggle checked={params.available} onChange={(v) => update({ available: v ? 1 : undefined })} label="Só disponíveis agora" />
            <Button type="submit" block>
              Aplicar
            </Button>
            {(params.q || params.category || params.cityId || params.cep || params.neighborhood || params.available) && (
              <Button type="button" variant="ghost" block onClick={() => navigate('/buscar', { keepScroll: true })}>
                Limpar filtros
              </Button>
            )}
          </form>
        </aside>

        <section className="results" aria-live="polite">
          {loading && <Spinner label="Buscando profissionais…" />}
          {error && <Alert kind="error">{error}</Alert>}
          {!loading && data && data.items.length === 0 && (
            <EmptyState title="Nenhum profissional encontrado">
              Tente outra categoria, remova o filtro de bairro ou busque em uma cidade vizinha.
            </EmptyState>
          )}
          {!loading && data && data.items.length > 0 && (
            <>
              <div className="results-grid">
                {data.items.map((p) => (
                  <ProfessionalCard key={p.id} p={p} />
                ))}
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} onChange={(page) => update({ page })} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
