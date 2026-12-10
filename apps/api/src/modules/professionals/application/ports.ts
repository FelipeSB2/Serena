/**
 * Portas do módulo `professionals`. Os casos de uso recebem estas interfaces; o módulo
 * escolhe os adapters (repositório PG) e o composition root liga as portas externas
 * (UserDirectory → identity, padrão ADR-0005 §7).
 */
import type { Professional, ProfessionalStatus } from '../domain/professional';

export interface ProfessionalRepository {
  /** Idempotente: false quando já existe tenant para o user (UNIQUE(user_id)). */
  insert(
    p: {
      id: string;
      userId: string;
      displayName: string;
      registryCode: string | null;
      timezone: string;
      status: ProfessionalStatus;
    },
    now: Date,
  ): Promise<boolean>;
  findById(id: string): Promise<Professional | null>;
  findByUserId(userId: string): Promise<Professional | null>;
  /** D-F1.5-11: ids dos tenants ATIVOS (autocadastro de paciente detecta ambiguidade). */
  listActiveIds(): Promise<string[]>;
  /**
   * Edição otimista do perfil: retorna false se a `expectedVersion` não bate mais
   * (edição concorrente). `patch.timezone` quando presente dispara o evento de fuso.
   * `registrySet` distingue "limpar o registro" (true + null) de "não tocar".
   */
  updateProfile(
    id: string,
    expectedVersion: number,
    patch: {
      displayName?: string;
      registryCode?: string | null;
      registrySet?: boolean;
      timezone?: string;
    },
    now: Date,
  ): Promise<Professional | null>;
  setStatus(id: string, status: ProfessionalStatus, now: Date): Promise<void>;
}

/** Porta estrutural professionals → identity (composition root faz a ligação). */
export interface UserDirectory {
  /** Dados mínimos para validar o candidato a tenant; null se o usuário não existe. */
  getUserForProfessional(
    userId: string,
  ): Promise<{ id: string; role: string; status: string } | null>;
}
