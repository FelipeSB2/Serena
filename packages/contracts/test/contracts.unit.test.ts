import { describe, expect, it } from 'vitest';
import {
  fixtureAgendaFor,
  fixtureReport,
  loginResponseSchema,
  meResponseSchema,
  packageListResponseSchema,
  patientListResponseSchema,
} from '../src/index';

describe('contracts: schemas espelham respostas reais da API', () => {
  it('loginResponse aceita os três desfechos (sessão, 2FA, troca forçada)', () => {
    expect(
      loginResponseSchema.parse({
        user: { id: 'u1', name: 'Maria', email: 'm@x.com', role: 'PATIENT' },
      }),
    ).toEqual({ user: { id: 'u1', name: 'Maria', email: 'm@x.com', role: 'PATIENT' } });

    expect(
      loginResponseSchema.parse({ twoFactorRequired: true, challengeToken: 'ct'.repeat(10) }),
    ).toEqual({ twoFactorRequired: true, challengeToken: 'ct'.repeat(10) });

    expect(
      loginResponseSchema.parse({ passwordChangeRequired: true, changeToken: 'ct'.repeat(10) }),
    ).toEqual({ passwordChangeRequired: true, changeToken: 'ct'.repeat(10) });
  });

  it('meResponse tipifica usuário autenticado', () => {
    const parsed = meResponseSchema.parse({
      actor: { userId: 'u1', role: 'PATIENT', sessionId: 's1' },
      user: {
        id: 'u1',
        name: 'Maria Oliveira',
        email: 'maria@email.com',
        role: 'PATIENT',
        emailVerifiedAt: null,
        twoFactorEnabled: false,
      },
    });
    expect(parsed.user.emailVerifiedAt).toBeNull();
    expect(parsed.user.twoFactorEnabled).toBe(false);
  });

  it('patientListResponse aceita a view real (CPF mascarado, sem valor em claro)', () => {
    const parsed = patientListResponseSchema.parse({
      items: [
        {
          id: 'p1',
          professionalId: 'pr1',
          userId: null,
          fullName: 'Maria Oliveira',
          email: 'maria@email.com',
          phone: '(11) 98765-4321',
          birthDate: null,
          status: 'ACTIVE',
          version: 1,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
          cpfMasked: '***.456.789-**',
          hasCpf: true,
        },
      ],
      total: 1,
    });
    expect(parsed.items[0]?.cpfMasked).toBe('***.456.789-**');
  });

  it('packageListResponse aceita templates do catálogo (F1.6)', () => {
    const parsed = packageListResponseSchema.parse({
      items: [
        {
          id: 't1',
          professionalId: 'pr1',
          name: 'Pacote Essencial',
          description: '4 sessões individuais',
          sessions: 4,
          sessionDurationMin: 50,
          totalPriceCents: 80000,
          validityDays: 120,
          status: 'ACTIVE',
          version: 1,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
    });
    expect(parsed.items[0]?.totalPriceCents).toBe(80000);
  });
});

describe('contracts: fixtures das Fases 2–6 (tipagem estável)', () => {
  it('agenda do dia tem 4 compromissos com tons alternados', () => {
    const agenda = fixtureAgendaFor('2026-12-15');
    expect(agenda).toHaveLength(4);
    expect(agenda.map((a) => a.tone)).toEqual(['green', 'blue', 'green', 'blue']);
    expect(agenda[2]?.locked).toBe(true);
  });

  it('relatório traz série mensal crescente', () => {
    const counts = fixtureReport.series.map((s) => s.count);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(fixtureReport.revenueCents).toBeGreaterThan(0);
  });
});
