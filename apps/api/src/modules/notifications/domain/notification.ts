export type NotificationStatus = 'PENDING' | 'SENDING' | 'SENT' | 'DEAD' | 'CANCELLED';

export interface Notification {
  id: string;
  channel: 'EMAIL';
  recipient: string;
  templateKey: string;
  payload: Record<string, unknown>;
  dedupeKey: string;
  sendAt: Date;
  status: NotificationStatus;
  attempts: number;
  nextAttemptAt: Date;
}

export interface RenderedMessage {
  subject: string;
  text: string;
}

type Template = (payload: Record<string, unknown>) => RenderedMessage;

/** R$ em centavos → "R$ 800,00" (§8.3 — dinheiro só sai formatado, nunca float). */
function brl(cents: unknown): string {
  const n = typeof cents === 'number' && Number.isInteger(cents) ? cents : 0;
  return `R$ ${(n / 100).toFixed(2).replace('.', ',')}`;
}

function isoDate(v: unknown): string {
  const d = typeof v === 'string' ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '—';
}

/**
 * Catálogo de templates. Regra (spec §12): conteúdo NEUTRO — nada de dados clínicos nem detalhes
 * desnecessários. Adicionar uma notificação = adicionar uma linha aqui (+ o mapa evento→destinatário).
 */
