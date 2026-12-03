import { Layout } from './components/Layout';
import { EmptyState } from './components/ui';
import { AuthProvider, RequireAuth } from './lib/auth';
import { useDocumentTitle } from './lib/hooks';
import { Link, matchPath, RouterProvider, useRouter } from './lib/router';
import AdminProfessionals from './pages/AdminProfessionals';
import { BookingDetailPage, HirePage } from './pages/Bookings';
import { ForgotPasswordPage, LoginPage, RegisterChoicePage, ResetPasswordPage } from './pages/AuthPages';
import CustomerArea from './pages/CustomerArea';
import Home from './pages/Home';
import { PrivacyPage, TermsPage } from './pages/Legal';
import ProfessionalArea from './pages/ProfessionalArea';
import ProfessionalProfile from './pages/ProfessionalProfile';
import { RegisterCustomerPage, RegisterProfessionalPage } from './pages/Register';
import Search from './pages/Search';

function NotFound() {
  useDocumentTitle('Página não encontrada');
  return (
    <div className="container narrow section">
      <EmptyState title="Página não encontrada" action={<Link to="/" className="btn btn-primary">Ir para o início</Link>}>
        O endereço pode ter mudado ou não existe.
      </EmptyState>
    </div>
  );
}

function Routes() {
  const { path } = useRouter();
  const p = path.replace(/\/+$/, '') || '/';

  switch (p) {
    case '/':
      return <Home />;
    case '/buscar':
      return <Search />;
    case '/entrar':
      return <LoginPage />;
    case '/cadastro':
      return <RegisterChoicePage />;
    case '/cadastro/cliente':
      return <RegisterCustomerPage />;
    case '/cadastro/profissional':
      return <RegisterProfessionalPage />;
    case '/esqueci-senha':
      return <ForgotPasswordPage />;
    case '/redefinir-senha':
      return <ResetPasswordPage />;
    case '/termos':
      return <TermsPage />;
    case '/privacidade':
      return <PrivacyPage />;
    case '/area-profissional':
      return (
        <RequireAuth roles={['PROFESSIONAL']}>
          <ProfessionalArea />
        </RequireAuth>
      );
    case '/minha-conta':
      return (
        <RequireAuth roles={['CUSTOMER']}>
          <CustomerArea />
        </RequireAuth>
      );
    case '/admin':
      return (
        <RequireAuth roles={['ADMIN']}>
          <AdminProfessionals />
        </RequireAuth>
      );
  }

  const hire = matchPath('/contratar/:slug', p);
  if (hire) {
    return (
      <RequireAuth>
        <HirePage key={hire.slug} slug={hire.slug} />
      </RequireAuth>
    );
  }
  const booking = matchPath('/contratacoes/:id', p);
  if (booking) {
    return (
      <RequireAuth>
        <BookingDetailPage key={booking.id} id={booking.id} />
      </RequireAuth>
    );
  }

  const profile = matchPath('/profissional/:slug', p);
  if (profile) return <ProfessionalProfile key={profile.slug} slug={profile.slug} />;

  return <NotFound />;
}

export default function App() {
  return (
    <RouterProvider>
      <AuthProvider>
        <Layout>
          <Routes />
        </Layout>
      </AuthProvider>
    </RouterProvider>
  );
}
