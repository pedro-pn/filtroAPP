import { calculateWorkedMinutes, formatReportMinutes, parseDurationToMinutes } from './reportOvertime';
import { readStandbyReviewReceipt, type StandbyReviewReceipt } from './standbyReceipt';

export { readStandbyReviewReceipt, type StandbyReviewReceipt };

/**
 * `standby` = paralisação por conta do cliente (aparece no RDO).
 * `internalStandby` = pausa por nossa conta (falha de equipamento, acidente...): só uso interno, nunca vai ao RDO.
 */
export interface StandbyFields {
  standby: boolean;
  standbyDuration: string;
  standbyMotivo: string;
  internalStandby: boolean;
  internalStandbyDuration: string;
  internalStandbyMotivo: string;
  standbySuggestionReview?: StandbyReviewReceipt | null;
}

export type PauseResponsibility = 'client' | 'internal' | 'both';

/** 'ai' = pausas extraídas pelo GPT no backend; 'local' = palavras-chave (IA indisponível ou com falha). */
export type StandbyAnalysisMethod = 'ai' | 'local';

export interface StandbyBreak {
  id: 'day' | 'night';
  label: string;
  minutes: number;
  maxOverlapMinutes: number;
}

export interface StandbyReportInput extends StandbyFields {
  dailyDescription: string;
  services: { data: Record<string, unknown> }[];
  arrivalTime: string;
  departureTime: string;
  lunchBreak: string;
  /** Somente turno noturno: chegada, saída e intervalo acima são do turno noturno. */
  somenteNoturno?: boolean;
  noturno: boolean;
  noturnoStart: string;
  noturnoEnd: string;
  noturnoInterval: string;
}

export interface StandbyEvidence {
  source: string;
  text: string;
  minutes: number | null;
  responsibility?: 'client' | 'internal' | null;
}

export interface StandbySuggestion {
  key: string;
  /** Impressão das anotações e da jornada analisadas; vai para o recibo (ver StandbyReviewReceipt.textKey). */
  textKey: string;
  totalMinutes: number | null;
  duration: string;
  reason: string;
  evidence: StandbyEvidence[];
  warnings: string[];
  breaks: StandbyBreak[];
  /** Responsabilidade inferida pelo texto; null quando não há pista suficiente (o colaborador escolhe). */
  responsibility: PauseResponsibility | null;
  /** Minutos sugeridos como "nossa conta" quando a responsabilidade é mista e os trechos têm duração clara. */
  internalMinutes: number | null;
  method: StandbyAnalysisMethod;
  /** O standby atual veio de uma sugestão anterior e as anotações mudaram depois disso. */
  stale: boolean;
  /** As anotações não mencionam mais pausas: a sugestão é remover o standby aplicado antes. */
  clears: boolean;
  /** Há pausa sem tempo definido: o total sugerido cobre só as pausas com horário ou duração. */
  partial: boolean;
}

/** Pausa extraída pelo GPT (POST /standby-analise), já validada pelo backend. */
export interface StandbyAnalysisPause {
  fonte: number;
  trecho: string;
  inicio: string | null;
  fim: string | null;
  duracaoMinutos: number | null;
  diaInteiro: boolean;
  resumoDoTotal: boolean;
  tempoIncerto: boolean;
  /** Consequência ou detalhamento da pausa anterior (sem tempo próprio): vai para os trechos e o motivo, sem somar. */
  continuacao?: boolean;
  responsabilidade: 'cliente' | 'nossa_conta' | 'indefinida';
}

interface AnalysisShift { entrada: string | null; saida: string | null; intervalo: string | null }

export interface StandbyAnalysisRequest {
  fontes: { indice: number; nome: string; texto: string }[];
  jornada: { diurna: AnalysisShift | null; noturna: AnalysisShift | null };
}

type Interval = [number, number];
interface Occurrence extends StandbyEvidence {
  intervals: Interval[];
  fullDay: boolean;
  summary: boolean;
  continuation?: boolean;
}

function fold(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[–—]/g, '-');
}

