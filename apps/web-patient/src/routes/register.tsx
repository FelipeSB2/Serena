import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Mail, KeyRound, UserRound } from 'lucide-react';
import { ApiError } from '@serena/contracts';
import { Alert, Button, Field, Input, Logo } from '@serena/ui';
import { postRegister } from '../api';

export function RegisterScreen() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await postRegister(name, email, password);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar a conta agora.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-6 px-6 py-10 text-center">
        <div className="flex justify-center">
          <Logo size="lg" />
        </div>
        <div className="rounded-card bg-glass-strong p-6 ring-glass shadow-lift">
          <h1 className="text-xl font-bold text-ink">Confira seu e-mail</h1>
          <p className="mt-2 text-sm text-ink-muted">
            Enviamos um link de verificação para <strong>{email}</strong>. Ele expira em breve —
            verifique também a caixa de spam.
          </p>
          <Button
            className="mt-5 w-full"
            size="lg"
            onClick={() => void navigate({ to: '/entrar', replace: true })}
          >
            Ir para o login
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-6 px-6 py-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <Logo size="lg" />
        <p className="font-brand text-lg text-ink-muted">Crie sua conta</p>
      </div>

      <form
        onSubmit={submit}
        className="flex flex-col gap-4 rounded-card bg-glass-strong p-6 ring-glass shadow-lift shadow-lift"
        noValidate
      >
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field label="Nome completo">
          {(id) => (
            <Input
              id={id}
              required
              autoComplete="name"
              placeholder="Maria Oliveira"
              icon={<UserRound className="size-4" />}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="E-mail">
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
        <Field label="Senha" hint="Mínimo 8 caracteres, com números e símbolos.">
          {(id) => (
            <Input
              id={id}
              type="password"
              required
              autoComplete="new-password"
              icon={<KeyRound className="size-4" />}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" size="lg" loading={busy} className="w-full">
          Criar conta
        </Button>
        <p className="text-center text-sm text-ink-muted">
          Já tem conta?{' '}
          <Link to="/entrar" className="font-bold text-primary underline">
            Entrar
          </Link>
        </p>
      </form>
    </div>
  );
}
