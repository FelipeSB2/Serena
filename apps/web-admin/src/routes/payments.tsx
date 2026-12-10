import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard } from 'lucide-react';
import {
  ApiError,
  formatBRL,
  formatDateBR,
  type Payment,
  type PaymentStatus,
} from '@serena/contracts';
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
import { confirmPayment, listPatients, listPayments, rejectPayment, refundPayment } from '../api';

type Filter = 'ALL' | PaymentStatus;

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'ALL', label: 'Todos' },
  { key: 'PENDING', label: 'Pendentes' },
  { key: 'CONFIRMED', label: 'Confirmados' },
  { key: 'REJECTED', label: 'Rejeitados' },
  { key: 'CANCELLED', label: 'Cancelados' },
  { key: 'REFUNDED', label: 'Estornados' },
];

const STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: 'Pendente',
  CONFIRMED: 'Confirmado',
  REJECTED: 'Rejeitado',
  CANCELLED: 'Cancelado',
  REFUNDED: 'Estornado',
};

const STATUS_TONE: Record<PaymentStatus, 'orange' | 'green' | 'neutral'> = {
  PENDING: 'orange',
  CONFIRMED: 'green',
  REJECTED: 'neutral',
  CANCELLED: 'neutral',
  REFUNDED: 'neutral',
};

/** Pagamentos (F2.5): histórico real do tenant com confirmação manual (M06). */
export function PaymentsScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );

  const payments = useQuery({
    queryKey: ['payments', filter],
    queryFn: () => listPayments(filter === 'ALL' ? undefined : { status: filter }),
  });
  const patients = useQuery({ queryKey: ['patients', ''], queryFn: () => listPatients() });

  const nameOf = (patientId: string) =>
    patients.data?.items.find((p) => p.id === patientId)?.fullName ?? 'Paciente';

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ['payments'] });
  }

  const confirm = useMutation({
    mutationFn: confirmPayment,
    onSuccess: () => {
      setFeedback({
        tone: 'success',
        text: 'Pagamento confirmado — os créditos do pacote foram liberados.',
      });
      refresh();
    },
    onError: (err) =>
      setFeedback({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Não foi possível confirmar.',
      }),
  });

  const reject = useMutation({
    mutationFn: (input: { id: string; reason: string }) => rejectPayment(input.id, input.reason),
    onSuccess: () => {
      setFeedback({ tone: 'success', text: 'Pagamento rejeitado.' });
      refresh();
    },
    onError: (err) =>
      setFeedback({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Não foi possível rejeitar.',
      }),
  });

  const refund = useMutation({
    mutationFn: refundPayment,
    onSuccess: () => {
      setFeedback({
        tone: 'success',
        text: 'Estorno registrado — os créditos não usados foram devolvidos.',
      });
      refresh();
    },
    onError: (err) =>
      setFeedback({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Não foi possível estornar.',
      }),
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-brand text-3xl font-semibold text-ink">Pagamentos</h1>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por situação">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`h-9 rounded-pill border px-4 text-sm font-semibold transition-colors ${
              filter === f.key
                ? 'border-primary bg-primary text-white'
                : 'border-ink/10 bg-white text-ink hover:border-primary'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {payments.isLoading ? (
        <Card>
          <p className="text-sm text-ink-muted">Carregando…</p>
        </Card>
      ) : payments.data && payments.data.length > 0 ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-ink/10 text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3 font-semibold">Paciente</th>
                <th className="px-4 py-3 font-semibold">Valor</th>
                <th className="px-4 py-3 font-semibold">Situação</th>
                <th className="px-4 py-3 font-semibold">Solicitado em</th>
                <th className="px-4 py-3 font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody>
              {payments.data.map((p) => (
                <PaymentRow
                  key={p.id}
                  payment={p}
                  patientName={nameOf(p.patientId)}
                  onConfirm={() => confirm.mutate(p.id)}
                  onReject={(reason) => reject.mutate({ id: p.id, reason })}
                  onRefund={() => refund.mutate(p.id)}
                  busy={confirm.isPending || reject.isPending || refund.isPending}
                />
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <EmptyState
          icon={<CreditCard className="size-6" />}
          title="Nenhum pagamento por aqui"
          description="Quando um paciente pedir um pacote, a cobrança aparece aqui para você confirmar o recebimento."
        />
      )}
    </div>
  );
}

function PaymentRow({
  payment,
  patientName,
  onConfirm,
  onReject,
  onRefund,
  busy,
}: {
  payment: Payment;
  patientName: string;
  onConfirm: () => void;
  onReject: (reason: string) => void;
  onRefund: () => void;
  busy: boolean;
}) {
  return (
    <tr className="border-b border-ink/5 last:border-0">
      <td className="px-4 py-3 font-semibold text-ink">{patientName}</td>
      <td className="px-4 py-3 text-ink">{formatBRL(payment.amountCents)}</td>
      <td className="px-4 py-3">
        <Badge tone={STATUS_TONE[payment.status]}>{STATUS_LABEL[payment.status]}</Badge>
        {payment.status === 'REJECTED' && payment.rejectedReason ? (
          <p className="mt-1 text-xs text-ink-muted">Motivo: {payment.rejectedReason}</p>
        ) : null}
      </td>
      <td className="px-4 py-3 text-ink-muted">{formatDateBR(payment.requestedAt)}</td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {payment.status === 'PENDING' ? (
            <>
              <Button size="sm" disabled={busy} onClick={onConfirm}>
                Confirmar
              </Button>
              <RejectDialog onReject={onReject} disabled={busy} />
            </>
          ) : null}
          {payment.status === 'CONFIRMED' ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={onRefund}>
              Estornar
            </Button>
          ) : null}
          {payment.status !== 'PENDING' && payment.status !== 'CONFIRMED' ? (
            <span className="text-xs text-ink-muted">—</span>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function RejectDialog({
  onReject,
  disabled,
}: {
  onReject: (reason: string) => void;
  disabled: boolean;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          Rejeitar
        </Button>
      </DialogTrigger>
      <DialogContent title="Rejeitar pagamento">
        <p className="mb-4 text-sm text-ink-muted">
          O paciente será avisado de que o pagamento não foi aceito. Descreva o motivo (fica
          registrado no histórico).
        </p>
        <Field label="Motivo" hint="3 a 200 caracteres">
          {(id) => (
            <Input
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: comprovante ilegível"
            />
          )}
        </Field>
        <div className="mt-6 flex justify-end gap-3">
          <Button
            variant="outline"
            onClick={() => {
              if (reason.trim().length >= 3) onReject(reason.trim());
            }}
          >
            Confirmar rejeição
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