const pause = /\b(?:stand\s*-?\s*by|parad[oa]s?|paramos|parou|parali[sz]ad[oa]s?|parali[sz]ac(?:ao|oes)|pausas?|aguard(?:ando|amos|ou|o)|esper(?:a|ando|amos|ou)|interrupc(?:ao|oes)|interrompid[oa]s?|suspens[oa]s?|inativ[oa]s?|ocios[oa]s?|sem (?:liberacao|acesso|energia|frente de trabalho)|falta de (?:energia|liberacao|material)|queda (?:de|da|na) (?:energia|rede|tensao)|apagao|blecaute|blackout)\b/;
const routine = /\b(?:almoco|janta(?:r)?|refeic(?:ao|oes)|cafe|descanso|dds)\b/;
const technicalWait = /\b(?:cura|secagem|reacao|decantacao|tempo de contato|estabilizacao)\b/;
const negated = /\b(?:sem|nao (?:houve|ocorreu|ocorreram|tivemos|tiveram))\s+(?:nenhuma?\s+)?(?:paradas?|pausas?|paralisac(?:ao|oes)|interrupc(?:ao|oes)|stand\s*-?\s*by)\b|\bnao (?:ficamos|ficou|estivemos|estava|estavam)\s+parad[oa]s?\b/;
const uncertain = /\b(?:aproximad\w*|cerca de|mais ou menos|talvez|previst\w*|previsao|amanha|ontem|dia anterior|semana passada|poder\w*|dever\w*|se houver)\b/;
const notCurrent = /\b(?:amanha|ontem|dia anterior|semana passada|previst\w*|previsao|se houver)\b/;
// Pistas de responsabilidade. Cliente: aguardando liberação/documentação/condições da planta.
// Nossa conta: falha/quebra de equipamento próprio, acidente, falta de recurso nosso.
const clientCause = /\b(?:pt|apr|pts|permiss(?:ao|oes) de trabalho|permiss\w*|liberac(?:ao|oes)|liberad[oa]|documentac\w*|documentos?|energia|frente de (?:servico|trabalho)|cliente|contratante|fiscal(?:izacao)?|operacao da (?:planta|unidade)|parada da (?:planta|unidade)|andaime|isolamento|bloqueio|raquete\w*|chuva|tempestade|descargas? atmosfericas?|alerta de raios?|acesso|integrac(?:ao|oes)|crach\w*)\b/;
const internalCause = /\b(?:falhas?(?! (?:de|na|no) (?:energia|rede|liberac\w*|cliente))|defeitos?|quebr\w*|pane|avaria\w*|vazamentos?|manutenc(?:ao|oes) corretiva|conserto|reparo|acidentes?|incidentes?|nosso equipamento|nossos equipamentos|nossa equipe|equipamento (?:da filtrovali|nosso|proprio)|falta de (?:ferramenta|epi|insumo|combustivel|oleo|elemento filtrante)|bomba (?:parou|travou|queimou)|motor (?:parou|travou|queimou)|gerador|compressor (?:parou|travou|queimou)|mangueira (?:rompeu|estourou)|atraso (?:da|de) (?:nossa )?equipe)\b/;

export function classifyPauseResponsibility(text: string): 'client' | 'internal' | null {
  const normalized = fold(text);
  const client = clientCause.test(normalized);
  const internal = internalCause.test(normalized);
  return client === internal ? null : client ? 'client' : 'internal';
}

const fullDay = /\b(?:dia (?:todo|inteiro)|tod[oa] (?:o dia|a jornada)|durante tod[oa] (?:o dia|a jornada))\b/;
const numbers: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6,
  sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
  quinze: 15, vinte: 20, trinta: 30, quarenta: 40, quarentaecinco: 45, cinquenta: 50
};
const numberPattern = `(?:\\d+(?:[.,]\\d+)?|${Object.keys(numbers).join('|')})`;
const compactDurationPattern = new RegExp(`\\b(${numberPattern})h(\\d{1,2})(?:min(?:utos)?|m)?\\b`, 'g');
const durationPattern = new RegExp(`\\b(?:(${numberPattern})\\s*(?:horas?|hrs?|h)\\b(?:\\s*(?:e\\s*)?(meia\\b|(${numberPattern})\\s*(?:minutos?|mins?|min|m)\\b))?|(${numberPattern})\\s*(?:minutos?|mins?|min)\\b|meia\\s+hora\\b)`, 'g');
const clockPattern = '\\d{1,2}(?:\\s*[:h]\\s*\\d{2}(?::00)?\\s*h?|\\s*h(?:oras?)?)?';
const intervalPattern = new RegExp(`(?<![\\d:.,/])(?:(das?|entre)(?:\\s+as)?\\s+)?(${clockPattern})\\s*(as|a|ate|e|-)\\s*(?:as\\s+)?(${clockPattern})(?![\\d:h/]|[.,]\\d)`, 'g');

