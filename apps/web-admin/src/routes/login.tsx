import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { KeyRound, Mail } from 'lucide-react';
import { ApiError } from '@serena/contracts';
import { Alert, Button, Field, Input, Logo } from '@serena/ui';
import { useAuth } from '../auth';
import { completeInitialChange, completeTwoFa, postLogin } from '../api';

/** Login do painel — 3 desfechos do backend: sessão, 2FA (F1.3) ou troca forçada (F1.4). */
export function LoginScreen() {
  const navigate = useNavigate();
  const { setUser, reload } = useAuth();

  const [step, setStep] = useState<'credentials' | 'totp' | 'initial-change'>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [challenge, setChallenge] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitCredentials(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await postLogin(email, password);
      if ('user' in result) {
        setUser(result.user);
        await reload();
        void navigate({ to: '/agenda', replace: true });
      } else if ('twoFactorRequired' in result) {
        setChallenge(result.challengeToken);
        setStep('totp');
      } else {
        setChallenge(result.changeToken);
        setStep('initial-change');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível entrar agora.');
    } finally {
      setBusy(false);
    }
  }

  async function submitTotp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await completeTwoFa(challenge, code);
      setUser(user);
      await reload();
      void navigate({ to: '/agenda', replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Código inválido ou expirado.');
    } finally {
      setBusy(false);
    }
  }

  async function submitInitialChange(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await completeInitialChange(challenge, newPassword);
      setUser(user);
      await reload();
      void navigate({ to: '/agenda', replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível trocar a senha.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-surface px-6 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Logo size="lg" />
          <p className="font-brand text-lg text-ink-muted">Painel da Psicóloga</p>
        </div>

        <div className="rounded-card bg-card p-8 shadow-soft">
          {step === 'credentials' ? (
            <form onSubmit={submitCredentials} className="flex flex-col gap-4" noValidate>
              <h1 className="text-xl font-bold text-ink">Entrar</h1>
              {error ? <Alert tone="error">{error}</Alert> : null}
              <Field label="E-mail">
                {(id) => (
                  <Input
                    id={id}
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="sua@clinica.com"
                    icon={<Mail className="size-4" />}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Senha">
                {(id) => (
                  <Input
                    id={id}
                    type="password"
                    required
                    autoComplete="current-password"
                    icon={<KeyRound className="size-4" />}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                )}
              </Field>
              <Button type="submit" size="lg" loading={busy} className="w-full">
                Entrar
              </Button>
              <Link to="/entrar" className="self-center text-sm font-bold text-primary underline">
                Esqueci minha senha
              </Link>
            </form>
          ) : step === 'totp' ? (
            <form onSubmit={submitTotp} className="flex flex-col gap-4" noValidate>
              <h1 className="text-xl font-bold text-ink">Verificação em dois fatores</h1>
              <p className="text-sm text-ink-muted">
                Digite o código de 6 dígitos do seu aplicativo autenticador.
              </p>
              {error ? <Alert tone="error">{error}</Alert> : null}
              <Field label="Código">
                {(id) => (
                  <Input
                    id={id}
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="one-time-code"
                    required
                    placeholder="000000"
                    className="text-center text-lg tracking-[0.5em]"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  />
                )}
              </Field>
              <Button type="submit" size="lg" loading={busy} className="w-full">
                Verificar
              </Button>
            </form>
          ) : (
            <form onSubmit={submitInitialChange} className="flex flex-col gap-4" noValidate>
              <h1 className="text-xl font-bold text-ink">Defina sua nova senha</h1>
              <p className="text-sm text-ink-muted">
                Por segurança, troque a senha provisória no primeiro acesso.
              </p>
              {error ? <Alert tone="error">{error}</Alert> : null}
              <Field label="Nova senha" hint="Mínimo 8 caracteres, com números e símbolos.">
                {(id) => (
                  <Input
                    id={id}
                    type="password"
                    autoComplete="new-password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                )}
              </Field>
              <Button type="submit" size="lg" loading={busy} className="w-full">
                Salvar e continuar
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
