import type { TransportMode, TransportPath } from '../../../shared/modules/transport-simulation.js';
import type { TicketLeg, TicketOption, TicketTerminal } from '../api/transportSimulation';

/** Valores digitados numa opção. Os tempos de viagem e de traslado já vêm preenchidos com a estimativa; o preço, nunca. */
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

export function terminalLabel(terminal: TicketTerminal) {
  return terminal.iata ? `${terminal.city} (${terminal.iata})` : terminal.city;
}

export function routeLabel({ departure, arrival }: Pick<TicketLeg, 'departure' | 'arrival'>) {
  return `${terminalLabel(departure)} → ${terminalLabel(arrival)}`;
}

/** Limite da busca da Decolar da Livelo; com 9 ela responde "número de passageiros inválido" (21/12/2026). */
export const MAX_PLANE_PASSENGERS = 8;

export function searchPassengers(teamSize: number) {
  return Math.min(Math.max(teamSize, 1), MAX_PLANE_PASSENGERS);
}

function citySlug({ city, state }: TicketTerminal) {
  return `${city} ${state}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// Na ClickBus, São Paulo só abre com todos os terminais.
function clickBusSlug(terminal: TicketTerminal) {
  const slug = citySlug(terminal);
  return slug === 'sao-paulo-sp' ? 'sao-paulo-sp-todos' : slug;
}

/**
 * Busca do trecho nos sites onde a empresa compra, já na data da viagem e, no avião, com os passageiros. Endereços
 * conferidos nos sites em 21/12/2026. Cidade que o site de ônibus não conhece abre a página dele sem a busca.
 */
export function purchaseLinks(mode: TransportMode, leg: Pick<TicketLeg, 'departure' | 'arrival'>, date: string, teamSize: number): Array<{ site: string; url: string }> {
  const { departure, arrival } = leg;
  if (mode === 'PLANE') {
    return [{ site: 'Livelo', url: `https://livelo.viagens.decolar.com/shop/flights/results/oneway/${departure.iata}/${arrival.iata}/${date}/${searchPassengers(teamSize)}/0/0` }];
  }
  const [year, month, day] = date.split('-');
  return [
    { site: 'ClickBus', url: `https://www.clickbus.com.br/onibus/${clickBusSlug(departure)}/${clickBusSlug(arrival)}?departureDate=${date}` },
    { site: 'Quero Passagem', url: `https://queropassagem.com.br/onibus/${citySlug(departure)}-para-${citySlug(arrival)}?ida=${day}-${month}-${year}` }
  ];
}

/** Texto de cada campo da opção: o digitado ou, nos tempos, a estimativa. A passagem é sempre digitada. */
export function draftFields(draft: TransportDraft, option: TicketOption | undefined, index = draft.choice): Record<TransportDraftField, string> {
  const edits = draft.edits[index] || {};
  return {
    fare: edits.fare ?? '',
    travel: edits.travel ?? formatDuration(option?.estimatedMinutes),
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

/** O que falta na opção para ela entrar na conta; null quando não falta nada. */
export function missingText(fields: Record<TransportDraftField, string>) {
  const missing = [fields.fare.trim() ? null : 'preço', fields.travel.trim() ? null : 'tempo'].filter(Boolean);
  return missing.length ? `Falta ${missing.join(' e ')}` : null;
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