function numberValue(value: string) {
  return numbers[value] ?? Number(value.replace(',', '.'));
}

function clockMinutes(value: string): number | null {
  const match = /^(\d{1,2})(?:\s*[:h]\s*(\d{2})(?::00)?)?\s*(?:h(?:oras?)?)?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

function intervalsIn(text: string): Interval[] {
  const intervals: Interval[] = [];
  for (const match of text.matchAll(intervalPattern)) {
    // Bare numbers only denote clocks with an explicit "das/entre" prefix.
    if (!match[1] && !/[:h]/.test(match[2]) && !/[:h]/.test(match[4])) continue;
    if (match[3] === 'e' && match[1] !== 'entre') continue;
    const start = clockMinutes(match[2]);
    const end = clockMinutes(match[4]);
    if (start === null || end === null || start === end) continue;
    if (end > start) intervals.push([start, end]);
    else intervals.push([start, 1440], [0, end]);
  }
  return intervals;
}

function unionMinutes(intervals: Interval[]) {
  let total = 0;
  let previousEnd = -1;
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, end - Math.max(start, previousEnd));
    previousEnd = Math.max(previousEnd, end);
  }
  return total;
}

function durationsIn(text: string) {
  const values: number[] = [];
  const clockPrefix = (index: number) => /\b(?:as|das|a|ate|desde|apos)\s*$/.test(text.slice(0, index));
  const remaining = text.replace(compactDurationPattern, (match, hours: string, minutes: string, index: number) => {
    if (!clockPrefix(index)) values.push(Number(minutes) < 60 ? numberValue(hours) * 60 + Number(minutes) : NaN);
    return ' '.repeat(match.length);
  });
  for (const match of remaining.matchAll(durationPattern)) {
    if (clockPrefix(match.index)) continue;
    if (match[1]) values.push(numberValue(match[1]) * 60 + (match[2] === 'meia' ? 30 : match[3] ? numberValue(match[3]) : 0));
    else values.push(match[4] ? numberValue(match[4]) : 30);
  }
  // A colon-formatted duration needs a duration label; a lone clock is insufficient.
  for (const match of text.matchAll(/\b(?:por|durante|total(?: de)?(?: stand\s*-?\s*by(?: de)?)?|tempo(?: total)?(?: de)?|parada\s*:|pausa\s*:|stand\s*-?\s*by\s*:)\s*(\d{1,2}:[0-5]\d)(?::00)?\b/g)) {
    values.push(parseDurationToMinutes(match[1]));
  }
  return values;
}

function workedMinutes(input: StandbyReportInput) {
  return calculateWorkedMinutes(input.arrivalTime, input.departureTime, input.lunchBreak)
    + (input.noturno ? calculateWorkedMinutes(input.noturnoStart, input.noturnoEnd, input.noturnoInterval) : 0);
}

function possibleBreaks(input: StandbyReportInput, intervals: Interval[]): StandbyBreak[] {
  const shifts = [
    { id: 'day' as const, label: input.somenteNoturno ? 'Intervalo de janta' : 'Intervalo de almoço', duration: input.lunchBreak, start: input.arrivalTime, end: input.departureTime },
    ...(input.noturno ? [{ id: 'night' as const, label: 'Intervalo noturno', duration: input.noturnoInterval, start: input.noturnoStart, end: input.noturnoEnd }] : [])
  ];
  return shifts.flatMap(shift => {
    const minutes = parseDurationToMinutes(shift.duration);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes >= 1440) return [];
    const start = clockMinutes(shift.start);
    const end = clockMinutes(shift.end);
    const windows: Interval[] = start === null || end === null ? [[0, 1440]]
      : end >= start ? [[start, end]] : [[start, 1440], [0, end]];
    const overlaps: Interval[] = intervals.flatMap(([from, to]) => windows
      .map(([shiftStart, shiftEnd]): Interval => [Math.max(from, shiftStart), Math.min(to, shiftEnd)])
      .filter(([from, to]) => to > from));
    const maxOverlapMinutes = Math.min(minutes, unionMinutes(overlaps));
    return maxOverlapMinutes > 0 ? [{ id: shift.id, label: shift.label, minutes, maxOverlapMinutes }] : [];
  });
}

