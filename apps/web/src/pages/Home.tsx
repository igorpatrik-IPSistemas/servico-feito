import { useState, type FormEvent } from 'react';
import { CityPicker, type CityValue } from '../components/pickers';
import { Button } from '../components/ui';
import { qs } from '../lib/api';
import { useCategories, useDocumentTitle } from '../lib/hooks';
import { Link, useRouter } from '../lib/router';
import type { Category } from '../lib/types';

/** Monta a URL de busca a partir do texto e da cidade. Texto igual a uma categoria vira filtro de categoria. */
export function searchUrl(text: string, city: CityValue, categories: Category[]) {
  const t = text.trim();
  const match = categories.find((c) => c.name.toLowerCase() === t.toLowerCase());
  return `/buscar${qs({
    q: match ? undefined : t,
    category: match?.slug,
    cityId: city.cityId,
    cep: city.cep,
    local: city.label || undefined,
  })}`;
}

const STEPS = [
  { n: 1, title: 'Encontre', text: 'Busque pelo serviço e pela sua cidade. Compare perfis, fotos de trabalhos e avaliações reais.' },
  { n: 2, title: 'Contrate', text: 'Descreva o que precisa, combine data e valor e acompanhe o andamento pelo app.' },
  { n: 3, title: 'Avalie', text: 'Depois do serviço concluído, deixe sua nota. Só quem contratou pode avaliar.' },
];

export default function Home() {
  useDocumentTitle('');
  const { navigate } = useRouter();
  const categories = useCategories();
  const [text, setText] = useState('');
  const [city, setCity] = useState<CityValue>({ label: '' });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(searchUrl(text, city, categories));
  };

  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <p className="eyebrow">Encontre. Contrate. Avalie.</p>
            <h1>Profissionais de confiança na sua cidade, a poucos cliques.</h1>
            <p className="hero-sub">Eletricistas, diaristas, encanadores, professores e muito mais, com perfis verificados e avaliações de quem já contratou.</p>
          </div>
          <form className="search-box" onSubmit={submit} role="search">
            <div className="search-field">
              <label htmlFor="q">Qual serviço você procura?</label>
              <input
                id="q"
                className="input"
                list="category-options"
                placeholder="Ex.: eletricista, diarista, pintor"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <datalist id="category-options">
                {categories.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </div>
            <div className="search-field">
              <CityPicker label="Em qual cidade?" value={city} onChange={setCity} />
            </div>
            <Button type="submit" size="lg">
              Buscar profissionais
            </Button>
          </form>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <h2>Categorias</h2>
            <Link to="/buscar">Ver todos os profissionais →</Link>
          </div>
          <div className="category-grid">
            {categories.map((c) => (
              <Link key={c.id} to={`/buscar?category=${c.slug}`} className="category-tile">
                <span className="category-icon" aria-hidden>
                  {c.name[0]}
                </span>
                <span>{c.name}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <h2 className="center">Como funciona</h2>
          <div className="steps">
            {STEPS.map((s) => (
              <div key={s.n} className="step">
                <span className="step-n">{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container trust">
          <div>
            <h3>Perfis aprovados</h3>
            <p>Todo profissional passa por análise da nossa equipe antes de aparecer nas buscas.</p>
          </div>
          <div>
            <h3>Avaliações reais</h3>
            <p>Só clientes que contrataram e tiveram o serviço concluído podem avaliar.</p>
          </div>
          <div>
            <h3>Seus dados protegidos</h3>
            <p>CPF, telefone e endereço nunca ficam públicos. Tratamos seus dados conforme a LGPD.</p>
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="container cta-inner">
          <div>
            <h2>Você é profissional?</h2>
            <p>Anuncie seus serviços gratuitamente e receba pedidos de clientes da sua região.</p>
          </div>
          <Link to="/cadastro/profissional" className="btn btn-lg btn-white">
            Quero anunciar meus serviços
          </Link>
        </div>
      </section>
    </>
  );
}
