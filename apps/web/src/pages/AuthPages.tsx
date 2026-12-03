import { useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, InputField, PasswordField } from '../components/ui';
import { api } from '../lib/api';
import { homeFor, useAuth } from '../lib/auth';
import { isStrongPassword, isValidEmail } from '../lib/format';
import { useDocumentTitle } from '../lib/hooks';
import { Link, Redirect, useRouter } from '../lib/router';

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-card card">
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

/** Aceita só caminhos internos no parâmetro ?next= (evita redirecionamento para outro site). */
function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export function LoginPage() {
  useDocumentTitle('Entrar');
  const { login, user } = useAuth();
  const { query, navigate } = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const next = safeNext(query.get('next'));

  if (user && !loading) return <Redirect to={next ?? homeFor(user)} />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email) || !password) return setError('Informe e-mail e senha.');
    setLoading(true);
    setError(null);
    try {
      const me = await login(email.trim().toLowerCase(), password);
      navigate(next ?? homeFor(me), { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Entrar" subtitle="Acesse sua conta do Serviço Feito.">
      <form onSubmit={submit} className="stack" noValidate>
        {query.get('reset') === '1' && <Alert kind="success">Senha redefinida. Entre com a nova senha.</Alert>}
        {next?.startsWith('/contratar/') && (
          <Alert kind="info" title="Entre para contratar">
            Já tem conta? Entre abaixo. É a primeira vez? <Link to={`/cadastro/cliente?next=${encodeURIComponent(next)}`}>Crie sua conta de cliente</Link> — leva menos de um minuto.
          </Alert>
        )}
        {error && <Alert kind="error">{error}</Alert>}
        <InputField label="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label="Senha" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Link to="/esqueci-senha" className="small">
          Esqueci minha senha
        </Link>
        <Button type="submit" size="lg" block loading={loading}>
          Entrar
        </Button>
        <p className="center small">
          Ainda não tem conta? <Link to={next ? `/cadastro/cliente?next=${encodeURIComponent(next)}` : '/cadastro'}>Cadastre-se</Link>
        </p>
      </form>
    </AuthCard>
  );
}

export function RegisterChoicePage() {
  useDocumentTitle('Criar conta');
  return (
    <div className="container narrow section">
      <h1 className="center">Como você quer usar o Serviço Feito?</h1>
      <div className="choice-grid">
        <Link to="/cadastro/cliente" className="choice card">
          <span className="choice-icon" aria-hidden>
            🔎
          </span>
          <h2>Quero contratar</h2>
          <p>Encontre profissionais, peça orçamentos, contrate e avalie.</p>
          <span className="btn btn-primary">Criar conta de cliente</span>
        </Link>
        <Link to="/cadastro/profissional" className="choice card">
          <span className="choice-icon" aria-hidden>
            🧰
          </span>
          <h2>Quero oferecer serviços</h2>
          <p>Crie seu perfil profissional, mostre seus trabalhos e receba pedidos.</p>
          <span className="btn btn-secondary">Criar perfil profissional</span>
        </Link>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  useDocumentTitle('Recuperar senha');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) return setError('Informe um e-mail válido.');
    setLoading(true);
    setError(null);
    try {
      const r = await api.post<{ message: string }>('/auth/forgot-password', { email: email.trim().toLowerCase() }, false);
      setSent(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Recuperar senha" subtitle="Enviaremos um link para você criar uma nova senha.">
      {sent ? (
        <div className="stack">
          <Alert kind="success">{sent}</Alert>
          <p className="small muted">Não recebeu? Verifique a caixa de spam. O link vale por 30 minutos.</p>
          <Link to="/entrar" className="btn btn-secondary btn-block">
            Voltar para o login
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="stack" noValidate>
          {error && <Alert kind="error">{error}</Alert>}
          <InputField label="E-mail da conta" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" size="lg" block loading={loading}>
            Enviar link
          </Button>
          <Link to="/entrar" className="small center">
            Voltar para o login
          </Link>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  useDocumentTitle('Nova senha');
  const { query, navigate } = useRouter();
  const token = query.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(password)) return setError('A senha deve ter pelo menos 8 caracteres, com letras e números.');
    if (password !== confirm) return setError('As senhas não conferem.');
    setLoading(true);
    setError(null);
    try {
      await api.post('/auth/reset-password', { token, password }, false);
      navigate('/entrar?reset=1', { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <AuthCard title="Link inválido">
        <Alert kind="error">Este link de redefinição está incompleto.</Alert>
        <Link to="/esqueci-senha" className="btn btn-primary btn-block">
          Pedir um novo link
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Criar nova senha">
      <form onSubmit={submit} className="stack" noValidate>
        {error && <Alert kind="error">{error}</Alert>}
        <PasswordField label="Nova senha" autoComplete="new-password" hint="Mínimo de 8 caracteres, com letras e números." value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordField label="Confirme a nova senha" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button type="submit" size="lg" block loading={loading}>
          Salvar nova senha
        </Button>
      </form>
    </AuthCard>
  );
}