const TEMPLATES: Record<string, Template> = {
  'skeleton.test-email': () => ({
    subject: 'Serena — e-mail de teste',
    text: 'Este é um e-mail de teste do Serena. Nenhuma informação clínica é enviada por este canal.',
  }),
  'identity.password-reset': (p) => ({
    subject: 'Serena — redefinição de senha',
    text:
      'Recebemos uma solicitação para redefinir a senha da sua conta.\n\n' +
      `Abra o link abaixo para criar uma nova senha (válido por 60 minutos):\n${String(p.link)}\n\n` +
      'Se você não solicitou isso, ignore este e-mail — sua senha permanece a mesma.\n' +
      'Por segurança, esta mensagem não contém nenhum dado clínico.',
  }),
  'identity.email-verification': (p) => ({
    subject: 'Serena — confirme seu e-mail',
    text:
      'Bem-vindo(a) ao Serena! Confirme seu endereço de e-mail para ativar todos os recursos da sua conta.\n\n' +
      `Abra o link abaixo (válido por 24 horas):\n${String(p.link)}\n\n` +
      'Se você não criou esta conta, ignore este e-mail.\n' +
      'Por segurança, esta mensagem não contém nenhum dado clínico.',
  }),
  // F1.5 (resto D-F1.5-12): convite ao paciente cadastrado offline pela psicóloga.
  // Neutro: apenas o link de cadastro — nada de dados clínicos nem motivo do acompanhamento.
  'patients.invite': (p) => ({
    subject: 'Serena — convite para criar sua conta',
    text:
      'Sua psicóloga cadastrou você no Serena. Crie sua conta para acompanhar seus pacotes, ' +
      'ver suas sessões e agendar horários pelo aplicativo.\n\n' +
      `Crie sua conta em: ${String(p.link)}\n\n` +
      'Importante: no cadastro, use EXATAMENTE este endereço de e-mail — é ele que conecta ' +
      'a conta ao seu perfil de paciente.\n' +
      'Por segurança, esta mensagem não contém nenhum dado clínico.',
  }),
  // F2.4 — templates de pagamento/compra (plano Fase 2 §2.4; conteúdo neutro, sem dados clínicos).
  'purchases.payment-instructions': (p) => ({
    subject: 'Serena — como pagar seu pacote',
    text:
      'Recebemos o seu pedido do pacote. Para concluir, combine o pagamento com a sua psicóloga.\n\n' +
      `Pacote: ${String(p.packageName)}\n` +
      `Valor: ${brl(p.amountCents)}\n` +
      `Prazo para pagamento: ${isoDate(p.paymentDeadline)}\n\n` +
      'Após o recebimento, ela confirma por aqui e seus créditos de sessões ficam disponíveis.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'purchases.payment-confirmed': (p) => ({
    subject: 'Serena — pagamento confirmado',
    text:
      'Seu pagamento foi confirmado e o pacote está ativo!\n\n' +
      `Pacote: ${String(p.packageName)}\n` +
      `Créditos disponíveis: ${String(p.sessions)} sessões\n` +
      `Válido até: ${isoDate(p.expiresAt)}\n\n` +
      'Você já pode agendar usando seus créditos no aplicativo.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'purchases.pending-expiry-warning': (p) => ({
    subject: 'Serena — seu pedido expira em breve',
    text:
      'O seu pedido de pacote ainda está aguardando pagamento e expira em breve.\n\n' +
      `Pacote: ${String(p.packageName)}\n` +
      `Prazo para pagamento: ${isoDate(p.paymentDeadline)}\n\n` +
      'Se o pagamento não for confirmado até lá, o pedido é cancelado automaticamente.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'purchases.expired': (p) => ({
    subject: 'Serena — pedido expirado',
    text:
      'O seu pedido de pacote expirou por falta de pagamento e foi cancelado.\n\n' +
      `Pacote: ${String(p.packageName)}\n\n` +
      'Se ainda tiver interesse, faça um novo pedido no aplicativo.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  // F3.4 — templates de agendamento (plano Fase 3 §1 F3.4; conteúdo neutro, sem dados clínicos).
  // Horários chegam JÁ formatados no fuso da profissional (D-14) — o handler resolve.
  'scheduling.appointment-confirmed': (p) => ({
    subject: 'Serena — sessão confirmada',
    text:
      'Sua sessão está confirmada!\n\n' +
      `Data e horário: ${String(p.startsAtLocal)}\n\n` +
      'Se precisar remarcar ou cancelar, faça pelo aplicativo respeitando o prazo da política.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'scheduling.appointment-rescheduled': (p) => ({
    subject: 'Serena — sessão remarcada',
    text:
      'Sua sessão foi remarcada.\n\n' +
      `Horário anterior: ${String(p.previousStartsAtLocal)}\n` +
      `Novo horário: ${String(p.startsAtLocal)}\n\n` +
      'Se o novo horário não servir, remarque pelo aplicativo dentro do prazo permitido.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'scheduling.appointment-cancelled': (p) => ({
    subject: 'Serena — sessão cancelada',
    text:
      `Sua sessão de ${String(p.startsAtLocal)} foi cancelada.\n\n` +
      (p.creditOutcome === 'RETURN'
        ? 'Seu crédito de sessão foi devolvido e já está disponível na sua conta.\n\n'
        : p.creditOutcome === 'CONSUME'
          ? 'Conforme a política de cancelamento do consultório, o crédito desta sessão foi utilizado.\n\n'
          : '') +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'scheduling.appointment-awaiting-reschedule': (p) => ({
    subject: 'Serena — sessão aguardando remarcação',
    text:
      `Sua sessão de ${String(p.startsAtLocal)} precisa ser remarcada.\n\n` +
      'Seu crédito desta sessão foi devolvido e já está disponível — ele será usado quando o novo horário for definido.\n\n' +
      'Sua psicóloga entrará em contato para combinar o novo horário.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  // F5.1 (D-12): lembrete da sessão — criado com send_at = início − antecedência no
  // agendamento; cancelado em cancelamento/remarcação. Neutro: só data e horário.
  'scheduling.appointment-reminder': (p) => ({
    subject: 'Serena — lembrete da sua sessão',
    text:
      'Este é um lembrete da sua sessão.\n\n' +
      `Data e horário: ${String(p.startsAtLocal)}\n\n` +
      'Se precisar remarcar ou cancelar, faça pelo aplicativo respeitando o prazo da política.\n' +
      'Você pode desativar lembretes nas configurações de notificação do aplicativo.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  // F5.2 — saldo reduzido (spec §10): fechamento da sessão pela profissional
  // (realizada ou falta) comunica o uso do crédito. Neutro: horário e desfecho.
  'scheduling.appointment-outcome': (p) => ({
    subject:
      p.outcome === 'NO_SHOW' ? 'Serena — falta registrada em sessão' : 'Serena — sessão realizada',
    text:
      p.outcome === 'NO_SHOW'
        ? `A sessão de ${String(p.startsAtLocal)} foi registrada como falta.\n\n` +
          (p.creditOutcome === 'CONSUME'
            ? 'Conforme a política do consultório, o crédito desta sessão foi utilizado.\n\n'
            : 'O crédito desta sessão foi devolvido e já está disponível na sua conta.\n\n') +
          'Em caso de dúvida, fale com a sua psicóloga.\n' +
          'Este e-mail não contém nenhum dado clínico.'
        : `Sua sessão de ${String(p.startsAtLocal)} foi marcada como realizada.\n\n` +
          'O crédito desta sessão foi utilizado conforme o combinado.\n\n' +
          'Este e-mail não contém nenhum dado clínico.',
  }),
  // F5.2 — avisos OPERACIONAIS à profissional (spec §10). O nome do paciente
  // aparece (identificação administrativa, não dado clínico); nunca conteúdo de sessão.
  'scheduling.professional.appointment-booked': (p) => ({
    subject: 'Serena — novo agendamento',
    text:
      `Paciente ${String(p.patientName)} agendou uma sessão.\n\n` +
      `Data e horário: ${String(p.startsAtLocal)}\n\n` +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'scheduling.professional.appointment-cancelled': (p) => ({
    subject: 'Serena — sessão cancelada pelo paciente',
    text:
      `Paciente ${String(p.patientName)} cancelou a sessão de ${String(p.startsAtLocal)}.\n\n` +
      (p.creditOutcome === 'RETURN'
        ? 'O crédito foi devolvido ao paciente.\n\n'
        : p.creditOutcome === 'CONSUME'
          ? 'Conforme a política, o crédito desta sessão foi consumido.\n\n'
          : '') +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'scheduling.professional.appointment-rescheduled': (p) => ({
    subject: 'Serena — sessão remarcada pelo paciente',
    text:
      `Paciente ${String(p.patientName)} remarcou uma sessão.\n\n` +
      `Horário anterior: ${String(p.previousStartsAtLocal)}\n` +
      `Novo horário: ${String(p.startsAtLocal)}\n\n` +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'scheduling.professional.patient-out-of-credits': (p) => ({
    subject: 'Serena — paciente sem créditos',
    text:
      `O paciente ${String(p.patientName)} tentou agendar uma sessão hoje, mas não tem créditos disponíveis.\n\n` +
      'Se for o caso, combine a renovação do pacote com ele.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'purchases.professional.requested': (p) => ({
    subject: 'Serena — novo pedido de pacote',
    text:
      `Paciente ${String(p.patientName)} fez um pedido de pacote e aguarda a confirmação do pagamento.\n\n` +
      `Pacote: ${String(p.packageName)}\n` +
      `Valor: ${brl(p.amountCents)}\n\n` +
      'Confirme o pagamento no painel quando recebê-lo.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'purchases.professional.activated': (p) => ({
    subject: 'Serena — pagamento confirmado',
    text:
      `O pagamento do pacote de ${String(p.patientName)} foi confirmado e os créditos já estão disponíveis.\n\n` +
      `Pacote: ${String(p.packageName)}\n` +
      `Créditos: ${String(p.sessions)} sessões\n\n` +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  // F5.2 — pacote ativo perto de vencer (§9.6 passo 5): paciente e profissional.
  'purchases.credits-near-expiry': (p) => ({
    subject: 'Serena — seus créditos expiram em breve',
    text:
      'Seu pacote está chegando ao fim do prazo de validade.\n\n' +
      `Pacote: ${String(p.packageName)}\n` +
      `Válido até: ${isoDate(p.expiresAt)}\n\n` +
      'Créditos não utilizados até essa data são perdidos — agende enquanto há tempo.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
  'purchases.professional.package-near-expiry': (p) => ({
    subject: 'Serena — pacote de paciente vence em breve',
    text:
      `O pacote de ${String(p.patientName)} expira em ${isoDate(p.expiresAt)}.\n\n` +
      `Pacote: ${String(p.packageName)}\n\n` +
      'Créditos não utilizados até essa data são perdidos. Se for o caso, combine a renovação.\n' +
      'Este e-mail não contém nenhum dado clínico.',
  }),
};

export function renderTemplate(
  templateKey: string,
  payload: Record<string, unknown>,
): RenderedMessage {
  const template = TEMPLATES[templateKey];
  if (!template) throw new Error(`Template desconhecido: ${templateKey}`);
  return template(payload);
}