function sourceFingerprint(value: string) {
  let hash = 14695981039346656037n;
  for (let index = 0; index < value.length; index++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(index))) * 1099511628211n);
  }
  return hash.toString(16).padStart(16, '0');
}

/** Missing choices and impossible overlaps never produce an automatic net duration. */
export function standbyMinutesAfterBreaks(suggestion: StandbySuggestion, deductions: Partial<Record<StandbyBreak['id'], number>>) {
  if (suggestion.totalMinutes === null) return null;
  let deducted = 0;
  for (const option of suggestion.breaks) {
    const value = deductions[option.id];
    if (value === undefined || !Number.isInteger(value) || value < 0 || value > option.maxOverlapMinutes) return null;
    deducted += value;
  }
  return deducted <= suggestion.totalMinutes ? suggestion.totalMinutes - deducted : null;
}

/**
 * Divide o total revisado entre standby do cliente (RDO) e pausa por nossa conta (interno).
 * `internalDuration` só é usado quando a responsabilidade é mista ("both").
 */
export function reviewedStandbyFields(
  suggestion: StandbySuggestion,
  duration: string,
  reason: string,
  deductedBreakMinutes: number,
  responsibility: PauseResponsibility = 'client',
  internalDuration = ''
): StandbyFields {
  const totalMinutes = parseDurationToMinutes(duration);
  const internalMinutes = totalMinutes <= 0 ? 0
    : responsibility === 'internal' ? totalMinutes
    : responsibility === 'both' ? Math.min(totalMinutes, Math.max(0, parseDurationToMinutes(internalDuration) || 0))
    : 0;
  const clientMinutes = totalMinutes > 0 ? totalMinutes - internalMinutes : 0;
  const text = reason.trim();
  return {
    standby: clientMinutes > 0,
    standbyDuration: clientMinutes > 0 ? formatReportMinutes(clientMinutes) : '',
    standbyMotivo: clientMinutes > 0 ? text : '',
    internalStandby: internalMinutes > 0,
    internalStandbyDuration: internalMinutes > 0 ? formatReportMinutes(internalMinutes) : '',
    internalStandbyMotivo: internalMinutes > 0 ? text : '',
    standbySuggestionReview: {
      version: 2, sourceKey: suggestion.key, standby: clientMinutes > 0, totalMinutes: clientMinutes, deductedBreakMinutes, internalMinutes,
      textKey: suggestion.textKey
    }
  };
}

function standbySources(input: StandbyReportInput) {
  return [
    { source: 'Atividades do dia', text: input.dailyDescription || '' },
    ...input.services.map((service, index) => ({
      source: `Observações do serviço ${index + 1}`,
      text: String(service.data.notes || service.data['Observações'] || service.data.Observacoes || '')
    }))
  ];
}

function clockText(value: string) {
  const minutes = clockMinutes(value || '');
  return minutes === null ? null : formatReportMinutes(minutes);
}

function durationText(value: string) {
  const minutes = parseDurationToMinutes(value || '');
  return Number.isInteger(minutes) && minutes >= 0 && minutes < 1440 ? formatReportMinutes(minutes) : null;
}

/** O que vai para o GPT: só as anotações com texto e a jornada normalizada. Null quando não há anotação. */
export function standbyAnalysisRequest(input: StandbyReportInput): StandbyAnalysisRequest | null {
  const fontes = standbySources(input)
    .map((item, indice) => ({ indice, nome: item.source, texto: item.text.trim() }))
    .filter(item => item.texto);
  if (!fontes.length) return null;
  const principal = { entrada: clockText(input.arrivalTime), saida: clockText(input.departureTime), intervalo: durationText(input.lunchBreak) };
  if (input.somenteNoturno) return { fontes, jornada: { diurna: null, noturna: principal } };
  return {
    fontes,
    jornada: {
      diurna: principal,
      noturna: input.noturno
        ? { entrada: clockText(input.noturnoStart), saida: clockText(input.noturnoEnd), intervalo: durationText(input.noturnoInterval) }
        : null
    }
  };
}

