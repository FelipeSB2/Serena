#!/usr/bin/env node
/**
 * F6.5 (§14) — teste de carga sem dependências (Node ≥ 22, fetch global).
 *
 * Fases contra a API REAL (login, catálogo, grade, agendamento) com VUs
 * concorrentes; reporta p50/p95/p99 + taxa de erro por fase e valida o alvo
 * declarado: p95 < 500 ms no agendamento sob 25 VUs (ressalva de hardware do
 * sandbox documentada no runbook go-live).
 *
 * Auto-suficiente: o setup cria grade, paciente e créditos pela API pública.
 * Requer a psicóloga do alvo em LOAD_ADMIN_EMAIL / LOAD_ADMIN_PASSWORD (o
 * script não carrega credenciais) e exatamente 1 profissional ativo no alvo
 * (regra do autocadastro). ATENÇÃO: polui o alvo com dados de carga — rode
 * contra ambiente descartável (sandbox/CI), nunca contra produção.
 *
 * Uso:
 *   LOAD_ADMIN_EMAIL=... LOAD_ADMIN_PASSWORD=... node scripts/load-test.mjs \
 *     [--target http://127.0.0.1:3000] [--vus 25] [--iters 10] [--bookings 4]
 *
 * Nota: a fase de login respeita o rate limit por IP (F6.4, default 50/60 s
 * em /v1/auth/*): VUs + 2 logins de setup < limite. Uma re-execução em menos
 * de 60 s pode acumular na janela e receber 429 — o script reporta claro.
 */
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

const target = opt('target', process.env.LOAD_TARGET ?? 'http://127.0.0.1:3000');
const VUS = Number(opt('vus', process.env.LOAD_VUS ?? '25'));
const ITERS = Number(opt('iters', '10')); // requisições por VU em catálogo e grade
const BOOKINGS = Number(opt('bookings', '4')); // agendamentos por VU
const ADMIN_EMAIL = process.env.LOAD_ADMIN_EMAIL ?? '';
const ADMIN_PASSWORD = process.env.LOAD_ADMIN_PASSWORD ?? '';
const TARGET_P95_MS = 500;

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error(
    '[load-test] LOAD_ADMIN_EMAIL e LOAD_ADMIN_PASSWORD são obrigatórios (psicóloga do alvo).',
  );
  process.exit(1);
}
if (VUS > 40) {
  console.error(
    `[load-test] VUs=${VUS} estouraria o rate limit por IP (50/60 s) na fase de login; máx. 40.`,
  );
  process.exit(1);
}

