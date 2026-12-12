import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import {
  ApiError,
  apiFetch,
  twoFaSetupResponseSchema,
  type NotificationPreferencesResponse,
} from '@serena/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
} from '@serena/ui';
import { useAuth } from '../auth';
import { useExperience } from '../experience/settings';
import {
  changePassword,
  fetchMyPatientProfile,
  fetchNotificationPreferences,
  resendEmailVerification,
  updateNotificationPreferences,
} from '../api';

type TwoFaSetup = { secret: string; otpauthUrl: string };

export function ProfileScreen() {
  const { user, reload } = useAuth();
  const experience = useExperience();

  const profile = useQuery({ queryKey: ['my-patient-profile'], queryFn: fetchMyPatientProfile });
  const resend = useMutation({
    mutationFn: () => resendEmailVerification(user?.email ?? ''),
    onSuccess: () => void reload(),
  });

  // --- preferências de notificação (F5.1, D-12: só lembretes são desativáveis) ---
  const queryClient = useQueryClient();
  const prefs = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: fetchNotificationPreferences,
  });
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const savePrefs = useMutation({
    mutationFn: (remindersEnabled: boolean) => updateNotificationPreferences(remindersEnabled),
    // Otimista: o toggle responde na hora; o servidor confirma (ou desfaz) em seguida.
    onMutate: async (remindersEnabled) => {
      await queryClient.cancelQueries({ queryKey: ['notification-preferences'] });
      const previous = queryClient.getQueryData<NotificationPreferencesResponse>([
        'notification-preferences',
      ]);
      queryClient.setQueryData<NotificationPreferencesResponse>(['notification-preferences'], {
        preferences: {
          patientId: previous?.preferences.patientId ?? '',
          remindersEnabled,
        },
      });
      return { previous };
    },
    onError: (err, _remindersEnabled, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['notification-preferences'], context.previous);
      }
      setPrefsError(
        err instanceof ApiError ? err.message : 'Não foi possível salvar a preferência.',
      );
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['notification-preferences'] }),
  });

  // --- troca de senha ---
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMessage, setPwMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );
  const changePw = useMutation({
    mutationFn: () => changePassword(currentPassword, newPassword),
    onSuccess: () => {
      setPwMessage({ tone: 'success', text: 'Senha alterada com sucesso.' });
      setCurrentPassword('');
      setNewPassword('');
    },
    onError: (err) =>
      setPwMessage({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Não foi possível alterar a senha.',
      }),
  });

  // --- 2FA ---
  const [totpCode, setTotpCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [twoFaError, setTwoFaError] = useState<string | null>(null);

  const startSetup = useMutation({
    mutationFn: async (): Promise<TwoFaSetup> =>
      twoFaSetupResponseSchema.parse(await apiFetch('/v1/auth/2fa/setup', { method: 'POST' })),
  });

  const activate = useMutation({
    mutationFn: async (code: string): Promise<{ recoveryCodes: string[] }> =>
      apiFetch('/v1/auth/2fa/activate', { method: 'POST', body: { code } }),
    onSuccess: (data) => {
      setRecoveryCodes(data.recoveryCodes);
      setTotpCode('');
      void reload();
    },
    onError: (err) =>
      setTwoFaError(err instanceof ApiError ? err.message : 'Código inválido — tente novamente.'),
  });

  const disable = useMutation({
    mutationFn: () =>
      apiFetch('/v1/auth/2fa/disable', {
        method: 'POST',
        body: { password: disablePassword, code: disableCode },
      }),
    onSuccess: () => {
      setDisablePassword('');
      setDisableCode('');
      void reload();
    },
    onError: (err) =>
      setTwoFaError(err instanceof ApiError ? err.message : 'Não foi possível desativar o 2FA.'),
  });

  const newCodes = useMutation({
    mutationFn: (password: string): Promise<{ recoveryCodes: string[] }> =>
      apiFetch('/v1/auth/2fa/recovery-codes', { method: 'POST', body: { password } }),
    onSuccess: (data) => setRecoveryCodes(data.recoveryCodes),
    onError: (err) => setTwoFaError(err instanceof ApiError ? err.message : 'Senha incorreta.'),
  });

  function submitPasswordChange(e: FormEvent) {
    e.preventDefault();
    setPwMessage(null);
    changePw.mutate();
  }

  if (!user) return null;

  return (
    <div className="flex flex-col gap-4 pt-4">
      <h1 className="font-brand text-2xl font-semibold text-ink">Meu perfil</h1>

      <Card>
        <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Conta</p>
        <p className="mt-1 text-base font-bold text-ink">{user.name}</p>
        <p className="text-sm text-ink-muted">{user.email}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {user.emailVerifiedAt ? (
            <Badge tone="green">E-mail verificado</Badge>
          ) : (
            <>
              <Badge tone="orange">E-mail não verificado</Badge>
              <Button
                size="sm"
                variant="ghost"
                loading={resend.isPending}
                onClick={() => resend.mutate()}
              >
                Reenviar link
              </Button>
            </>
          )}
        </div>
        {resend.isSuccess ? (
          <Alert tone="info" className="mt-3">
            Se o e-mail estiver cadastrado, o link foi reenviado.
          </Alert>
        ) : null}
      </Card>

      <Card>
        <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Cadastro clínico</p>
        {profile.data ? (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-ink-muted">Nome</dt>
            <dd className="font-semibold text-ink">{profile.data.fullName}</dd>
            <dt className="text-ink-muted">Telefone</dt>
            <dd className="text-ink">{profile.data.phone ?? '—'}</dd>
            <dt className="text-ink-muted">CPF</dt>
            <dd className="text-ink">{profile.data.cpfMasked ?? '—'}</dd>
            <dt className="text-ink-muted">Status</dt>
            <dd>
              <Badge tone={profile.data.status === 'ACTIVE' ? 'green' : 'neutral'}>
                {profile.data.status === 'ACTIVE' ? 'Ativo' : 'Inativo'}
              </Badge>
            </dd>
          </dl>
        ) : (
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-sm text-ink-muted">Complete seu cadastro para agendar sessões.</p>
            <Link to="/completar-cadastro" className="text-sm font-bold text-primary underline">
              Completar
            </Link>
          </div>
        )}
      </Card>

      <Card>
        <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Notificações</p>
        <label htmlFor="reminders-enabled" className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm">
            <span className="font-semibold text-ink">Lembretes de sessão</span>
            <span className="block text-ink-muted">Um e-mail antes de cada sessão agendada.</span>
          </span>
          <input
            id="reminders-enabled"
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-primary"
            checked={prefs.data?.preferences.remindersEnabled ?? true}
            disabled={!prefs.data || savePrefs.isPending}
            onChange={(e) => savePrefs.mutate(e.target.checked)}
          />
        </label>
        <p className="mt-2 text-xs text-ink-muted">
          Mensagens importantes — confirmações, pagamentos e prazos — são sempre enviadas.
        </p>
        {prefsError ? (
          <Alert tone="error" className="mt-3">
            {prefsError}
          </Alert>
        ) : null}
      </Card>

      {/* Experiência Serena (plano de experiência §8): animações, sons e tátil
          são OPCIONAIS e configuráveis — o padrão é calmo (sons/tátil desligados). */}
      <Card>
        <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Experiência</p>
        <label htmlFor="exp-animations" className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm">
            <span className="font-semibold text-ink">Animações</span>
            <span className="block text-ink-muted">
              Fundo líquido, transições e o jardim em movimento.
            </span>
          </span>
          <input
            id="exp-animations"
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-primary"
            checked={experience.settings.animations}
            onChange={(e) => experience.update({ animations: e.target.checked })}
          />
        </label>
        <label htmlFor="exp-sounds" className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm">
            <span className="font-semibold text-ink">Sons suaves</span>
            <span className="block text-ink-muted">Toques curtos e discretos nas interações.</span>
          </span>
          <input
            id="exp-sounds"
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-primary"
            checked={experience.settings.sounds}
            onChange={(e) => experience.update({ sounds: e.target.checked })}
          />
        </label>
        <label htmlFor="exp-haptics" className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm">
            <span className="font-semibold text-ink">Feedback tátil</span>
            <span className="block text-ink-muted">Vibração leve (onde o aparelho suportar).</span>
          </span>
          <input
            id="exp-haptics"
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-primary"
            checked={experience.settings.haptics}
            onChange={(e) => experience.update({ haptics: e.target.checked })}
          />
        </label>
        {experience.systemReducedMotion ? (
          <p className="mt-3 rounded-2xl bg-lavender-soft/60 p-3 text-xs leading-relaxed text-ink/75">
            Seu sistema está configurado para reduzir movimento — as animações seguem essa escolha
            mesmo ligadas aqui.
          </p>
        ) : null}
      </Card>

      <Card>
        <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Segurança</p>
        <form onSubmit={submitPasswordChange} className="mt-3 flex flex-col gap-3" noValidate>
          {pwMessage ? <Alert tone={pwMessage.tone}>{pwMessage.text}</Alert> : null}
          <Field label="Senha atual">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            )}
          </Field>
          <Field label="Nova senha">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" loading={changePw.isPending} className="self-start">
            Trocar senha
          </Button>
        </form>
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
              Verificação em dois fatores
            </p>
            <p className="mt-1 text-sm text-ink-muted">
              {user.twoFactorEnabled
                ? 'Sua conta exige um código do autenticador a cada login.'
                : 'Proteja sua conta com um código de 6 dígitos.'}
            </p>
          </div>
          <Badge tone={user.twoFactorEnabled ? 'green' : 'neutral'}>
            {user.twoFactorEnabled ? 'Ativo' : 'Inativo'}
          </Badge>
        </div>

        {twoFaError ? (
          <Alert tone="error" className="mt-3">
            {twoFaError}
          </Alert>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          {!user.twoFactorEnabled ? (
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  onClick={() => {
                    setRecoveryCodes(null);
                    setTwoFaError(null);
                    startSetup.mutate();
                  }}
                >
                  Ativar 2FA
                </Button>
              </DialogTrigger>
              <DialogContent title="Ativar verificação em dois fatores">
                {startSetup.isPending || !startSetup.data ? (
                  <p className="text-sm text-ink-muted">Gerando segredo…</p>
                ) : recoveryCodes ? (
                  <div className="flex flex-col gap-4">
                    <Alert tone="success">
                      2FA ativado! Guarde os códigos de recuperação — cada um serve uma vez.
                    </Alert>
                    <ul className="grid grid-cols-2 gap-2 rounded-2xl bg-surface p-4 font-mono text-sm text-ink">
                      {recoveryCodes.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-4">
                    <div className="rounded-2xl bg-white p-3 shadow-soft">
                      <QRCodeSVG value={startSetup.data.otpauthUrl} size={160} />
                    </div>
                    <p className="text-center text-sm text-ink-muted">
                      Escaneie com seu aplicativo autenticador ou digite o segredo:
                      <br />
                      <code className="font-mono font-bold text-ink">{startSetup.data.secret}</code>
                    </p>
                    <Field label="Código gerado pelo aplicativo">
                      {(id) => (
                        <Input
                          id={id}
                          inputMode="numeric"
                          maxLength={6}
                          value={totpCode}
                          onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                        />
                      )}
                    </Field>
                    <Button
                      className="w-full"
                      loading={activate.isPending}
                      disabled={totpCode.length !== 6}
                      onClick={() => activate.mutate(totpCode)}
                    >
                      Confirmar e ativar
                    </Button>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          ) : (
            <>
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setTwoFaError(null);
                      setDisablePassword('');
                      setDisableCode('');
                    }}
                  >
                    Desativar 2FA
                  </Button>
                </DialogTrigger>
                <DialogContent title="Desativar verificação em dois fatores">
                  <div className="flex flex-col gap-4">
                    <Field label="Senha">
                      {(id) => (
                        <Input
                          id={id}
                          type="password"
                          value={disablePassword}
                          onChange={(e) => setDisablePassword(e.target.value)}
                        />
                      )}
                    </Field>
                    <Field label="Código do autenticador">
                      {(id) => (
                        <Input
                          id={id}
                          inputMode="numeric"
                          maxLength={6}
                          value={disableCode}
                          onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
                        />
                      )}
                    </Field>
                    <Button
                      variant="danger"
                      loading={disable.isPending}
                      onClick={() => disable.mutate()}
                    >
                      Desativar
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setTwoFaError(null);
                      setRecoveryCodes(null);
                    }}
                  >
                    Novos códigos de recuperação
                  </Button>
                </DialogTrigger>
                <DialogContent title="Novos códigos de recuperação">
                  {recoveryCodes ? (
                    <ul className="grid grid-cols-2 gap-2 rounded-2xl bg-surface p-4 font-mono text-sm text-ink">
                      {recoveryCodes.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="flex flex-col gap-4">
                      <p className="text-sm text-ink-muted">
                        Confirme sua senha para gerar um novo lote (os antigos são cancelados).
                      </p>
                      <Field label="Senha">
                        {(id) => (
                          <Input
                            id={id}
                            type="password"
                            value={disablePassword}
                            onChange={(e) => setDisablePassword(e.target.value)}
                          />
                        )}
                      </Field>
                      <Button
                        loading={newCodes.isPending}
                        onClick={() => newCodes.mutate(disablePassword)}
                      >
                        Gerar códigos
                      </Button>
                    </div>
                  )}
                </DialogContent>
              </Dialog>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