/** Identificação local por palavras-chave: reserva quando a análise por IA não está disponível. */
function localOccurrences(input: StandbyReportInput): Occurrence[] {
  const occurrences: Occurrence[] = [];
  const seen = new Set<string>();
  const worked = workedMinutes(input);

  for (const { source, text } of standbySources(input)) {
    // Preserve clock/decimal punctuation. Each line/sentence carries its own pause context.
    for (const fragment of text.split(/[;\n]+|[.!?](?:\s+|$)|\bmas\b/i)) {
      const excerpt = fragment.trim();
      const normalized = fold(excerpt);
      if (!pause.test(normalized) || negated.test(normalized) || notCurrent.test(normalized)) continue;
      if (/\b(?:termino|fim)\s*\/\s*pausa\b/.test(normalized)) continue;
      const routineContext = routine.test(normalized) || technicalWait.test(normalized);
      if (routineContext && !/\b(?:liberacao|energia|acesso|material|permissao|chuva|guindaste)\b/.test(normalized)) continue;
      const fingerprint = normalized.replace(/[^a-z0-9:]/g, '');
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);

      const intervals = intervalsIn(normalized);
      const durations = intervals.length ? [] : durationsIn(normalized);
      const allDay = fullDay.test(normalized);
      const mixedActivities = intervals.length > 1 && /\b(?:montagem|executad\w*|realizad\w*|limpeza|filtragem|flushing|circulacao|teste)\b/.test(normalized);
      const ambiguous = uncertain.test(normalized) || mixedActivities || routineContext;
      const minutes = ambiguous ? null
        : allDay ? worked || null
        : intervals.length ? unionMinutes(intervals)
        : durations.length === 1 && Number.isInteger(durations[0]) && durations[0] > 0 ? durations[0]
        : null;
      occurrences.push({ source, text: excerpt, minutes, intervals: ambiguous ? [] : intervals,
        fullDay: allDay && !ambiguous, summary: /\btotal\b/.test(normalized), responsibility: classifyPauseResponsibility(excerpt) });
    }
  }
  return occurrences;
}

/** Converte as pausas extraídas pelo GPT nas mesmas ocorrências da análise local; as contas seguem aqui. */
function analysisOccurrences(input: StandbyReportInput, pauses: StandbyAnalysisPause[]): Occurrence[] {
  const sources = standbySources(input);
  const worked = workedMinutes(input);
  let hasBase = false;
  return pauses.flatMap(item => {
    const origin = sources[item.fonte];
    if (!origin) return [];
    const responsibility = item.responsabilidade === 'cliente' ? 'client' as const : item.responsabilidade === 'nossa_conta' ? 'internal' as const : null;
    if (item.continuacao === true && hasBase) {
      return [{ source: origin.source, text: item.trecho, minutes: null, intervals: [], fullDay: false, summary: false, continuation: true, responsibility }];
    }
    hasBase = true;
    const start = clockMinutes(item.inicio || '');
    const end = clockMinutes(item.fim || '');
    const intervals: Interval[] = start === null || end === null || start === end ? []
      : end > start ? [[start, end]] : [[start, 1440], [0, end]];
    const ambiguous = item.tempoIncerto;
    const minutes = ambiguous ? null
      : item.diaInteiro ? worked || null
      : intervals.length ? unionMinutes(intervals)
      : Number.isInteger(item.duracaoMinutos) && Number(item.duracaoMinutos) > 0 ? Number(item.duracaoMinutos)
      : null;
    return [{
      source: origin.source,
      text: item.trecho,
      minutes,
      intervals: ambiguous ? [] : intervals,
      fullDay: item.diaInteiro && !ambiguous,
      summary: item.resumoDoTotal,
      responsibility
    }];
  });
}

