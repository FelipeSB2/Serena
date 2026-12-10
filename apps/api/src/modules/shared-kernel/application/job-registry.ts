export interface JobDefinition {
  /** Nome único e estável (aparece em logs e métricas). */
  name: string;
  intervalMs: number;
  /** Deve ser IDEMPOTENTE: pode rodar duas vezes, em dois processos, sem duplicar efeitos. */
  run(): Promise<void>;
}

/** Registro central de jobs periódicos (M17 `platform`). Cada módulo registra os seus; o scheduler executa. */
export class JobRegistry {
  private readonly jobs = new Map<string, JobDefinition>();

  register(job: JobDefinition): void {
    if (this.jobs.has(job.name)) throw new Error(`Job duplicado: ${job.name}`);
    this.jobs.set(job.name, job);
  }

  all(): JobDefinition[] {
    return [...this.jobs.values()];
  }

  get(name: string): JobDefinition | undefined {
    return this.jobs.get(name);
  }
}
