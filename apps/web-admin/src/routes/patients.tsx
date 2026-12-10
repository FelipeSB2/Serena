import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Search, UserPlus } from 'lucide-react';
import { ApiError } from '@serena/contracts';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
} from '@serena/ui';
import { createPatient, listPatients } from '../api';

/** Pacientes — lista real (F1.5) com busca e cadastro no próprio tenant. */
export function PatientsScreen() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');

  const patients = useQuery({
    queryKey: ['patients', search],
    queryFn: () => listPatients({ q: search || undefined }),
  });

  const [form, setForm] = useState({ fullName: '', email: '', phone: '', cpf: '', birthDate: '' });
  const [formError, setFormError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: createPatient,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['patients'] });
      setForm({ fullName: '', email: '', phone: '', cpf: '', birthDate: '' });
    },
    onError: (err) =>
      setFormError(err instanceof ApiError ? err.message : 'Não foi possível cadastrar.'),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    create.mutate({
      fullName: form.fullName,
      email: form.email,
      phone: form.phone.trim() || undefined,
      cpf: form.cpf.trim() || undefined,
      birthDate: form.birthDate || undefined,
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Pacientes</h1>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
            />
            <input
              type="search"
              placeholder="Buscar por nome ou e-mail"
              aria-label="Buscar pacientes"
              className="h-11 w-72 rounded-pill border border-ink/10 bg-white pl-11 pr-4 text-sm shadow-soft focus:border-primary"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <Dialog>
            <DialogTrigger asChild>
              <Button>
                <UserPlus className="size-4" aria-hidden="true" />
                Novo paciente
              </Button>
            </DialogTrigger>
            <DialogContent title="Cadastrar paciente">
              <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
                {create.isSuccess ? (
                  <Alert tone="success">Paciente cadastrado com sucesso!</Alert>
                ) : null}
                {formError ? <Alert tone="error">{formError}</Alert> : null}
                <Field label="Nome completo">
                  {(id) => (
                    <Input
                      id={id}
                      required
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="E-mail">
                  {(id) => (
                    <Input
                      id={id}
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                    />
                  )}
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Telefone (opcional)">
                    {(id) => (
                      <Input
                        id={id}
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="CPF (opcional)">
                    {(id) => (
                      <Input
                        id={id}
                        maxLength={14}
                        value={form.cpf}
                        onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                      />
                    )}
                  </Field>
                </div>
                <Field label="Data de nascimento (opcional)">
                  {(id) => (
                    <Input
                      id={id}
                      type="date"
                      value={form.birthDate}
                      onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    />
                  )}
                </Field>
                <Button type="submit" loading={create.isPending} className="self-start">
                  Cadastrar
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {patients.isLoading ? (
        <Card>
          <p className="text-sm text-ink-muted">Carregando pacientes…</p>
        </Card>
      ) : patients.data && patients.data.items.length > 0 ? (
        <>
          <p className="text-sm text-ink-muted">{patients.data.total} paciente(s) na sua clínica</p>
          <ul className="flex flex-col gap-3">
            {patients.data.items.map((patient) => (
              <li key={patient.id}>
                <Link to="/pacientes/$id" params={{ id: patient.id }} className="block">
                  <Card className="flex items-center justify-between transition-shadow hover:shadow-lift">
                    <div className="flex items-center gap-4">
                      <Avatar name={patient.fullName} />
                      <div>
                        <p className="text-sm font-bold text-ink">{patient.fullName}</p>
                        <p className="text-xs text-ink-muted">{patient.email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge tone={patient.status === 'ACTIVE' ? 'green' : 'neutral'}>
                        {patient.status === 'ACTIVE' ? 'Ativa' : 'Inativa'}
                      </Badge>
                      <ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />
                    </div>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          icon={<UserPlus className="size-6" />}
          title="Nenhum paciente encontrado"
          description="Cadastre o primeiro paciente da clínica ou ajuste a busca."
        />
      )}
    </div>
  );
}
