import { formatReportMinutes, parseDurationToMinutes } from './reportOvertime';
import { readStandbyReviewReceipt, type StandbyReviewReceipt } from './standbyReceipt';
import { localOccurrences, localPauses, standbySources, withRange, type Occurrence } from './standbyText';
import { clockMinutes, overlapIntervals, shiftEndAfter, standbyShifts, unionMinutes, workedMinutes, type Interval } from './standbyTime';
import { pauseMinutes, standbyTotals, type StandbyTotals } from './standbyTotals';

export { readStandbyReviewReceipt, type StandbyReviewReceipt };

/**
 * `standby` = paralisação por conta do cliente (aparece no RDO).
 * `internalStandby` = pausa por nossa conta (problema no nosso equipamento, acidente): só uso interno, nunca vai ao RDO.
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

/** 'ai' = pausas extraídas pelo GPT no backend; 'local' = palavras-chave (IA indisponível ou com falha). */
export type StandbyAnalysisMethod = 'ai' | 'local';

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

/** Escrito na anotação, deduzido de outro horário dela ou saída do turno. */
export type PauseTimeSource = 'written' | 'deduced' | 'shift';

/** Uma parada da conferência: a pessoa pode tirá-la da conta ou corrigir horário e responsabilidade. */
export interface StandbyPause {
  id: string;
  source: string;
  text: string;
  /** HH:MM, ou vazio quando não se sabe. */
  start: string;
  end: string;
  startSource: PauseTimeSource;
  endSource: PauseTimeSource;
  /** Duração citada sem horários (ou a jornada, no dia inteiro). */
  minutes: number | null;
  fullDay: boolean;
  approximate: boolean;
  responsibility: 'client' | 'internal';
}

export interface StandbySuggestion {
  key: string;
  /** Impressão das anotações e da jornada analisadas; vai para o recibo (ver StandbyReviewReceipt.textKey). */
  textKey: string;
  pauses: StandbyPause[];
  /** Total que o próprio texto cita, quando difere da soma das paradas. */
  statedMinutes: number | null;
  method: StandbyAnalysisMethod;
  /** O standby atual veio de uma sugestão anterior e as anotações mudaram depois disso. */
  stale: boolean;
  /** As anotações não mencionam mais pausas: a sugestão é remover o standby aplicado antes. */
  clears: boolean;
}

/** Pausa extraída pelo GPT (POST /standby-analise), já validada pelo backend. */
export interface StandbyAnalysisPause {
  fonte: number;
  trecho: string;
  inicio: string | null;
  fim: string | null;
  /** 'deduzido' = o horário não está escrito como início/retomada; 'fim_do_turno' = `fim` vem null e vale a saída. */
  inicioOrigem?: 'escrito' | 'deduzido' | null;
  fimOrigem?: 'escrito' | 'deduzido' | 'fim_do_turno' | null;
  duracaoMinutos: number | null;
  diaInteiro: boolean;
  resumoDoTotal: boolean;
  /** Horário ou duração aproximados no texto ("cerca de 2 horas"). */
  tempoIncerto: boolean;
  /** Consequência ou detalhamento da pausa anterior (sem tempo próprio): entra no texto dela, sem somar. */
  continuacao?: boolean;
  responsabilidade: 'cliente' | 'nossa_conta';
}

interface AnalysisShift { entrada: string | null; saida: string | null; intervalo: string | null }

export interface StandbyAnalysisRequest {
  fontes: { indice: number; nome: string; texto: string }[];
  jornada: { diurna: AnalysisShift | null; noturna: AnalysisShift | null };
}

/** Intervalo que as paradas podem ter incluído, na forma que entra na chave dos recibos. */
interface KeyBreak { id: 'day' | 'night'; label: string; minutes: number; maxOverlapMinutes: number }

