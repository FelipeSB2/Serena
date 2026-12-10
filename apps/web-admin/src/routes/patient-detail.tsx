import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { CalendarCheck2, Mail, Phone } from 'lucide-react';
import { ApiError, formatDateBR } from '@serena/contracts';
import { fixturePatientPackages } from '@serena/contracts';
import { Alert, Avatar, Badge, Button, Card, CardTitle, DemoBadge, Progress } from '@serena/ui';
import { getPatient, setPatientStatus } from '../api';

/** Referência "Detalhes do Paciente": perfil real (F1.5) + pacotes (demo, Fase 4). */
export function PatientDetailScreen() {
  const { id } = useParams({ from: '/pacientes/$id' });
  const queryClient = useQueryClient();

  const patient = useQuery({ queryKey: ['patient', id], queryFn: () => getPatient(id) });

  const status = useMutation({
    mutationFn: () =>
      setPatientStatus(
        id,
        patient.data?.status === 'ACTIVE' ? 'deactivate' : 'reactivate',
        patient.data?.version ?? 0,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['patient', id] }),
  });

  if (patient.isLoading) {
    return <p className="text-sm text-ink-muted">Carregando paciente…</p>;
  }

  if (patient.isError || !patient.data) {
    return (
      <Alert tone="error">
        Paciente não encontrado.{' '}
        <Link to="/pacientes" className="font-bold underline">
          Voltar para a lista
        </Link>
      </Alert>
    );
  }

  const p = patient.data;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex items-center justify-between">
        <Link to="/pacientes" className="text-sm font-bold text-primary">
          &lt; Pacientes
        </Link>
        <DemoBadge />
      </div>

      <Card className="flex items-center gap-5">
        <Avatar name={p.fullName} size="lg" />
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <h1 className="font-brand text-2xl font-semibold text-ink">{p.fullName}</h1>
            <Badge tone={p.status === 'ACTIVE' ? 'green' : 'neutral'}>
              {p.status === 'ACTIVE' ? 'Ativa' : 'Inativa'}
            </Badge>
          </div>
          <div className="mt-2 flex flex-col gap-1 text-sm text-ink-muted">
            <span className="flex items-center gap-2">
              <Mail className="size-4" aria-hidden="true" /> {p.email}
            </span>
            <span className="flex items-center gap-2">
              <Phone className="size-4" aria-hidden="true" /> {p.phone ?? '—'}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            CPF {p.cpfMasked ?? 'não informado'}
            {p.birthDate ? ` · Nascimento ${formatDateBR(p.birthDate)}` : ''}
          </p>
        </div>
      </Card>

      <Card>
        <CardTitle>Pacotes</CardTitle>
        {fixturePatientPackages.map((pkg) => (
          <div key={pkg.packageId} className="mt-3 rounded-2xl bg-surface p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-bold text-ink">{pkg.packageName}</p>
              <p className="text-xs font-semibold text-ink-muted">
                {pkg.sessionsTotal} sessões • Válido até {formatDateBR(pkg.validUntil)}
              </p>
            </div>
            <Progress
              value={pkg.sessionsUsed}
              max={pkg.sessionsTotal}
              label={`Sessões utilizadas de ${pkg.packageName}`}
            />
            <p className="mt-2 text-right text-xs font-bold text-primary">
              {pkg.sessionsUsed} / {pkg.sessionsTotal}
            </p>
          </div>
        ))}
        <div className="mt-4 flex flex-wrap gap-3">
          <Button>
            <CalendarCheck2 className="size-4" aria-hidden="true" />
            Registrar Atendimento
          </Button>
          <Button variant="outline" disabled>
            Ver Histórico
          </Button>
        </div>
        <p className="mt-3 text-xs text-ink-muted">
          Registrar atendimento debita a sessão do pacote — disponível na Fase 4 (módulo{' '}
          <code>credits</code>).
        </p>
      </Card>

      {status.isError ? (
        <Alert tone="error">
          {status.error instanceof ApiError ? status.error.message : 'Falha ao alterar status.'}
        </Alert>
      ) : null}

      <Card>
        <CardTitle>Status do cadastro</CardTitle>
        <p className="mt-1 text-sm text-ink-muted">
          Pacientes inativos não podem agendar novas sessões; o histórico é preservado.
        </p>
        <Button
          className="mt-3"
          variant={p.status === 'ACTIVE' ? 'danger' : 'primary'}
          loading={status.isPending}
          onClick={() => status.mutate()}
        >
          {p.status === 'ACTIVE' ? 'Desativar paciente' : 'Reativar paciente'}
        </Button>
      </Card>
    </div>
  );
}
