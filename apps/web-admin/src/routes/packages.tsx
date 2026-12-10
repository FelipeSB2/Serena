import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackagePlus } from 'lucide-react';
import { ApiError, formatBRL } from '@serena/contracts';
import {
  Alert,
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
import { createPackage, listPackages, setPackageStatus } from '../api';

/** Pacotes — catálogo real (F1.6): criar, ativar/desativar. */
export function PackagesScreen() {
  const queryClient = useQueryClient();
  const packages = useQuery({ queryKey: ['packages'], queryFn: listPackages });

  const [form, setForm] = useState({
    name: '',
    description: '',
    sessions: '4',
    sessionDurationMin: '50',
    price: '400,00',
    validityDays: '120',
  });
  const [formError, setFormError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: createPackage,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['packages'] });
      setForm({ ...form, name: '', description: '' });
    },
    onError: (err) =>
      setFormError(err instanceof ApiError ? err.message : 'Não foi possível criar o pacote.'),
  });

  const status = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'activate' | 'deactivate' }) =>
      setPackageStatus(id, action),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['packages'] }),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    create.mutate({
      name: form.name,
      description: form.description.trim() || undefined,
      sessions: Number(form.sessions),
      sessionDurationMin: Number(form.sessionDurationMin),
      // "400,00" → 40000 centavos (dinheiro nunca é float — §8.3).
      totalPriceCents: Math.round(
        Number(form.price.replace(',', '.').replace(/[^\d.]/g, '')) * 100,
      ),
      validityDays: Number(form.validityDays),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Pacotes</h1>

        <Dialog>
          <DialogTrigger asChild>
            <Button>
              <PackagePlus className="size-4" aria-hidden="true" />
              Novo pacote
            </Button>
          </DialogTrigger>
          <DialogContent title="Criar modelo de pacote">
            <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
              {create.isSuccess ? <Alert tone="success">Pacote criado!</Alert> : null}
              {formError ? <Alert tone="error">{formError}</Alert> : null}
              <Field label="Nome">
                {(id) => (
                  <Input
                    id={id}
                    required
                    placeholder="Pacote Essencial"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Descrição (opcional)">
                {(id) => (
                  <Input
                    id={id}
                    placeholder="4 sessões individuais de 50 min"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Nº de sessões">
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      min={1}
                      required
                      value={form.sessions}
                      onChange={(e) => setForm({ ...form, sessions: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Duração (min)">
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      min={1}
                      required
                      value={form.sessionDurationMin}
                      onChange={(e) => setForm({ ...form, sessionDurationMin: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Preço total (R$)">
                  {(id) => (
                    <Input
                      id={id}
                      required
                      placeholder="400,00"
                      value={form.price}
                      onChange={(e) => setForm({ ...form, price: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Validade (dias)">
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      min={1}
                      required
                      value={form.validityDays}
                      onChange={(e) => setForm({ ...form, validityDays: e.target.value })}
                    />
                  )}
                </Field>
              </div>
              <Button type="submit" loading={create.isPending} className="self-start">
                Criar pacote
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {status.isError ? <Alert tone="error">Falha ao alterar o status do pacote.</Alert> : null}

      {packages.isLoading ? (
        <Card>
          <p className="text-sm text-ink-muted">Carregando catálogo…</p>
        </Card>
      ) : packages.data && packages.data.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {packages.data.map((pkg) => (
            <li key={pkg.id}>
              <Card className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-ink">{pkg.name}</p>
                    <Badge tone={pkg.status === 'ACTIVE' ? 'green' : 'neutral'}>
                      {pkg.status === 'ACTIVE' ? 'Ativo' : 'Inativo'}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {pkg.sessions} sessões de {pkg.sessionDurationMin} min · validade{' '}
                    {pkg.validityDays} dias · v{pkg.version}
                  </p>
                  {pkg.description ? (
                    <p className="mt-1 text-xs text-ink-muted">{pkg.description}</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-3">
                  <p className="text-base font-bold text-primary">
                    {formatBRL(pkg.totalPriceCents)}
                  </p>
                  <Button
                    size="sm"
                    variant={pkg.status === 'ACTIVE' ? 'outline' : 'primary'}
                    loading={status.isPending && status.variables?.id === pkg.id}
                    onClick={() =>
                      status.mutate({
                        id: pkg.id,
                        action: pkg.status === 'ACTIVE' ? 'deactivate' : 'activate',
                      })
                    }
                  >
                    {pkg.status === 'ACTIVE' ? 'Desativar' : 'Ativar'}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<PackagePlus className="size-6" />}
          title="Nenhum pacote no catálogo"
          description="Crie modelos de pacote para os seus pacientes assinarem."
        />
      )}
    </div>
  );
}