const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Cookie jar mínimo (o teste controla as sessões explicitamente). */
class Jar {
  constructor() {
    this.cookies = new Map();
  }
  store(res) {
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function api(jar, path, init = {}) {
  const headers = { ...(init.headers ?? {}) };
  if (jar) headers.cookie = jar.header();
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(target + path, { ...init, headers });
  if (jar) jar.store(res);
  return res;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

class Phase {
  constructor(name) {
    this.name = name;
    this.samples = [];
    this.errors = 0;
    this.notes = new Map(); // contadores auxiliares (ex.: contenção de horário)
  }
  record(ms) {
    this.samples.push(ms);
  }
  error(note) {
    this.errors += 1;
    if (note) this.notes.set(note, (this.notes.get(note) ?? 0) + 1);
  }
  note(key) {
    this.notes.set(key, (this.notes.get(key) ?? 0) + 1);
  }
  report() {
    const s = [...this.samples].sort((a, b) => a - b);
    const total = s.length + this.errors;
    const line = [
      this.name.padEnd(10),
      `ops=${String(total).padStart(4)}`,
      `ok=${String(s.length).padStart(4)}`,
      `p50=${percentile(s, 50)}ms`,
      `p95=${percentile(s, 95)}ms`,
      `p99=${percentile(s, 99)}ms`,
      `max=${s.length ? s[s.length - 1] : 0}ms`,
      `erros=${this.errors}`,
    ].join('  ');
    console.log(line);
    if (this.notes.size > 0) {
      console.log(' '.repeat(11) + [...this.notes].map(([k, v]) => `${k}=${v}`).join('  '));
    }
    return { name: this.name, p95: percentile(s, 95), errors: this.errors, total };
  }
}

async function main() {
  console.log(`[load-test] alvo=${target} VUs=${VUS} iters=${ITERS} bookings=${BOOKINGS}`);

  // ---------------------------------------------------------------- setup
  const admin = new Jar();
  const adminLogin = await api(admin, '/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  const adminBody = await adminLogin.json().catch(() => ({}));
  if (adminBody.changeToken) {
    console.error(
      '[load-test] a conta da psicóloga ainda exige a troca inicial de senha — complete o 1º login antes do teste de carga.',
    );
    process.exit(1);
  }
  if (!adminLogin.ok) {
    console.error(`[load-test] login da psicóloga falhou: ${adminLogin.status}`);
    process.exit(1);
  }

  const rules = await api(admin, '/v1/availability/rules', {
    method: 'PUT',
    body: JSON.stringify({
      rules: Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        startMinute: 480,
        endMinute: 1200,
      })),
    }),
  });
  if (!rules.ok) {
    console.error(`[load-test] PUT rules falhou: ${rules.status}`);
    process.exit(1);
  }

  const email = `carga-${RUN}@serena.local`;
  const password = 'Carga#Test-2026ok';
  await api(null, '/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Carga Loadtest', email, password }),
  });

  const setup = new Jar();
  const patientLogin = await api(setup, '/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!patientLogin.ok) {
    console.error(`[load-test] login do paciente de carga falhou: ${patientLogin.status}`);
    process.exit(1);
  }
  const documents = await api(setup, '/v1/privacy/documents');
  const versions = (await documents.json()).documents;
  const onboarding = await api(setup, '/v1/patients', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Carga Loadtest',
      privacyConsent: versions,
    }),
  });
  if (!onboarding.ok) {
    console.error(`[load-test] autocadastro falhou: ${onboarding.status}`);
    process.exit(1);
  }

  const search = await api(admin, `/v1/patients?q=${encodeURIComponent(email)}`);
  const patientId = (await search.json()).items[0]?.id;
  if (!patientId) {
    console.error('[load-test] paciente de carga não encontrado');
    process.exit(1);
  }
  const adjust = await api(admin, '/v1/credits/manual-adjust', {
    method: 'POST',
    body: JSON.stringify({
      patientId,
      quantity: VUS * BOOKINGS * 2,
      reason: `load-test ${RUN}`,
    }),
  });
  if (!adjust.ok) {
    console.error(`[load-test] manual-adjust falhou: ${adjust.status}`);
    process.exit(1);
  }

  // Candidatos de horário: próximos 14 dias.
  const candidates = [];
  for (let d = 1; d <= 14 && candidates.length < 400; d += 1) {
    const date = new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    const res = await api(setup, `/v1/availability/slots?date=${date}&durationMin=50`);
    if (!res.ok) continue;
    for (const slot of (await res.json()).slots) {
      if (slot.available) candidates.push(slot.start);
    }
  }
  console.log(
    `[load-test] setup pronto — paciente ${email}, créditos=${VUS * BOOKINGS * 2}, horários=${candidates.length}`,
  );

  // ------------------------------------------------- fase 1: login (VU × 1)
  // Cliente bem-comportado: 429 do rate limit por IP (F6.4) é proteção, não
  // defeito — espera a janela deslizar e recupera só quem foi limitado.
  const loginPhase = new Phase('login');
  const loginOnce = async (jar) => {
    const t0 = performance.now();
    const res = await api(jar, '/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    return { res, ms: Math.round(performance.now() - t0) };
  };
  const vuStates = await Promise.all(
    Array.from({ length: VUS }, async () => {
      const jar = new Jar();
      const { res, ms } = await loginOnce(jar);
      if (res.ok) {
        loginPhase.record(ms);
        return { jar, ok: true, throttled: false };
      }
      if (res.status === 429) {
        loginPhase.note('rate-limit-429');
        return { jar, ok: false, throttled: true };
      }
      loginPhase.error(`http-${res.status}`);
      return { jar, ok: false, throttled: false };
    }),
  );
  const throttled = vuStates.filter((s) => s.throttled);
  if (throttled.length > 0) {
    console.log(
      `[load-test] ${throttled.length}/${VUS} logins no rate limit por IP — aguardando 61 s e recuperando`,
    );
    await new Promise((r) => setTimeout(r, 61_000));
    for (const s of throttled) {
      const { res, ms } = await loginOnce(s.jar);
      if (res.ok) {
        loginPhase.record(ms);
        s.ok = true;
        loginPhase.note('rate-limit-recuperado');
      } else {
        loginPhase.error(`retry-http-${res.status}`);
      }
    }
  }
  const vuJars = vuStates.filter((s) => s.ok).map((s) => s.jar);

  // --------------------------------- fases 2/3: catálogo e grade (VU × iters)
  const catalogPhase = new Phase('catalogo');
  await Promise.all(
    vuJars.map((jar, vu) =>
      (async () => {
        for (let i = 0; i < ITERS; i += 1) {
          const t0 = performance.now();
          const res = await api(jar, '/v1/packages');
          catalogPhase.record(Math.round(performance.now() - t0));
          if (!res.ok) catalogPhase.error(`http-${res.status}`);
          await new Promise((r) => setTimeout(r, (vu % 5) * 3));
        }
      })(),
    ),
  );

  const slotsPhase = new Phase('grade');
  await Promise.all(
    vuJars.map((jar, vu) =>
      (async () => {
        for (let i = 0; i < ITERS; i += 1) {
          const date = new Date(Date.now() + (1 + ((vu + i) % 14)) * 86_400_000)
            .toISOString()
            .slice(0, 10);
          const t0 = performance.now();
          const res = await api(jar, `/v1/availability/slots?date=${date}&durationMin=50`);
          slotsPhase.record(Math.round(performance.now() - t0));
          if (!res.ok) slotsPhase.error(`http-${res.status}`);
          await new Promise((r) => setTimeout(r, (vu % 5) * 3));
        }
      })(),
    ),
  );

  // -------------------------------------------- fase 4: agendamento real
  // Fluxo do usuário real: consultar a grade e agendar. A grade é RELIDA a
  // cada operação (o app refaz o GET antes de confirmar) — conflito 409 só
  // ocorre pela contenção genuína de dois VUs no mesmo horário no mesmo
  // instante, e é o comportamento CERTO do EXCLUDE (§9.2), não um erro.
  const bookingPhase = new Phase('agendar');
  const gradePhase = new Phase('grade+agendar');
  const slotsFor = async (jar, dayOffset) => {
    const date = new Date(Date.now() + dayOffset * 86_400_000).toISOString().slice(0, 10);
    const res = await api(jar, `/v1/availability/slots?date=${date}&durationMin=50`);
    if (!res.ok) return null;
    const body = await res.json();
    return body.slots.filter((s) => s.available);
  };
  await Promise.all(
    vuJars.map((jar, vu) =>
      (async () => {
        for (let i = 0; i < BOOKINGS; i += 1) {
          let booked = false;
          let hardError = false;
          for (let attempt = 0; attempt < 3 && !booked; attempt += 1) {
            // Dia rotativo; sem horário naquele dia é agenda cheia, não erro.
            const day = 1 + ((vu + i + attempt) % 14);
            const t0 = performance.now();
            const free = await slotsFor(jar, day);
            const gradeMs = Math.round(performance.now() - t0);
            if (free === null) {
              bookingPhase.error('grade-http');
              hardError = true;
              break;
            }
            gradePhase.record(gradeMs);
            if (free.length === 0) {
              gradePhase.note('dia-cheio');
              continue;
            }
            const slot = free[Math.floor(Math.random() * free.length)];
            const t1 = performance.now();
            const res = await api(jar, '/v1/appointments', {
              method: 'POST',
              headers: { 'idempotency-key': `load-${RUN}-${vu}-${i}-${attempt}` },
              body: JSON.stringify({ startsAt: slot.start, durationMin: 50 }),
            });
            const bookMs = Math.round(performance.now() - t1);
            if (res.ok) {
              bookingPhase.record(bookMs);
              booked = true;
            } else if (res.status === 409) {
              // Contenção real (dois VUs no mesmo horário) ou dia fechou entre
              // o GET e o POST — o EXCLUDE garantiu exatamente 1 vencedor.
              bookingPhase.note('conflito-409');
            } else if (res.status === 429) {
              bookingPhase.error('rate-limit-429');
              hardError = true;
              break;
            } else {
              bookingPhase.error(`http-${res.status}`);
              hardError = true;
              break;
            }
          }
          if (!booked && !hardError) bookingPhase.note('sem-horario');
        }
      })(),
    ),
  );

  // ------------------------------------------------------------- relatório
  console.log('\n[load-test] resultado por fase (latência em ms):');
  const results = [
    loginPhase.report(),
    catalogPhase.report(),
    slotsPhase.report(),
    gradePhase.report(),
    bookingPhase.report(),
  ];
  const booking = results.find((r) => r.name === 'agendar');
  const pass = booking.p95 < TARGET_P95_MS && booking.errors === 0;
  console.log(
    `\n[load-test] alvo declarado: agendamento p95 < ${TARGET_P95_MS} ms @ ${VUS} VUs → ` +
      `p95=${booking.p95} ms, erros=${booking.errors} → ${pass ? 'ATINGIDO' : 'NÃO ATINGIDO'}`,
  );
  console.log(
    '[load-test] ressalva: hardware compartilhado do sandbox — números valem como\n' +
      '             evidência de execução e ordem de grandeza, não como teto do sistema.',
  );
  process.exit(pass ? 0 : 1);
}

main().catch((err) => {
  console.error(`[load-test] falhou: ${err.message}`);
  process.exit(1);
});
