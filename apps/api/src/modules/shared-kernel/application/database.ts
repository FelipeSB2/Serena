/** Resultado mínimo de uma consulta (independente de driver). */
export interface QueryResult<R> {
  rows: R[];
  rowCount: number;
}

/**
 * Porta de acesso SQL. Dentro de `TransactionManager.run`, as consultas participam
 * IMPLICITAMENTE da transação corrente — módulos compartilham a transação sem expor o driver.
 */
export interface Database {
  query<R = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<QueryResult<R>>;
}
