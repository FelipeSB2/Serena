export type NotificationStatus = 'PENDING' | 'SENDING' | 'SENT' | 'DEAD';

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
};

export function renderTemplate(
  templateKey: string,
  payload: Record<string, unknown>,
): RenderedMessage {
  const template = TEMPLATES[templateKey];
  if (!template) throw new Error(`Template desconhecido: ${templateKey}`);
  return template(payload);
}
