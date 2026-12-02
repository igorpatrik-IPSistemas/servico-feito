import { useEffect, useState, type ReactNode } from 'react';
import { homeFor, useAuth } from '../lib/auth';
import { Link, useRouter } from '../lib/router';
import { Avatar } from './ui';

export function Logo({ light }: { light?: boolean }) {
  return (
    <span className={`logo${light ? ' logo-light' : ''}`}>
      <svg viewBox="0 0 64 64" width="32" height="32" aria-hidden>
        <rect width="64" height="64" rx="16" fill={light ? '#fff' : '#1d4ed8'} />
        <path d="M18 33.5l9 9L46 23" fill="none" stroke={light ? '#1d4ed8' : '#fff'} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>
        Serviço <b>Feito</b>
      </span>
    </span>
  );
}

function Header() {
  const { user, logout } = useAuth();
  const { path, navigate } = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);

  return (
    <header className="header">
      <div className="container header-inner">
        <Link to="/" aria-label="Serviço Feito — página inicial">
          <Logo />
        </Link>
        <button className="menu-btn" aria-label="Abrir menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span />
          <span />
          <span />
        </button>
        <nav className={`nav${open ? ' nav-open' : ''}`} aria-label="Principal">
          <Link to="/buscar" className={path === '/buscar' ? 'active' : ''}>
            Buscar profissionais
          </Link>
          {!user && (
            <>
              <Link to="/cadastro/profissional">Sou profissional</Link>
              <Link to="/entrar" className="btn btn-ghost btn-sm">
                Entrar
              </Link>
              <Link to="/cadastro" className="btn btn-primary btn-sm">
                Criar conta
              </Link>
            </>
          )}
          {user && (
            <>
              <Link to={homeFor(user)} className="nav-user">
                <Avatar name={user.name} url={user.avatarUrl} size={30} />
                <span>
                  {user.role === 'ADMIN' ? 'Painel' : user.role === 'PROFESSIONAL' ? 'Área do profissional' : 'Minha conta'}
                </span>
              </Link>
              <button
                className="btn btn-ghost btn-sm"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
              >
                Sair
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div>
          <Logo light />
          <p className="footer-slogan">Encontre. Contrate. Avalie.</p>
          <p className="muted-light">Conectando clientes a profissionais de serviços em todo o Brasil.</p>
        </div>
        <div>
          <h4>Para clientes</h4>
          <Link to="/buscar">Buscar profissionais</Link>
          <Link to="/cadastro/cliente">Criar conta</Link>
        </div>
        <div>
          <h4>Para profissionais</h4>
          <Link to="/cadastro/profissional">Anunciar meus serviços</Link>
          <Link to="/entrar">Entrar</Link>
        </div>
        <div>
          <h4>Institucional</h4>
          <Link to="/termos">Termos de uso</Link>
          <Link to="/privacidade">Privacidade (LGPD)</Link>
        </div>
      </div>
      <div className="container footer-bottom">© {new Date().getFullYear()} Serviço Feito. Todos os direitos reservados.</div>
    </footer>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>
      <Header />
      <main id="conteudo">{children}</main>
      <Footer />
    </>
  );
}
