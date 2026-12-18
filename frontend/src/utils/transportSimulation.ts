import type { TransportMode, TransportPath } from '../../../shared/modules/transport-simulation.js';
import type { TicketOption } from '../api/transportSimulation';

/** Valores ajustados à mão numa opção. Campo ausente usa o valor encontrado na busca. */
export interface TransportOptionEdits {
  fare?: string;
  travel?: string;
  transfer?: string;
  transferCost?: string;
}

/**
 * Ajustes de um modal. Todas as opções entram no cálculo; "choice" só diz qual aparece nos campos. Sem opção
 * encontrada, a posição 0 é a passagem informada à mão.
 */
export interface TransportDraft {
  choice: number;
  edits: Record<number, TransportOptionEdits>;
  wait: string;
}

export type TransportOptionField = keyof TransportOptionEdits;
export type TransportDraftField = TransportOptionField | 'wait';

export function emptyDraft(waitMinutes: number): TransportDraft {
  return { choice: 0, edits: {}, wait: formatDuration(waitMinutes) };
}

export function formatDuration(minutes: number | null | undefined) {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '';
  const total = Math.round(minutes);
  return `${Math.floor(total / 60)}h${String(total % 60).padStart(2, '0')}`;
}

/** Aceita "18h30", "18:30", "18h", "18" (horas) e "45min". Null quando não dá para entender. */
export function parseDuration(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, '');
  const onlyMinutes = /^(\d{1,4})m(?:in)?$/.exec(text);
  if (onlyMinutes) return Number(onlyMinutes[1]);
  const match = /^(\d{1,3})(?:(?:h|:)(\d{1,2})?(?:m|min)?)?$/.exec(text);
  if (!match || Number(match[2] || 0) > 59) return null;
  return Number(match[1]) * 60 + Number(match[2] || 0);
}

/** Aceita "1.234,56", "1234,56" e "1234.56". Null quando vazio ou inválido. */
export function parseMoney(value: string): number | null {
  const text = value.trim().replace(/^r\$\s*/i, '');
  const normalized = text.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replaceAll('.', '').replace(',', '.') : text;
  return /^\d+(\.\d{1,2})?$/.test(normalized) ? Number(normalized) : null;
}

export function formatMoney(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function moneyField(value: number) {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Texto de cada campo da opção: o que foi digitado ou o valor encontrado na busca. */
export function draftFields(draft: TransportDraft, option: TicketOption | undefined, index = draft.choice): Record<TransportDraftField, string> {
  const edits = draft.edits[index] || {};
  return {
    fare: edits.fare ?? (option ? moneyField(option.fare) : ''),
    travel: edits.travel ?? formatDuration(option?.travelMinutes),
    transfer: edits.transfer ?? formatDuration(option?.transferMinutes),
    transferCost: edits.transferCost ?? '',
    wait: draft.wait
  };
}

export function fieldsToPath(key: string, mode: TransportMode, fields: Record<TransportDraftField, string>): TransportPath {
  return {
    key,
    mode,
    fare: parseMoney(fields.fare),
    travelMinutes: parseDuration(fields.travel),
    transferMinutes: parseDuration(fields.transfer),
    waitMinutes: parseDuration(fields.wait),
    transferCost: parseMoney(fields.transferCost)
  };
}

/** Campo preenchido que não dá para interpretar. Vazio não é erro: conta como zero ou deixa a opção sem cálculo. */
export function invalidFields(fields: Record<TransportDraftField, string>): Set<TransportDraftField> {
  const path = fieldsToPath('x', 'BUS', fields);
  const parsed: Record<TransportDraftField, number | null> = {
    fare: path.fare, travel: path.travelMinutes, transfer: path.transferMinutes, wait: path.waitMinutes, transferCost: path.transferCost
  };
  return new Set((Object.keys(fields) as TransportDraftField[]).filter(key => fields[key].trim() && parsed[key] === null));
}

/** Opções do modal que dá para calcular (com passagem e tempo de viagem válidos), já com os ajustes. */
export function modePaths(mode: TransportMode, options: readonly TicketOption[], draft: TransportDraft): TransportPath[] {
  const paths: TransportPath[] = [];
  for (let index = 0; index < Math.max(options.length, 1); index += 1) {
    const fields = draftFields(draft, options[index], index);
    const path = fieldsToPath(`${mode}:${index}`, mode, fields);
    if (path.fare === null || !path.travelMinutes || invalidFields(fields).size) continue;
    paths.push({ ...path, transferMinutes: path.transferMinutes ?? 0, waitMinutes: path.waitMinutes ?? 0, transferCost: path.transferCost ?? 0 });
  }
  return paths;
}
