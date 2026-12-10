import { CreditCard } from 'lucide-react';
import { Card, EmptyState } from '@serena/ui';

/** Pagamentos — shell honesto: módulo `payments` é Fase 2 do plano. */
export function PaymentsScreen() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-brand text-3xl font-semibold text-ink">Pagamentos</h1>
      <EmptyState
        icon={<CreditCard className="size-6" />}
        title="Módulo em construção"
        description="Compras, PIX/cartão e conciliação chegam na Fase 2 (módulo payments). O histórico financeiro da clínica aparecerá aqui."
      />
      <Card>
        <p className="text-sm text-ink-muted">
          Enquanto isso, o catálogo de pacotes já pode ser gerenciado em{' '}
          <a href="/admin/pacotes" className="font-bold text-primary underline">
            Pacotes
          </a>
          .
        </p>
      </Card>
    </div>
  );
}