/** Soma, sobreposição, resumo do total e limites da jornada: igual para IA e palavras-chave. */
function aggregateOccurrences(input: StandbyReportInput, allOccurrences: Occurrence[], { allowPartial = true } = {}) {
  // Continuações descrevem a mesma parada da pausa anterior: não somam nem pedem tempo próprio.
  const occurrences = allOccurrences.filter(item => !item.continuation);
  const worked = workedMinutes(input);
  const warnings: string[] = [];
  const details = occurrences.filter(item => !item.summary);
  const summaries = occurrences.filter(item => item.summary);
  const listed = details.length ? details : summaries;
  // Pausa sem tempo não apaga o tempo das que têm horário ou duração: o total parcial vem preenchido, com aviso
  // para completar. Só fica vazio quando nenhuma pausa tem tempo.
  const timed = listed.filter(item => item.minutes !== null);
  const partial = allowPartial && timed.length > 0 && timed.length < listed.length;
  const counted = partial ? timed : listed;
  const intervals = counted.flatMap(item => item.intervals);
  const durations = counted.filter(item => !item.intervals.length && !item.fullDay);
  let totalMinutes: number | null;

  if (!occurrences.length) {
    totalMinutes = null;
  } else if (counted.some(item => item.minutes === null)) {
    warnings.push('Há menção de pausa sem duração clara ou com contexto ambíguo. Confira os trechos e informe o tempo total.');
    totalMinutes = null;
  } else if (counted.some(item => item.fullDay)) {
    totalMinutes = worked || null;
  } else if (intervals.length && durations.length) {
    warnings.push('Há pausas com horários e outras apenas com duração. Confira possíveis sobreposições e informe o total.');
    totalMinutes = null;
  } else if (!details.length && summaries.length > 1) {
    const totals = new Set(summaries.map(item => item.minutes));
    totalMinutes = totals.size === 1 ? summaries[0].minutes : null;
  } else {
    totalMinutes = intervals.length ? unionMinutes(intervals) : durations.reduce((sum, item) => sum + (item.minutes || 0), 0);
  }

  if (details.length && summaries.some(item => item.minutes === null || item.minutes !== totalMinutes)) {
    warnings.push('O total descrito diverge das pausas identificadas. Confira o tempo total antes de aplicar.');
    totalMinutes = null;
  }
  const breaks = totalMinutes !== null && intervals.length > 0 && durations.length === 0 && !counted.some(item => item.fullDay)
    ? possibleBreaks(input, intervals) : [];
  const possibleDeduction = breaks.reduce((sum, option) => sum + option.maxOverlapMinutes, 0);
  if (totalMinutes !== null && (totalMinutes <= 0 || totalMinutes >= 1440 || (worked > 0 && totalMinutes - possibleDeduction > worked))) {
    warnings.push('O tempo identificado excede a jornada informada ou o limite do campo. Confira horários e duração.');
    totalMinutes = null;
  }
  if (partial && totalMinutes !== null) {
    warnings.push('Há pausa sem tempo definido nas anotações. O total sugerido considera só os trechos com horário ou duração; acrescente o tempo restante, se houver.');
  }
  if (occurrences.length && totalMinutes === null && !warnings.length) warnings.push('Confira os tempos descritos e informe o total das pausas.');
  return { totalMinutes, warnings, breaks, partial: partial && totalMinutes !== null };
}

function scheduleKey(input: StandbyReportInput) {
  return [clockMinutes(input.arrivalTime), clockMinutes(input.departureTime), parseDurationToMinutes(input.lunchBreak), input.noturno,
    ...(input.noturno ? [clockMinutes(input.noturnoStart), clockMinutes(input.noturnoEnd), parseDurationToMinutes(input.noturnoInterval)] : []),
    // Só entra na chave quando marcado: recibos de RDOs com turno diurno continuam válidos.
    ...(input.somenteNoturno ? ['somente-noturno'] : [])];
}

/**
 * Chave da versão 2: horários, durações e jornada (não o texto). Corrigir a redação de uma anotação não reabre a
 * revisão; mudar um horário, uma duração ou a jornada reabre.
 */
function analysisKey(input: StandbyReportInput, occurrences: Occurrence[], totalMinutes: number | null, breaks: StandbyBreak[]) {
  const items = occurrences.filter(item => !item.continuation)
    .map(item => JSON.stringify([item.intervals, item.minutes, item.fullDay, item.summary])).sort();
  return sourceFingerprint(JSON.stringify([2, items, totalMinutes, breaks, ...scheduleKey(input)]));
}

