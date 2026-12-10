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
    subject: 'PsicoManager — e-mail de teste',
    text: 'Este é um e-mail de teste do PsicoManager. Nenhuma informação clínica é enviada por este canal.',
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
