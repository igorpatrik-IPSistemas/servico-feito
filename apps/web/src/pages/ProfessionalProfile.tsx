import { useEffect, useState } from 'react';
import { Alert, Avatar, Badge, EmptyState, Modal, Spinner, Stars } from '../components/ui';
import { api } from '../lib/api';
import { formatDate, priceLabel, rating, WEEKDAYS } from '../lib/format';
import { useDocumentTitle, useFetch } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { Link } from '../lib/router';
import type { Paginated, PortfolioItem, PublicProfessional, PublicReview, Slot } from '../lib/types';

export function AvailabilityTable({ slots }: { slots: Slot[] }) {
  if (!slots.length) return <p className="muted">Horários a combinar.</p>;
  return (
    <table className="avail-table">
      <tbody>
        {WEEKDAYS.map((day, i) => {
          const daySlots = slots.filter((s) => s.weekday === i);
          return (
            <tr key={day}>
              <th scope="row">{day}</th>
              <td className={daySlots.length ? '' : 'muted'}>{daySlots.length ? daySlots.map((s) => `${s.startTime}–${s.endTime}`).join(' · ') : 'Não atende'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ReviewsList({ slug }: { slug: string }) {
  const [items, setItems] = useState<PublicReview[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get<Paginated<PublicReview>>(`/professionals/${encodeURIComponent(slug)}/reviews?page=${page}&pageSize=5`, false)
      .then((r) => {
        if (cancelled) return;
        setItems((prev) => (page === 1 ? r.items : [...prev, ...r.items]));
        setTotalPages(r.totalPages);
      })
      .catch((e) => !cancelled && setError((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [slug, page]);

  return (
    <div className="reviews">
      {error && <p className="error-text small">{error}</p>}
      {items.map((r) => (
        <article key={r.id} className="review">
          <div className="review-head">
            <Avatar name={r.customerName} url={r.customerAvatarUrl} size={36} />
            <div>
              <b>{r.customerName}</b>
              <div className="muted small">
                {formatDate(r.createdAt)}
                {r.serviceTitle ? ` · ${r.serviceTitle}` : ''}
              </div>
            </div>
            <Stars value={r.rating} size="sm" />
          </div>
          {r.comment && <p className="pre-line">{r.comment}</p>}
        </article>
      ))}
      {loading && <p className="muted small">Carregando avaliações…</p>}
      {!loading && page < totalPages && (
        <button className="link-btn" onClick={() => setPage(page + 1)}>
          Ver mais avaliações
        </button>
      )}
    </div>
  );
}

export default function ProfessionalProfile({ slug }: { slug: string }) {
  const { data: p, error, loading } = useFetch(() => api.get<PublicProfessional>(`/professionals/${encodeURIComponent(slug)}`, false), [slug]);
  const [photo, setPhoto] = useState<PortfolioItem | null>(null);
  const { user } = useAuth();
  useDocumentTitle(p ? `${p.user.name} — ${p.profession}` : 'Profissional');

  if (loading) return <Spinner />;
  if (error || !p) {
    return (
      <div className="container narrow section">
        <EmptyState title="Profissional não encontrado" action={<Link to="/buscar" className="btn btn-primary">Buscar profissionais</Link>}>
          {error ?? 'Este perfil não existe ou não está disponível no momento.'}
        </EmptyState>
      </div>
    );
  }

  // Por cidade: "cidade inteira" ou a lista de bairros atendidos
  const areasByCity = new Map<string, { whole: boolean; hoods: string[] }>();
  for (const a of p.serviceAreas) {
    const key = `${a.city.name} - ${a.city.state.uf}`;
    const entry = areasByCity.get(key) ?? { whole: false, hoods: [] };
    if (a.neighborhood) entry.hoods.push(a.neighborhood);
    else entry.whole = true;
    areasByCity.set(key, entry);
  }

  return (
    <article className="profile">
      <div className="profile-cover" style={p.coverUrl ? { backgroundImage: `url("${p.coverUrl}")` } : undefined} />
      <div className="container profile-layout">
        <div className="profile-main">
          <header className="profile-head card">
            <Avatar name={p.user.name} url={p.user.avatarUrl} size={112} />
            <div>
              <h1>{p.user.name}</h1>
              <p className="profile-profession">{p.profession}</p>
              {p.baseCity && (
                <p className="muted">
                  {p.baseCity.name} - {p.baseCity.state.uf}
                </p>
              )}
              <div className="profile-rating">
                <Stars value={rating(p.ratingAvg)} count={p.ratingCount} size="lg" />
              </div>
              <div className="pro-card-tags">
                {p.isAvailable ? <Badge tone="green">Disponível para novos serviços</Badge> : <Badge>Agenda cheia no momento</Badge>}
                {p.completedJobs > 0 && <Badge tone="blue">{p.completedJobs} serviços concluídos</Badge>}
              </div>
            </div>
          </header>

          {(p.headline || p.bio) && (
            <section className="card">
              <h2>Sobre</h2>
              {p.headline && <p className="lead">{p.headline}</p>}
              {p.bio && <p className="pre-line">{p.bio}</p>}
              <div className="pro-card-tags">
                {p.categories.map((c) => (
                  <Link key={c.category.id} to={`/buscar?category=${c.category.slug}`} className="badge badge-blue">
                    {c.category.name}
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <h2>Serviços oferecidos</h2>
            {p.services.length === 0 ? (
              <p className="muted">{p.priceNote || 'Entre em contato para um orçamento.'}</p>
            ) : (
              <ul className="service-list">
                {p.services.map((s) => (
                  <li key={s.id}>
                    <div>
                      <h3>{s.title}</h3>
                      <p className="muted small">{s.category.name}</p>
                      <p className="pre-line">{s.description}</p>
                    </div>
                    <span className="service-price">{priceLabel(s)}</span>
                  </li>
                ))}
              </ul>
            )}
            {p.priceNote && p.services.length > 0 && <p className="muted small">{p.priceNote}</p>}
          </section>

          <section className="card">
            <h2>Trabalhos realizados</h2>
            {p.portfolio.length === 0 ? (
              <p className="muted">Ainda não há fotos de trabalhos.</p>
            ) : (
              <div className="gallery">
                {p.portfolio.map((item) => (
                  <button key={item.id} className="gallery-item" onClick={() => setPhoto(item)} aria-label={item.caption ?? 'Ver foto'}>
                    <img src={item.imageUrl} alt={item.caption ?? `Trabalho de ${p.user.name}`} loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2>Avaliações</h2>
            {p.ratingCount === 0 ? (
              <p className="muted">Este profissional ainda não recebeu avaliações. Só clientes que contrataram pelo Serviço Feito podem avaliar.</p>
            ) : (
              <>
                <Stars value={rating(p.ratingAvg)} count={p.ratingCount} size="lg" />
                <ReviewsList slug={p.slug} />
              </>
            )}
          </section>
        </div>

        <aside className="profile-side">
          <section className="card hire-card">
            {p.isAvailable ? (
              <>
                <h2>Precisa deste serviço?</h2>
                <p className="muted small">Envie um pedido gratuito. {p.user.name.split(' ')[0]} responde pelo Serviço Feito.</p>
                <Link
                  to={user ? `/contratar/${p.slug}` : `/entrar?next=${encodeURIComponent(`/contratar/${p.slug}`)}`}
                  className="btn btn-primary btn-lg btn-block"
                >
                  Contratar profissional
                </Link>
                {!user && <p className="muted small center">É preciso entrar ou criar uma conta de cliente.</p>}
              </>
            ) : (
              <>
                <h2>Agenda cheia</h2>
                <p className="muted small">Este profissional não está aceitando novos serviços no momento.</p>
              </>
            )}
          </section>
          <section className="card">
            <h2>Atende em</h2>
            {areasByCity.size === 0 ? (
              <p className="muted">A combinar.</p>
            ) : (
              <ul className="plain-list">
                {[...areasByCity.entries()].map(([city, { whole, hoods }]) => (
                  <li key={city}>
                    <b>{city}</b>
                    <span className="muted small"> — {whole ? 'cidade inteira' : hoods.join(', ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card">
            <h2>Horários</h2>
            <AvailabilityTable slots={p.availability} />
          </section>
          <Alert kind="info">Por segurança, telefone e endereço do profissional não ficam públicos. No perfil desde {formatDate(p.createdAt)}.</Alert>
        </aside>
      </div>

      <Modal open={!!photo} title={photo?.caption || 'Foto do trabalho'} onClose={() => setPhoto(null)}>
        {photo && <img className="lightbox-img" src={photo.imageUrl} alt={photo.caption ?? ''} />}
      </Modal>
    </article>
  );
}
