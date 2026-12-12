import { useEffect, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, Logo } from '@serena/ui';
import { verifyEmail } from '../api';

/** Consome o token de verificação (F1.2) — chega via ?token= no link do e-mail. */
export function VerifyEmailScreen() {
  const navigate = useNavigate();
  // Estado inicial DERIVADO do token (sem setState síncrono em efeito).
  const [state, setState] = useState<'working' | 'ok' | 'error'>(() =>
    new URLSearchParams(window.location.search).has('token') ? 'working' : 'error',
  );

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) return;
    verifyEmail(token)
      .then(() => setState('ok'))
      .catch(() => setState('error'));
  }, []);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-6 px-6 py-10 text-center">
      <div className="flex justify-center">
        <Logo size="lg" />
      </div>
      <div className="rounded-card bg-glass-strong p-6 ring-glass shadow-lift">
        {state === 'working' ? (
          <p className="text-sm text-ink-muted">Verificando seu e-mail…</p>
        ) : null}
        {state === 'ok' ? (
          <>
            <h1 className="text-xl font-bold text-primary">E-mail verificado!</h1>
            <p className="mt-2 text-sm text-ink-muted">Sua conta está pronta para uso.</p>
            <Button
              className="mt-5 w-full"
              size="lg"
              onClick={() => void navigate({ to: '/entrar', replace: true })}
            >
              Entrar
            </Button>
          </>
        ) : null}
        {state === 'error' ? (
          <>
            <h1 className="text-xl font-bold text-ink">Link inválido ou expirado</h1>
            <p className="mt-2 text-sm text-ink-muted">
              Peça um novo link na tela de login ou no seu perfil.
            </p>
            <Alert tone="error" className="mt-4">
              Não foi possível verificar o e-mail com este link.
            </Alert>
            <Link
              to="/entrar"
              className="mt-5 inline-block text-sm font-bold text-primary underline"
            >
              Voltar para o login
            </Link>
          </>
        ) : null}
      </div>
    </div>
  );
}
