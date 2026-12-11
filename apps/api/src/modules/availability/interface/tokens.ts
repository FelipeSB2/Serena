/** Tokens DI do availability (padrão: um por use case + repositório). */
export const AVAILABILITY_TOKENS = {
  REPOSITORY: Symbol('AvailabilityRepository'),
  PUT_RULES: Symbol('PutRules'),
  PUT_SETTINGS: Symbol('PutSettings'),
  CREATE_TIME_OFF: Symbol('CreateTimeOff'),
  CREATE_BLOCK: Symbol('CreateBlock'),
  GET_SLOTS: Symbol('GetSlots'),
  SCHEDULED_INTERVALS: Symbol('ScheduledIntervals'),
  TIMEZONE_DIRECTORY: Symbol('ProfessionalTimezoneDirectory'),
} as const;
