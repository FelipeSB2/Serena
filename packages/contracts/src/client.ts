/**
 * Cliente HTTP mínimo das SPAs: cookies HttpOnly de sessão (`credentials: 'include'`),
 * JSON e tradução de erros problem+json (RFC 9457) para `ApiError`.
 * Sem regra de negócio — apenas transporte (D-W-6).
 */
import { problemDetailsSchema, type ProblemDetails } from './index';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: ProblemDetails,
  ) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
  }

  get code(): string | undefined {
    return this.problem.code;
  }
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Headers extras (ex.: Idempotency-Key em comandos sensíveis, seção 10). */
  headers?: Record<string, string>;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: {
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(options.headers ?? {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const payload: unknown = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const parsed = problemDetailsSchema.safeParse(payload);
    if (parsed.success) throw new ApiError(response.status, parsed.data);
    throw new ApiError(response.status, {
      type: 'about:blank',
      title: `Erro HTTP ${response.status}`,
      status: response.status,
    });
  }

  return payload as T;
}
