import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { Mail } from 'lucide-react';
import { Alert, Button, Field, Input, Logo } from '@serena/ui';
import { forgotPassword } from '../api';

/** Resposta SEMPRE neutra (ADR-0005 §6) — a UI não revela se o e-mail existe. */
export function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await forgotPassword(email);
      setSent(true);
    } catch {
      setError('Não foi possível enviar agora. Tente novamente em instantes.');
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
        <h1 className="text-xl font-bold text-ink">Esqueci minha senha</h1>
        {sent ? (
          <>
            <p className="mt-2 text-sm text-ink-muted">
              Se <strong>{email}</strong> estiver cadastrado, você receberá um link para redefinir a
              senha.
            </p>
            <Link
              to="/entrar"
              className="mt-5 inline-block text-sm font-bold text-primary underline"
            >
              Voltar para o login
            </Link>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Field label="E-mail cadastrado">
              {(id) => (
                <Input
                  id={id}
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="seu@email.com"
                  icon={<Mail className="size-4" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" size="lg" loading={busy} className="w-full">
              Enviar link
            </Button>
            <p className="text-center text-sm text-ink-muted">
              Lembrou a senha?{' '}
              <Link to="/entrar" className="font-bold text-primary underline">
                Entrar
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
