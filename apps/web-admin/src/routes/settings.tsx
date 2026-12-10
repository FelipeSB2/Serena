import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { ApiError, apiFetch, twoFaSetupResponseSchema } from '@serena/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardTitle,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
} from '@serena/ui';
import { useAuth } from '../auth';
import { fetchMyProfessional, updateMyProfessional } from '../api';

/** Configurações: perfil profissional real (F1.4) + 2FA (F1.3). */
export function SettingsScreen() {
  const { user, reload } = useAuth();
  const queryClient = useQueryClient();
  const professional = useQuery({
    queryKey: ['professional'],
    queryFn: fetchMyProfessional,
  });

  const [displayName, setDisplayName] = useState('');
  const [registryCode, setRegistryCode] = useState('');
  const [started, setStarted] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );

  const save = useMutation({
    mutationFn: () =>
      updateMyProfessional({
        displayName: displayName || undefined,
        registryCode: registryCode.trim() || null,
        version: professional.data?.version ?? 0,
      }),
    onSuccess: () => {
      setProfileMsg({ tone: 'success', text: 'Perfil atualizado.' });
      setStarted(false);
      queryClient.invalidateQueries({ queryKey: ['professional'] });
    },
    onError: (err) =>
      setProfileMsg({
        tone: 'error',
        text:
          err instanceof ApiError
            ? err.message
            : 'Não foi possível salvar (conflito de versão? recarregue e tente de novo).',
      }),
  });

  // --- 2FA (mesma mecânica do portal do paciente) ---
  const [totpCode, setTotpCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [twoFaError, setTwoFaError] = useState<string | null>(null);

  const startSetup = useMutation({
    mutationFn: async () =>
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

  function submitProfile(e: FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    save.mutate();
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <h1 className="font-brand text-3xl font-semibold text-ink">Configurações</h1>

      {profileMsg ? <Alert tone={profileMsg.tone}>{profileMsg.text}</Alert> : null}

      <Card>
        <CardTitle>Perfil profissional</CardTitle>
        {professional.isLoading || !professional.data ? (
          <p className="mt-2 text-sm text-ink-muted">Carregando…</p>
        ) : (
          <form onSubmit={submitProfile} className="mt-4 flex flex-col gap-4" noValidate>
            <Field label="Nome de exibição">
              {(id) => (
                <Input
                  id={id}
                  value={started ? displayName : professional.data!.displayName}
                  onChange={(e) => {
                    setStarted(true);
                    setDisplayName(e.target.value);
                  }}
                />
              )}
            </Field>
            <Field label="Registro (CRP)" hint="Ex.: CRP 06/12345">
              {(id) => (
                <Input
                  id={id}
                  value={started ? registryCode : (professional.data!.registryCode ?? '')}
                  onChange={(e) => {
                    setStarted(true);
                    setRegistryCode(e.target.value);
                  }}
                />
              )}
            </Field>
            <div className="flex items-center justify-between rounded-2xl bg-surface px-4 py-3 text-sm">
              <span className="text-ink-muted">Fuso de atendimento (D-14)</span>
              <span className="font-bold text-ink">{professional.data.timezone}</span>
            </div>
            <Button type="submit" loading={save.isPending} className="self-start">
              Salvar alterações
            </Button>
          </form>
        )}
      </Card>

      <Card>
        <CardTitle>Segurança da conta</CardTitle>
        <div className="mt-3 flex items-center justify-between gap-4">
          <p className="text-sm text-ink-muted">
            Verificação em dois fatores para o acesso ao painel.
          </p>
          <Badge tone={user?.twoFactorEnabled ? 'green' : 'neutral'}>
            {user?.twoFactorEnabled ? 'Ativo' : 'Inativo'}
          </Badge>
        </div>

        {twoFaError ? (
          <Alert tone="error" className="mt-3">
            {twoFaError}
          </Alert>
        ) : null}

        <div className="mt-4">
          {!user?.twoFactorEnabled ? (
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
                      Escaneie ou digite o segredo:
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
          )}
        </div>
      </Card>

      <Card>
        <CardTitle>Política de cancelamento e carência</CardTitle>
        <p className="mt-2 text-sm text-ink-muted">
          As regras de cancelamento/remarcação (módulo <code>cancellation-policy</code>) entram na
          Fase 3 — a UI apenas exibirá o resultado de <code>previewOutcome</code>, sem duplicar a
          regra.
        </p>
      </Card>
    </div>
  );
}
