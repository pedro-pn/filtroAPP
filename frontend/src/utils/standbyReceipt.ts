// Recibo da revisão da sugestão de standby, gravado no RDO e nos rascunhos. Fica separado de
// standbySuggestion.ts para que telas que só leem rascunhos (gestor, início) não carreguem a análise.

/**
 * Recibo da revisão. Versão 2: a chave vem dos horários/durações identificados (não do texto), para que
 * a mesma análise feita pela IA e pelas palavras-chave coincida. Versão 1 (antiga) é conferida pela chave legada.
 */
export interface StandbyReviewReceipt {
  version: 1 | 2;
  sourceKey: string;
  standby: boolean;
  totalMinutes: number;
  deductedBreakMinutes: number;
  /** Minutos classificados como pausa por nossa conta (ausente em recibos antigos = 0). */
  internalMinutes?: number;
  /**
   * Impressão das anotações e da jornada revisadas (o mesmo pedido enviado à IA). Enquanto não mudarem, a revisão
   * continua valendo, mesmo que uma nova análise da IA extraia as pausas de outro jeito. Ausente antes de 2026-12-07.
   */
  textKey?: string;
}

export function readStandbyReviewReceipt(value: unknown): StandbyReviewReceipt | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if ((record.version !== 1 && record.version !== 2) || typeof record.sourceKey !== 'string' || !/^[0-9a-f]{16}$/.test(record.sourceKey)
    || typeof record.standby !== 'boolean' || !Number.isInteger(record.totalMinutes)
    || Number(record.totalMinutes) < 0 || Number(record.totalMinutes) >= 1440
    || !Number.isInteger(record.deductedBreakMinutes) || Number(record.deductedBreakMinutes) < 0
    || Number(record.deductedBreakMinutes) >= 1440 || record.standby !== (Number(record.totalMinutes) > 0)) return null;
  if (record.internalMinutes !== undefined && (!Number.isInteger(record.internalMinutes)
    || Number(record.internalMinutes) < 0 || Number(record.internalMinutes) >= 1440)) return null;
  if (record.textKey !== undefined && (typeof record.textKey !== 'string' || !/^[0-9a-f]{16}$/.test(record.textKey))) return null;
  return record as unknown as StandbyReviewReceipt;
}
