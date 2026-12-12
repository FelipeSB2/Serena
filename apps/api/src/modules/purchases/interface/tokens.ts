/** Tokens DI do purchases (padrão: um por use case + repositório). */
export const PURCHASES_TOKENS = {
  REPOSITORY: Symbol('PurchasesRepository'),
  REQUEST: Symbol('RequestPurchase'),
  LIST: Symbol('ListPurchases'),
  EXPIRE_DUE: Symbol('ExpireDuePurchases'),
  WARN_DUE: Symbol('WarnDuePurchases'),
  WARN_NEAR_EXPIRY: Symbol('WarnNearExpiryPurchases'),
  ON_PAYMENT_CHANGED: Symbol('OnPaymentChanged'),
  HANDLE_REFUND: Symbol('HandleRefund'),
} as const;
