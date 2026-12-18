import type { TransportTrip } from '../../../shared/modules/transport-simulation.js';
import type { TicketOption } from '../api/transportSimulation';

/** Campos ajustados à mão na tela. Campo ausente usa o valor da opção de passagem escolhida. */
export interface TransportDraft {
  choice: number | null;
  fare?: string;
  travel?: string;
  transfer?: string;
  wait: string;
  transferCost: string;
}

export type TransportDraftField = 'fare' | 'travel' | 'transfer' | 'wait' | 'transferCost';

export function emptyDraft(waitMinutes: number): TransportDraft {
  return { choice: null, wait: formatDuration(waitMinutes), transferCost: '' };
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

/** Texto mostrado em cada campo: o que foi digitado ou o valor da opção escolhida. */
export function draftFields(draft: TransportDraft, option: TicketOption | undefined): Record<TransportDraftField, string> {
  return {
    fare: draft.fare ?? (option ? moneyField(option.fare) : ''),
    travel: draft.travel ?? formatDuration(option?.travelMinutes),
    transfer: draft.transfer ?? formatDuration(option?.transferMinutes),
    wait: draft.wait,
    transferCost: draft.transferCost
  };
}

export function fieldsToTrip(fields: Record<TransportDraftField, string>): TransportTrip {
  return {
    fare: parseMoney(fields.fare),
    travelMinutes: parseDuration(fields.travel),
    transferMinutes: parseDuration(fields.transfer),
    waitMinutes: parseDuration(fields.wait),
    transferCost: parseMoney(fields.transferCost)
  };
}

/** Campo preenchido que não dá para interpretar. Vazio não é erro: conta como zero ou deixa o modal sem cálculo. */
export function invalidFields(fields: Record<TransportDraftField, string>): Set<TransportDraftField> {
  const trip = fieldsToTrip(fields);
  const parsed: Record<TransportDraftField, number | null> = {
    fare: trip.fare, travel: trip.travelMinutes, transfer: trip.transferMinutes, wait: trip.waitMinutes, transferCost: trip.transferCost
  };
  return new Set((Object.keys(fields) as TransportDraftField[]).filter(key => fields[key].trim() && parsed[key] === null));
}
