/**
 * Fixtures dos módulos das Fases 2–6 — ÚNICA fonte de dado de demonstração das SPAs.
 * Referência visual: "Interface ConexãoBem para Saúde Mental" (upload do usuário).
 * Toda tela que consome fixture exibe o badge "Demonstração".
 */
import type {
  AgendaAppointment,
  BalanceSnapshot,
  HistoryEntry,
  NotificationItem,
  ReportSnapshot,
  TimeSlot,
} from './index';

export const fixtureBalance: BalanceSnapshot = {
  packageId: 'fixture-package-essencial',
  packageName: 'Pacote Essencial',
  sessionsLeft: 4,
  sessionsTotal: 4,
  validUntil: '2026-04-15',
};

export const fixtureUpcoming = [
  {
    id: 'fixture-upcoming-1',
    when: 'Terça-feira, 16/12/2026 às 14:00',
    professionalName: 'Dra. Ana Silva',
  },
];

export const fixtureTimeSlots: TimeSlot[] = [
  { time: '09:00', available: true },
  { time: '10:00', available: true },
  { time: '11:00', available: false },
  { time: '14:00', available: true },
  { time: '15:00', available: true },
  { time: '16:00', available: false },
];

export const fixtureHistory: HistoryEntry[] = [
  {
    id: 'h1',
    date: '16/12/2026',
    time: '14:00',
    professionalName: 'Dra. Ana Silva',
    status: 'Realizado',
  },
  {
    id: 'h2',
    date: '09/12/2026',
    time: '15:00',
    professionalName: 'Dra. Ana Silva',
    status: 'Realizado',
  },
  {
    id: 'h3',
    date: '02/12/2026',
    time: '15:00',
    professionalName: 'Dra. Ana Silva',
    status: 'Realizado',
  },
  {
    id: 'h4',
    date: '25/11/2026',
    time: '14:00',
    professionalName: 'Dra. Ana Silva',
    status: 'Remarcado',
  },
];

/** Agenda do dia 15/12/2026 (referência: "Minha Agenda" da psicóloga). */
export function fixtureAgendaFor(dateISO: string): AgendaAppointment[] {
  const day = dateISO.slice(0, 10);
  const at = (time: string): string => `${day}T${time}:00.000Z`;
  return [
    {
      id: 'a1',
      patientName: 'Maria Oliveira',
      kind: 'individual',
      startsAt: at('09:00'),
      durationMin: 50,
      tone: 'green',
      locked: false,
    },
    {
      id: 'a2',
      patientName: 'João Santos',
      kind: 'individual',
      startsAt: at('10:00'),
      durationMin: 50,
      tone: 'blue',
      locked: false,
    },
    {
      id: 'a3',
      patientName: 'Ana Costa',
      kind: 'individual',
      startsAt: at('14:00'),
      durationMin: 50,
      tone: 'green',
      locked: true,
    },
    {
      id: 'a4',
      patientName: 'Carlos Lima',
      kind: 'individual',
      startsAt: at('16:00'),
      durationMin: 50,
      tone: 'blue',
      locked: false,
    },
  ];
}

export const fixtureNotifications: NotificationItem[] = [
  {
    id: 'n1',
    icon: 'calendar',
    tone: 'purple',
    title: 'Novo agendamento',
    detail: 'Maria Oliveira • 16/12 às 14:00',
    when: 'Agora',
  },
  {
    id: 'n2',
    icon: 'card',
    tone: 'green',
    title: 'Pagamento confirmado',
    detail: 'Pacote Essencial',
    when: 'Há 1h',
  },
  {
    id: 'n3',
    icon: 'bell',
    tone: 'teal',
    title: 'Lembrete de atendimento',
    detail: 'João Santos • 17/12 às 10:00',
    when: 'Há 2h',
  },
  {
    id: 'n4',
    icon: 'alert',
    tone: 'orange',
    title: 'Pacote próximo do vencimento',
    detail: 'Restam 3 sessões',
    when: 'Há 1 dia',
  },
];

export const fixtureReport: ReportSnapshot = {
  period: 'Últimos 3 meses',
  appointments: 48,
  activePatients: 32,
  revenueCents: 1248000,
  series: [
    { month: 'Out', count: 11 },
    { month: 'Nov', count: 17 },
    { month: 'Dez', count: 20 },
  ],
};

/** Progresso do pacote do paciente na visão da psicóloga ("2 / 4"). */
export const fixturePatientPackages = [
  {
    packageId: 'fixture-package-essencial',
    packageName: 'Pacote Essencial',
    sessionsUsed: 2,
    sessionsTotal: 4,
    validUntil: '2026-04-15',
  },
];
