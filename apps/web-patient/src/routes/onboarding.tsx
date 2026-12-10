import { useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ApiError } from '@serena/contracts';
import { Alert, Button, Field, Input } from '@serena/ui';
import { createPatientProfile, fetchMyPatientProfile } from '../api';
import { useAuth } from '../auth';

/**
 * Onboarding do paciente (F1.5): a conta existe (identity) mas o cadastro clínico
 * ainda não — `POST /v1/patients` completa. O auto-cadastro "claima" o vínculo.
 */
export function OnboardingScreen() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const profile = useQuery({ queryKey: ['my-patient-profile'], queryFn: fetchMyPatientProfile });

  const [fullName, setFullName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState('');
  const [cpf, setCpf] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: createPatientProfile,
    onSuccess: () => void navigate({ to: '/', replace: true }),
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : 'Não foi possível concluir o cadastro.'),
  });

  if (profile.isLoading) {
    return <p className="pt-8 text-center text-sm text-ink-muted">Verificando cadastro…</p>;
  }

  if (profile.data) {
    void navigate({ to: '/', replace: true });
    return null;
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    create.mutate({
      fullName,
      email,
      phone: phone.trim() || undefined,
      cpf: cpf.trim() || undefined,
      birthDate: birthDate || undefined,
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pt-4" noValidate>
      <div>
        <h1 className="font-brand text-2xl font-semibold text-ink">Complete seu cadastro</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Só falta o vínculo com a clínica para agendar suas sessões.
        </p>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field label="Nome completo">
        {(id) => (
          <Input id={id} required value={fullName} onChange={(e) => setFullName(e.target.value)} />
        )}
      </Field>
      <Field label="E-mail">
        {(id) => (
          <Input
            id={id}
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Field label="Telefone (opcional)">
        {(id) => (
          <Input
            id={id}
            placeholder="(11) 98765-4321"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        )}
      </Field>
      <Field label="CPF (opcional)" hint="Cifrado em repouso — visível apenas para a psicóloga.">
        {(id) => (
          <Input
            id={id}
            placeholder="000.000.000-00"
            maxLength={14}
            value={cpf}
            onChange={(e) => setCpf(e.target.value)}
          />
        )}
      </Field>
      <Field label="Data de nascimento (opcional)">
        {(id) => (
          <Input
            id={id}
            type="date"
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" size="lg" loading={create.isPending} className="w-full">
        Concluir cadastro
      </Button>
    </form>
  );
}
