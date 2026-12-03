import { money, rating } from '../lib/format';
import { Link } from '../lib/router';
import type { ProfessionalCard as Card } from '../lib/types';
import { Avatar, Badge, Stars } from './ui';

export function ProfessionalCard({ p }: { p: Card }) {
  return (
    <Link to={`/profissional/${p.slug}`} className="pro-card">
      <div className="pro-card-top">
        <Avatar name={p.user.name} url={p.user.avatarUrl} size={64} />
        <div className="pro-card-id">
          <h3>{p.user.name}</h3>
          <p className="pro-card-profession">{p.profession}</p>
          {p.baseCity && (
            <p className="muted small">
              {p.baseCity.name} - {p.baseCity.state.uf}
            </p>
          )}
        </div>
      </div>
      <Stars value={rating(p.ratingAvg)} count={p.ratingCount} size="sm" />
      {p.headline && <p className="pro-card-headline">{p.headline}</p>}
      <div className="pro-card-tags">
        {p.categories.map((c) => (
          <Badge key={c.category.slug} tone="blue">
            {c.category.name}
          </Badge>
        ))}
      </div>
      <div className="pro-card-foot">
        <span className="pro-card-price">
          {p.minPriceCents ? (
            <>
              a partir de <b>{money(p.minPriceCents)}</b>
            </>
          ) : (
            p.priceNote || 'Orçamento sob consulta'
          )}
        </span>
        {p.isAvailable ? <Badge tone="green">Disponível</Badge> : <Badge>Agenda cheia</Badge>}
      </div>
    </Link>
  );
}
