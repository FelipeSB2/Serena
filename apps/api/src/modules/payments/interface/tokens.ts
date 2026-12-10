/** Tokens DI do payments (padrão: um por use case + repositório). */
export const PAYMENTS_TOKENS = {
  REPOSITORY: Symbol('PaymentsRepository'),
  CREATE: Symbol('CreatePayment'),
  CONFIRM: Symbol('ConfirmPayment'),
  REJECT: Symbol('RejectPayment'),
  CANCEL: Symbol('CancelPayment'),
  REFUND: Symbol('RefundPayment'),
  LIST: Symbol('ListPayments'),
} as const;