function keyBreaks(input: StandbyReportInput, intervals: Interval[]): KeyBreak[] {
  return standbyShifts(input).flatMap(shift => {
    const maxOverlapMinutes = Math.min(shift.breakMinutes, unionMinutes(overlapIntervals(intervals, shift.windows)));
    const label = shift.id === 'night' ? 'Intervalo noturno' : input.somenteNoturno ? 'Intervalo de janta' : 'Intervalo de almoço';
    return maxOverlapMinutes > 0 ? [{ id: shift.id, label, minutes: shift.breakMinutes, maxOverlapMinutes }] : [];
  });
}

function sourceFingerprint(value: string) {
  let hash = 14695981039346656037n;
  for (let index = 0; index < value.length; index++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(index))) * 1099511628211n);
  }
  return hash.toString(16).padStart(16, '0');
}

/**
 * Campos do relatório a partir das paradas conferidas. O que for do cliente vira standby do RDO; o que for por nossa
 * conta fica no registro interno. Sem nenhuma parada, os dois ficam desmarcados.
 */
export function reviewedStandbyFields(
  suggestion: Pick<StandbySuggestion, 'key' | 'textKey'>,
  pauses: StandbyPause[],
  totals: Pick<StandbyTotals, 'clientMinutes' | 'internalMinutes' | 'deductedMinutes'>
): StandbyFields {
  const { clientMinutes, internalMinutes, deductedMinutes } = totals;
  const reason = (responsibility: StandbyPause['responsibility']) =>
    [...new Set(pauses.filter(pause => pause.responsibility === responsibility).map(pause => pause.text))].join(' ');
  return {
    standby: clientMinutes > 0,
    standbyDuration: clientMinutes > 0 ? formatReportMinutes(clientMinutes) : '',
    standbyMotivo: clientMinutes > 0 ? reason('client') : '',
    internalStandby: internalMinutes > 0,
    internalStandbyDuration: internalMinutes > 0 ? formatReportMinutes(internalMinutes) : '',
    internalStandbyMotivo: internalMinutes > 0 ? reason('internal') : '',
    standbySuggestionReview: {
      version: 2, sourceKey: suggestion.key, standby: clientMinutes > 0, totalMinutes: clientMinutes,
      deductedBreakMinutes: deductedMinutes, internalMinutes, textKey: suggestion.textKey
    }
  };
}

