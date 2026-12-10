import type { JobRegistry, Logger } from '../../modules/shared-kernel/public-api';

/**
 * Executa os jobs do registro em intervalos fixos, sem sobreposição do mesmo job neste processo
 * (setTimeout encadeado) e com parada graciosa (aguarda execuções em andamento).
 * Entre processos, a segurança vem dos próprios jobs (idempotentes + SKIP LOCKED).
 */
export class JobScheduler {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private stopped = true;

  constructor(
    private readonly registry: JobRegistry,
    private readonly logger: Logger,
  ) {}

  start(): void {
    this.stopped = false;
    for (const job of this.registry.all()) this.schedule(job.name, 0);
    this.logger.info('jobs.started', { jobs: this.registry.all().map((j) => j.name) });
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    await Promise.allSettled([...this.inFlight.values()]);
  }

  /** Executa um job agora (usado em testes e runbooks). */
  async runOnce(name: string): Promise<void> {
    const job = this.registry.get(name);
    if (!job) throw new Error(`Job desconhecido: ${name}`);
    await job.run();
  }

  private schedule(name: string, delayMs: number): void {
    if (this.stopped) return;
    const timer = setTimeout(() => {
      const job = this.registry.get(name);
      if (!job || this.stopped) return;
      const execution = job
        .run()
        .catch((error: unknown) => {
          this.logger.error('jobs.failed', {
            job: name,
            error: error instanceof Error ? error.message : String(error),
          });
        })
        .finally(() => {
          this.inFlight.delete(name);
          this.schedule(name, job.intervalMs);
        });
      this.inFlight.set(name, execution);
    }, delayMs);
    this.timers.set(name, timer);
  }
}
