import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, Field, Input, Logo } from '@serena/ui';
import { resetPassword } from '../api';

/** Consome o token do e-mail de recuperação (?token=) e define a nova senha. */
export function ResetPasswordScreen() {
  const navigate = useNavigate();
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setError('Link inválido — solicite um novo em "Esqueci minha senha".');
      return;
    }
    setBusy(true);
    try {
      await resetPassword(token, newPassword);
      setDone(true);
    } catch {
      setError('O link expirou ou a senha não atende à política. Solicite um novo link.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-6 px-6 py-10">
      <div className="flex justify-center">
        <Logo size="lg" />
      </div>
      <div className="rounded-card bg-glass-strong p-6 ring-glass shadow-lift">
        {done ? (
          <>
            <h1 className="text-xl font-bold text-primary">Senha redefinida!</h1>
            <p className="mt-2 text-sm text-ink-muted">Use a nova senha para entrar.</p>
            <Button
              className="mt-5 w-full"
              size="lg"
              onClick={() => void navigate({ to: '/entrar', replace: true })}
            >
              Entrar
            </Button>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <h1 className="text-xl font-bold text-ink">Redefinir senha</h1>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Field label="Nova senha" hint="Mínimo 8 caracteres, com números e símbolos.">
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" size="lg" loading={busy} className="w-full">
              Salvar nova senha
            </Button>
            <p className="text-center text-sm text-ink-muted">
              <Link to="/esqueci-senha" className="font-bold text-primary underline">
                Solicitar novo link
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