/**
 * Pausa com tempo escrito na anotação: horário ou duração. "A equipe ficou em standby" ou "parados o dia todo" dizem
 * que houve pausa, mas não quanto tempo; continuações não têm tempo próprio.
 */
function hasWrittenTime(item: Occurrence) {
  return !item.continuation && item.minutes !== null && !item.fullDay;
}

/** Chave da versão 2 considerando só as pausas com tempo escrito (ver hasWrittenTime). */
function writtenTimeKey(input: StandbyReportInput, written: Occurrence[]) {
  const { totalMinutes, breaks } = aggregateOccurrences(input, written);
  return analysisKey(input, written, totalMinutes, breaks);
}

/** Chave da versão 2 pela identificação local (palavras-chave), para conferir recibos sem a impressão do texto. */
function localAnalysisKey(input: StandbyReportInput) {
  const occurrences = localOccurrences(input);
  const { totalMinutes, breaks } = aggregateOccurrences(input, occurrences);
  return analysisKey(input, occurrences, totalMinutes, breaks);
}

/** Impressão do que é analisado: as anotações com texto e a jornada, exatamente como vão para a IA. */
function analysisTextKey(input: StandbyReportInput) {
  return sourceFingerprint(JSON.stringify(standbyAnalysisRequest(input)));
}

/** Chave da versão 1 (recibos gravados antes da análise por IA), calculada como antes. */
function legacyStandbyKey(input: StandbyReportInput) {
  const occurrences = localOccurrences(input);
  // Regra da época dos recibos v1: qualquer pausa sem tempo deixava o total vazio.
  const { totalMinutes, breaks } = aggregateOccurrences(input, occurrences, { allowPartial: false });
  const evidence = occurrences.map(({ source, text, minutes }) => ({ source, text, minutes }));
  return sourceFingerprint(JSON.stringify([evidence, totalMinutes, breaks, ...scheduleKey(input)]));
}

/**
 * Motivo sugerido: só os trechos que o colaborador escreveu, sem palavras acrescentadas. Cada trecho vira uma frase
 * (inicial maiúscula e ponto final no lugar do ";" ou "," que sobrou do recorte).
 */
function standbyReason(occurrences: Occurrence[]) {
  return occurrences
    .map(item => item.text.trim().replace(/[\s;:,.-]+$/, ''))
    .filter(Boolean)
    .map(text => `${text.charAt(0).toLocaleUpperCase('pt-BR')}${text.slice(1)}${/[!?]$/.test(text) ? '' : '.'}`)
    .join(' ');
}

/**
 * Monta a sugestão a partir das pausas identificadas (pela IA ou pelas palavras-chave).
 * O standby já revisado não é reapresentado; se ele veio de uma sugestão e as anotações mudaram, a sugestão volta
 * atualizada — inclusive para remover o standby quando as anotações deixam de mencionar pausas.
 */
