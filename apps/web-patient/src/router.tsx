import { useEffect, type ReactNode } from 'react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  useNavigate,
} from '@tanstack/react-router';
import { AppShell } from './components/app-shell';
import { useAuth } from './auth';
import { LoginScreen } from './routes/login';
import { RegisterScreen } from './routes/register';
import { VerifyEmailScreen } from './routes/verify-email';
import { ForgotPasswordScreen } from './routes/forgot-password';
import { ResetPasswordScreen } from './routes/reset-password';
import { OnboardingScreen } from './routes/onboarding';
import { HomeScreen } from './routes/home';
import { ScheduleScreen } from './routes/schedule';
import { ConfirmedScreen } from './routes/confirmed';
import { HistoryScreen } from './routes/history';
import { PackagesScreen } from './routes/packages';
import { ProfileScreen } from './routes/profile';
import { ReflectionsScreen } from './routes/reflections';

function Redirect({ to }: { to: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    void navigate({ to, replace: true });
  }, [navigate, to]);
  return null;
}

/** Guarda de rota: sem sessão → /entrar (o shell cuida do estado de carga). */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Redirect to="/entrar" />;
  return <>{children}</>;
}

function RootLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/entrar',
  component: LoginScreen,
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/criar-conta',
  component: RegisterScreen,
});

const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verificar-email',
  component: VerifyEmailScreen,
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/esqueci-senha',
  component: ForgotPasswordScreen,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/redefinir-senha',
  component: ResetPasswordScreen,
});

const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/completar-cadastro',
  component: OnboardingScreen,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => (
    <RequireAuth>
      <HomeScreen />
    </RequireAuth>
  ),
});

const scheduleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agendar',
  component: () => (
    <RequireAuth>
      <ScheduleScreen />
    </RequireAuth>
  ),
});

const confirmedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agendamento-confirmado',
  validateSearch: (search: Record<string, unknown>): { when?: string } => ({
    when: typeof search.when === 'string' ? search.when : undefined,
  }),
  component: () => (
    <RequireAuth>
      <ConfirmedScreen />
    </RequireAuth>
  ),
});

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/historico',
  component: () => (
    <RequireAuth>
      <HistoryScreen />
    </RequireAuth>
  ),
});

const packagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pacotes',
  component: () => (
    <RequireAuth>
      <PackagesScreen />
    </RequireAuth>
  ),
});

const reflectionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reflexoes',
  component: () => (
    <RequireAuth>
      <ReflectionsScreen />
    </RequireAuth>
  ),
});

const profileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/perfil',
  component: () => (
    <RequireAuth>
      <ProfileScreen />
    </RequireAuth>
  ),
});

const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '*',
  component: () => (
    <div className="grid min-h-[60vh] place-items-center text-center">
      <div>
        <p className="font-brand text-2xl font-semibold text-ink">Página não encontrada</p>
        <Link to="/" className="mt-3 inline-block text-sm font-bold text-primary underline">
          Voltar para o início
        </Link>
      </div>
    </div>
  ),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  registerRoute,
  verifyEmailRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  onboardingRoute,
  scheduleRoute,
  confirmedRoute,
  historyRoute,
  packagesRoute,
  reflectionsRoute,
  profileRoute,
  notFoundRoute,
]);

/*
 * defaultViewTransition (plano de experiência §3 — morphing entre telas):
 * troca de rota encapsulada em document.startViewTransition; o CSS do design
 * system (::view-transition-*) aplica o “brotar” orgânico. Com animações
 * desligadas, html[data-anim="off"] zera a duração (troca instantânea).
 */
export const router = createRouter({
  routeTree,
  basepath: '/app',
  defaultViewTransition: true,
});