/** "Não foi pausa": nada a registrar, e a mesma anotação não volta a perguntar. */
export function withoutStandbyFields(suggestion: Pick<StandbySuggestion, 'key' | 'textKey'>) {
  return reviewedStandbyFields(suggestion, [], { clientMinutes: 0, internalMinutes: 0, deductedMinutes: 0 });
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

/** Converte as pausas extraídas pelo GPT nas mesmas ocorrências da leitura local; as contas seguem aqui. */
function analysisOccurrences(input: StandbyReportInput, pauses: StandbyAnalysisPause[]): Occurrence[] {
  const sources = standbySources(input);
  const worked = workedMinutes(input);
  let hasBase = false;
  return pauses.flatMap((item): Occurrence[] => {
    const origin = sources[item.fonte];
    if (!origin) return [];
    const base: Occurrence = { source: origin.source, text: item.trecho, minutes: null, ranges: [], intervals: [], fullDay: false,
      summary: item.resumoDoTotal, responsibility: item.responsabilidade === 'nossa_conta' ? 'internal' : 'client', approximate: item.tempoIncerto };
    if (item.continuacao === true && hasBase) return [{ ...base, summary: false, continuation: true }];
    hasBase = true;
    if (item.diaInteiro && worked) return [{ ...base, minutes: worked, fullDay: true }];
    const start = clockMinutes(item.inicio || '');
    const untilShiftEnd = item.fimOrigem === 'fim_do_turno';
    const end = start !== null && untilShiftEnd ? shiftEndAfter(input, start) : clockMinutes(item.fim || '');
    const startSource = item.inicioOrigem === 'deduzido' ? 'deduced' as const : 'written' as const;
    if (start !== null && end !== null && start !== end) {
      return [withRange(base, [start, end], untilShiftEnd ? 'shift' : item.fimOrigem === 'deduzido' ? 'deduced' : 'written', startSource)];
    }
    const minutes = Number.isInteger(item.duracaoMinutos) && Number(item.duracaoMinutos) > 0 ? Number(item.duracaoMinutos) : null;
    return [{ ...base, minutes, ...(start !== null && minutes === null ? { start, startSource } : {}) }];
  });
}

/**
 * Total e intervalos na regra usada pelas chaves dos recibos já gravados (pausa sem tempo, horário misturado com
 * duração e total divergente deixam o total vazio). Serve só para as chaves: o total mostrado é o de standbyTotals.
 */
function keyTotals(input: StandbyReportInput, allOccurrences: Occurrence[], { allowPartial = true } = {}) {
  const occurrences = allOccurrences.filter(item => !item.continuation);
  const worked = workedMinutes(input);
  const details = occurrences.filter(item => !item.summary);
  const summaries = occurrences.filter(item => item.summary);
  const listed = details.length ? details : summaries;
  const timed = listed.filter(item => item.minutes !== null);
  const counted = allowPartial && timed.length > 0 && timed.length < listed.length ? timed : listed;
  const intervals = counted.flatMap(item => item.intervals);
  const durations = counted.filter(item => !item.intervals.length && !item.fullDay);
  let totalMinutes: number | null;

  if (!occurrences.length || counted.some(item => item.minutes === null)) totalMinutes = null;
  else if (counted.some(item => item.fullDay)) totalMinutes = worked || null;
  else if (intervals.length && durations.length) totalMinutes = null;
  else if (!details.length && summaries.length > 1) totalMinutes = new Set(summaries.map(item => item.minutes)).size === 1 ? summaries[0].minutes : null;
  else totalMinutes = intervals.length ? unionMinutes(intervals) : durations.reduce((sum, item) => sum + (item.minutes || 0), 0);

  if (details.length && summaries.some(item => item.minutes === null || item.minutes !== totalMinutes)) totalMinutes = null;
  const breaks = totalMinutes !== null && intervals.length > 0 && durations.length === 0 && !counted.some(item => item.fullDay)
    ? keyBreaks(input, intervals) : [];
  const possibleDeduction = breaks.reduce((sum, option) => sum + option.maxOverlapMinutes, 0);
  if (totalMinutes !== null && (totalMinutes <= 0 || totalMinutes >= 1440 || (worked > 0 && totalMinutes - possibleDeduction > worked))) totalMinutes = null;
  return { totalMinutes, breaks };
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
function analysisKey(input: StandbyReportInput, occurrences: Occurrence[], totalMinutes: number | null, breaks: KeyBreak[]) {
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

/** Horário deduzido ou aproximado é só uma proposta: não serve para contestar o que alguém já cadastrou à mão. */
function isCertain(item: Pick<Occurrence, 'approximate' | 'startSource' | 'endSource'>) {
  return !item.approximate && (item.startSource ?? 'written') === 'written' && (item.endSource ?? 'written') === 'written';
}

/** Chave da versão 2 considerando só as pausas com tempo escrito (ver hasWrittenTime). */
function writtenTimeKey(input: StandbyReportInput, written: Occurrence[]) {
  const { totalMinutes, breaks } = keyTotals(input, written);
  return analysisKey(input, written, totalMinutes, breaks);
}

/** Chave da versão 2 pela identificação local (palavras-chave), para conferir recibos sem a impressão do texto. */
function localAnalysisKey(input: StandbyReportInput) {
  const occurrences = localOccurrences(input);
  const { totalMinutes, breaks } = keyTotals(input, occurrences);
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
  const { totalMinutes, breaks } = keyTotals(input, occurrences, { allowPartial: false });
  const evidence = occurrences.map(({ source, text, minutes }) => ({ source, text, minutes }));
  return sourceFingerprint(JSON.stringify([evidence, totalMinutes, breaks, ...scheduleKey(input)]));
}

const leadingClock = /^(?:às|as|a partir das|desde(?: as| às)?|das|entre(?: as| às)?)\s+\d{1,2}\s*(?:[:h]\s*\d{2}|h(?:oras?)?)?(?:\s*(?:às|as|até(?: as| às)?|e(?: as| às)?|-|–)\s*\d{1,2}\s*(?:[:h]\s*\d{2}|h(?:oras?)?)?)?\s*[,:–-]?\s+/i;

/**
 * Texto da parada: só as palavras do colaborador, em frases, sem o marcador de lista nem o horário do começo da linha
 * (a parada já mostra os horários).
 */
function pauseText(excerpts: string[]) {
  return excerpts
    .map(excerpt => {
      const text = excerpt.replace(/^[\s*•·–—-]+/, '').replace(/[\s;:,.-]+$/, '');
      const withoutClock = text.replace(leadingClock, '');
      return withoutClock.length >= 8 ? withoutClock : text;
    })
    .filter(Boolean)
    .map(text => `${text.charAt(0).toLocaleUpperCase('pt-BR')}${text.slice(1)}${/[!?]$/.test(text) ? '' : '.'}`)
    .join(' ');
}

/** Paradas para conferir: uma por período. O total citado no texto só vira parada quando nenhuma outra tem tempo. */
function pausesToReview(occurrences: Occurrence[]): { pauses: StandbyPause[]; statedMinutes: number | null } {
  const groups: { item: Occurrence; excerpts: string[] }[] = [];
  for (const item of occurrences) {
    if (item.continuation && groups.length) groups[groups.length - 1].excerpts.push(item.text);
    else groups.push({ item, excerpts: [item.text] });
  }
  const details = groups.filter(group => !group.item.summary);
  const stated = groups.filter(group => group.item.summary && group.item.minutes !== null);
  let listed = details;
  let statedMinutes: number | null = null;
  if (details.some(group => group.item.minutes !== null)) statedMinutes = stated[0]?.item.minutes ?? null;
  else if (stated.length) {
    const totals = stated.filter((group, index) => stated.findIndex(other => other.item.minutes === group.item.minutes) === index);
    listed = totals.map(({ item, excerpts }) => ({
      item: { ...item, responsibility: details[0]?.item.responsibility ?? item.responsibility },
      excerpts: details.length ? details.flatMap(group => group.excerpts) : excerpts
    }));
  }
  const pauses = listed.flatMap(({ item, excerpts }) => {
    const base = { source: item.source, text: pauseText(excerpts), fullDay: item.fullDay, approximate: Boolean(item.approximate),
      responsibility: item.responsibility, startSource: item.startSource ?? 'written' as const, endSource: item.endSource ?? 'written' as const };
    if (item.ranges.length) {
      return item.ranges.map(([start, end]) => ({ ...base, start: formatReportMinutes(start), end: formatReportMinutes(end), minutes: null }));
    }
    return [{ ...base, start: item.start === undefined ? '' : formatReportMinutes(item.start), end: '', minutes: item.minutes }];
  }).map((pause, index) => ({ ...pause, id: `p${index}` }));
  return { pauses, statedMinutes };
}

/**
 * Monta a sugestão a partir das pausas identificadas (pela IA ou pelas palavras-chave).
 * O standby já revisado não é reapresentado; se ele veio de uma sugestão e as anotações mudaram, a sugestão volta
 * atualizada — inclusive para remover o standby quando as anotações deixam de mencionar pausas.
 */
function buildStandbySuggestion(input: StandbyReportInput, occurrences: Occurrence[], method: StandbyAnalysisMethod): StandbySuggestion | null {
  const { totalMinutes, breaks } = keyTotals(input, occurrences);
  const key = analysisKey(input, occurrences, totalMinutes, breaks);
  const textKey = analysisTextKey(input);
  const registered = input.standby ? parseDurationToMinutes(input.standbyDuration) : 0;
  const registeredInternal = input.internalStandby ? parseDurationToMinutes(input.internalStandbyDuration) : 0;
  const clientComplete = !input.standby || Boolean(input.standbyMotivo.trim());
  const internalComplete = !input.internalStandby || Boolean(input.internalStandbyMotivo.trim());
  const covered = registered + registeredInternal;
  const receipt = readStandbyReviewReceipt(input.standbySuggestionReview);
  // O standby atual é exatamente o que uma revisão anterior aplicou (não foi alterado à mão depois).
  const fromReview = receipt !== null && receipt.standby === input.standby && receipt.totalMinutes === registered
    && (receipt.internalMinutes ?? 0) === registeredInternal;
  // Standby já cadastrado vale sobre pausas sem tempo escrito: sem horário nem duração nas anotações, não há o que
  // conferir contra o cadastro, venha ele do colaborador ou de uma revisão anterior. Contra o cadastro feito à mão,
  // horário deduzido também não conta.
  const written = occurrences.filter(hasWrittenTime);
  if (covered > 0 && occurrences.length && !(fromReview ? written : written.filter(isCertain)).length) return null;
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
      : receipt.version === 2 && receipt.sourceKey === localAnalysisKey(input)));
  if (reviewCurrent && clientComplete && internalComplete) return null;
  const stale = fromReview && !reviewCurrent;

  const { pauses, statedMinutes } = pausesToReview(occurrences);
  const totals = standbyTotals(input, pauses);
  // Nada a registrar: sem pausas, ou só o almoço.
  if (!pauses.length || (totals.totalMinutes === 0 && pauses.every(item => pauseMinutes(item) !== null))) {
    if (!stale || covered <= 0) return null;
    // Remover o standby só é proposto se as palavras-chave também não acharem pausa: uma resposta vazia da IA, sozinha,
    // não apaga o que já foi revisado.
    if (!pauses.length && method === 'ai' && localOccurrences(input).length) return null;
    return { key, textKey, pauses: [], statedMinutes: null, method, stale: true, clears: true };
  }
  if (covered > 0 && clientComplete && internalComplete) {
    // Cadastro completo (cliente + nossa conta) que já cobre o tempo detectado, mesmo se a janta tiver sido descontada.
    const certain = standbyTotals(input, pauses.filter(isCertain));
    const atLeast = certain.totalMinutes - certain.questions.reduce((sum, question) => sum + question.deductMinutes, 0);
    if (!stale && covered >= atLeast) return null;
    // As anotações mudaram, mas a conta deu o que já está no relatório.
    if (stale && !totals.questions.length && pauses.every(item => pauseMinutes(item) !== null)
      && totals.clientMinutes === registered && totals.internalMinutes === registeredInternal) return null;
  }
  return { key, textKey, pauses, statedMinutes: statedMinutes === totals.totalMinutes ? null : statedMinutes, method, stale, clears: false };
}

/** Nenhuma parada com horário ou duração: o aviso pergunta o horário no próprio formulário, e o envio segue sem diálogo. */
export function standbySuggestionWithoutTime(suggestion: StandbySuggestion) {
  return !suggestion.clears && suggestion.pauses.every(item => pauseMinutes(item) === null);
}

/** Local and deterministic: stored annotations are reanalysed independently for every editor. */
export function suggestStandby(input: StandbyReportInput): StandbySuggestion | null {
  return buildStandbySuggestion(input, localPauses(input), 'local');
}

/** Sugestão a partir das pausas extraídas pelo GPT para estas mesmas anotações. */
export function suggestStandbyFromAnalysis(input: StandbyReportInput, pauses: StandbyAnalysisPause[]): StandbySuggestion | null {
  return buildStandbySuggestion(input, analysisOccurrences(input, pauses), 'ai');
}