function buildStandbySuggestion(input: StandbyReportInput, occurrences: Occurrence[], method: StandbyAnalysisMethod): StandbySuggestion | null {
  const { totalMinutes, warnings, breaks, partial } = aggregateOccurrences(input, occurrences);
  const key = analysisKey(input, occurrences, totalMinutes, breaks);
  const textKey = analysisTextKey(input);
  const registered = input.standby ? parseDurationToMinutes(input.standbyDuration) : 0;
  const registeredInternal = input.internalStandby ? parseDurationToMinutes(input.internalStandbyDuration) : 0;
  const clientComplete = !input.standby || Boolean(input.standbyMotivo.trim());
  const internalComplete = !input.internalStandby || Boolean(input.internalStandbyMotivo.trim());
  const covered = registered + registeredInternal;
  // Standby já cadastrado vale sobre pausas sem tempo escrito: sem horário nem duração nas anotações, não há o que
  // conferir contra o cadastro, venha ele do colaborador ou de uma revisão anterior.
  const written = occurrences.filter(hasWrittenTime);
  if (covered > 0 && occurrences.length && !written.length) return null;
  const receipt = readStandbyReviewReceipt(input.standbySuggestionReview);
  // O standby atual é exatamente o que uma revisão anterior aplicou (não foi alterado à mão depois).
  const fromReview = receipt !== null && receipt.standby === input.standby && receipt.totalMinutes === registered
    && (receipt.internalMinutes ?? 0) === registeredInternal;
  const reviewedKey = receipt?.version === 1 ? legacyStandbyKey(input) : key;
  // A IA pode extrair as pausas do mesmo texto de outro jeito a cada análise. Por isso a revisão continua valendo
  // enquanto as anotações e a jornada forem as revisadas. Recibos anteriores à impressão do texto aceitam também a
  // leitura local, que é determinística. Com standby cadastrado, uma pausa sem tempo acrescentada depois da revisão
  // também não a desfaz: valem os horários e durações revisados.
  const reviewCurrent = fromReview && (receipt.sourceKey === reviewedKey
    || (covered > 0 && receipt.version === 2 && written.length < occurrences.filter(item => !item.continuation).length
      && receipt.sourceKey === writtenTimeKey(input, written))
    || (receipt.textKey
      ? receipt.textKey === textKey
      : method === 'ai' && receipt.version === 2 && receipt.sourceKey === localAnalysisKey(input)));
  if (reviewCurrent && clientComplete && internalComplete) return null;
  const stale = fromReview && !reviewCurrent;

  if (!occurrences.length) {
    if (!stale || covered <= 0) return null;
    // Remover o standby só é proposto se as palavras-chave também não acharem pausa: uma resposta vazia da IA, sozinha,
    // não apaga o que já foi revisado.
    if (method === 'ai' && localOccurrences(input).length) return null;
    return { key, textKey, totalMinutes: 0, duration: '00:00', reason: '', evidence: [], warnings: [], breaks: [],
      responsibility: null, internalMinutes: null, method, stale: true, clears: true, partial: false };
  }
  // A complete manual entry (cliente + nossa conta) already covering the detected total takes precedence.
  if (!stale && covered > 0 && clientComplete && internalComplete && (totalMinutes === null || covered >= totalMinutes)) return null;

  const evidence = occurrences.map(({ source, text, minutes, responsibility }) => ({ source, text, minutes, responsibility: responsibility ?? null }));
  // Trechos sem pista (ex.: "parados das 8h às 10h") não anulam os que indicam a causa.
  const classes = new Set(evidence.map(item => item.responsibility).filter(item => item !== null));
  const responsibility: PauseResponsibility | null = classes.size === 0 ? null
    : classes.size === 1 ? [...classes][0] : 'both';
  const internalEvidence = occurrences.filter(item => !item.continuation && item.responsibility === 'internal');
  const internalMinutes = responsibility === 'both' && internalEvidence.every(item => item.minutes !== null)
    ? internalEvidence.reduce((sum, item) => sum + (item.minutes || 0), 0) : null;

  return {
    key,
    textKey,
    totalMinutes,
    duration: totalMinutes === null ? '' : formatReportMinutes(totalMinutes),
    reason: standbyReason(occurrences),
    evidence,
    warnings,
    breaks: totalMinutes === null ? [] : breaks,
    responsibility,
    internalMinutes: internalMinutes !== null && totalMinutes !== null && internalMinutes < totalMinutes ? internalMinutes : null,
    method,
    stale,
    clears: false,
    partial
  };
}

/**
 * Pausa sem horário nem duração em nenhum trecho: não há tempo para calcular nem intervalo para descontar. No envio,
 * vira só um aviso (o diálogo não abre), no celular e no computador. Com standby já cadastrado, essa pausa nem chega a
 * virar sugestão. Remover standby continua passando pelo diálogo.
 */
export function standbySuggestionWithoutTime(suggestion: StandbySuggestion) {
  return !suggestion.clears && suggestion.evidence.every(item => item.minutes === null);
}

/** Local and deterministic: stored annotations are reanalysed independently for every editor. */
export function suggestStandby(input: StandbyReportInput): StandbySuggestion | null {
  return buildStandbySuggestion(input, localOccurrences(input), 'local');
}

/** Sugestão a partir das pausas extraídas pelo GPT para estas mesmas anotações. */
export function suggestStandbyFromAnalysis(input: StandbyReportInput, pauses: StandbyAnalysisPause[]): StandbySuggestion | null {
  return buildStandbySuggestion(input, analysisOccurrences(input, pauses), 'ai');
}
