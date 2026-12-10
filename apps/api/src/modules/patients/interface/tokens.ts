/** Tokens de DI do módulo `patients` (consumidos pelo composition root). */
export const PATIENTS_TOKENS = {
  REPOSITORY: 'patients-module.repository',
  ACCOUNT_DIRECTORY: 'patients-module.account-directory',
  CIPHER: 'patients-module.field-cipher',
  REGISTER: 'patients-module.register',
  GET: 'patients-module.get',
  UPDATE: 'patients-module.update',
  SET_STATUS: 'patients-module.set-status',
} as const;
