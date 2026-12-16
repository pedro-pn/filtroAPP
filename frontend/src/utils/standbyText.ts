import { parseDurationToMinutes } from './reportOvertime';
import { clockMinutes, rangeIntervals, shiftEndAfter, standbyShifts, unionMinutes, workedMinutes, type ClockRange, type Interval } from './standbyTime';
import type { PauseTimeSource, StandbyReportInput } from './standbySuggestion';

/** Pausa encontrada nas anotações, pela IA ou pelas palavras-chave, antes de virar item da conferência. */
export interface Occurrence {
  source: string;
  text: string;
  minutes: number | null;
  ranges: ClockRange[];
  intervals: Interval[];
  fullDay: boolean;
  summary: boolean;
  responsibility: 'client' | 'internal';
  /** Só detalha a pausa anterior (sem tempo próprio): entra no texto dela, sem somar. */
  continuation?: boolean;
  /** Começo conhecido de uma pausa cujo fim não deu para saber. */
  start?: number;
  startSource?: PauseTimeSource;
  endSource?: PauseTimeSource;
  approximate?: boolean;
}

interface LocalOccurrence extends Occurrence { position: string }

export function standbySources(input: StandbyReportInput) {
  return [
    { source: 'Atividades do dia', text: input.dailyDescription || '' },
    ...input.services.map((service, index) => ({
      source: `Observações do serviço ${index + 1}`,
      text: String(service.data.notes || service.data['Observações'] || service.data.Observacoes || '')
    }))
  ];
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
// Orientação ou hipótese ("em caso de novo alarme, a atividade deverá ser interrompida"): não é pausa.
const conditional = /\b(?:em caso de|caso (?:haja|ocorra|o|a)|se (?:houver|ocorrer)|devera\w*)\b/;
const stillStopped = /\b(?:permanec\w*|continu(?:a|ou|ava|aram)|segu(?:e|iu|ia)|mant(?:eve|ida|ido)\w*|ainda)\b/;
const resumed = /\b(?:restabelec\w*|retorn\w*|retom\w*|normaliz\w*|liberad\w*|voltou|reinici\w*|religad\w*)\b/;
const approximately = /\b(?:aproximad\w*|cerca de|mais ou menos)\b/;
// Responsabilidade: cliente, salvo problema no nosso equipamento ou acidente com a nossa equipe.
const clientCause = /\b(?:pt|apr|pts|permiss(?:ao|oes) de trabalho|permiss\w*|liberac(?:ao|oes)|liberad[oa]|documentac\w*|documentos?|energia|frente de (?:servico|trabalho)|cliente|contratante|fiscal(?:izacao)?|operacao da (?:planta|unidade)|parada da (?:planta|unidade)|andaime|isolamento|bloqueio|raquete\w*|chuva|tempestade|descargas? atmosfericas?|alerta de raios?|acesso|integrac(?:ao|oes)|crach\w*)\b/;
const internalCause = /\b(?:falhas?(?! (?:de|na|no) (?:energia|rede|liberac\w*|cliente))|defeitos?|quebr\w*|pane|avaria\w*|vazamentos?|manutenc(?:ao|oes) corretiva|conserto|reparo|acidentes?|incidentes?|nosso equipamento|nossos equipamentos|nossa equipe|equipamento (?:da filtrovali|nosso|proprio)|falta de (?:ferramenta|epi|insumo|combustivel|oleo|elemento filtrante)|bomba (?:parou|travou|queimou)|motor (?:parou|travou|queimou)|gerador|compressor (?:parou|travou|queimou)|mangueira (?:rompeu|estourou)|atraso (?:da|de) (?:nossa )?equipe)\b/;

export function classifyPauseResponsibility(text: string): 'client' | 'internal' {
  const normalized = fold(text);
  return internalCause.test(normalized) && !clientCause.test(normalized) ? 'internal' : 'client';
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

function rangesIn(text: string): ClockRange[] {
  const ranges: ClockRange[] = [];
  for (const match of text.matchAll(intervalPattern)) {
    // Bare numbers only denote clocks with an explicit "das/entre" prefix.
    if (!match[1] && !/[:h]/.test(match[2]) && !/[:h]/.test(match[4])) continue;
    if (match[3] === 'e' && match[1] !== 'entre') continue;
    const start = clockMinutes(match[2]);
    const end = clockMinutes(match[4]);
    if (start === null || end === null || start === end) continue;
    ranges.push([start, end]);
  }
  return ranges;
}

/** Horários soltos com preposição e "h" ou ":" ("às 21h15", "desde 08:30"). Um horário inválido invalida a frase. */
function clocksIn(text: string) {
  const clocks = [...text.matchAll(/\b(ate(?: as)?|as|das|desde(?: as)?|apos(?: as)?|entre(?: as)?)\s+(\d{1,2}\s*(?:[:h]\s*\d{2}(?!\d)|h(?:oras?)?\b))/g)]
    .map(match => ({ value: clockMinutes(match[2]), until: match[1].startsWith('ate') }));
  return clocks.some(clock => clock.value === null) ? [] : clocks as { value: number; until: boolean }[];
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

/** Each line/sentence carries its own pause context. Clock/decimal punctuation is preserved. */
function fragments(text: string) {
  return text.split(/[;\n]+|[.!?](?:\s+|$)|\bmas\b/i).map(fragment => fragment.trim());
}

/**
 * Identificação por palavras-chave, uma frase por vez e só com horários escritos na própria frase. As chaves de recibos
 * já gravados dependem deste resultado: a leitura usada na sugestão é a de localPauses.
 */
export function localOccurrences(input: StandbyReportInput): LocalOccurrence[] {
  const occurrences: LocalOccurrence[] = [];
  const seen = new Set<string>();
  const worked = workedMinutes(input);

  standbySources(input).forEach(({ source, text }, sourceIndex) => {
    fragments(text).forEach((excerpt, index) => {
      const normalized = fold(excerpt);
      if (!pause.test(normalized) || negated.test(normalized) || notCurrent.test(normalized)) return;
      if (/\b(?:termino|fim)\s*\/\s*pausa\b/.test(normalized)) return;
      const routineContext = routine.test(normalized) || technicalWait.test(normalized);
      if (routineContext && !/\b(?:liberacao|energia|acesso|material|permissao|chuva|guindaste)\b/.test(normalized)) return;
      const fingerprint = normalized.replace(/[^a-z0-9:]/g, '');
      if (seen.has(fingerprint)) return;
      seen.add(fingerprint);

      const ranges = rangesIn(normalized);
      const intervals = ranges.flatMap(rangeIntervals);
      const durations = intervals.length ? [] : durationsIn(normalized);
      const allDay = fullDay.test(normalized);
      const mixedActivities = intervals.length > 1 && /\b(?:montagem|executad\w*|realizad\w*|limpeza|filtragem|flushing|circulacao|teste)\b/.test(normalized);
      const ambiguous = uncertain.test(normalized) || mixedActivities || routineContext;
      const minutes = ambiguous ? null
        : allDay ? worked || null
        : intervals.length ? unionMinutes(intervals)
        : durations.length === 1 && Number.isInteger(durations[0]) && durations[0] > 0 ? durations[0]
        : null;
      occurrences.push({ source, text: excerpt, minutes, ranges: ambiguous ? [] : ranges, intervals: ambiguous ? [] : intervals,
        fullDay: allDay && !ambiguous, summary: /\btotal\b/.test(normalized), responsibility: classifyPauseResponsibility(excerpt),
        position: `${sourceIndex}:${index}` });
    });
  });
  return occurrences;
}

/** Aplica um período à ocorrência (horários escritos em outra frase ou saída do turno). */
export function withRange(item: Occurrence, range: ClockRange, endSource: PauseTimeSource, startSource: PauseTimeSource = 'written'): Occurrence {
  const intervals = rangeIntervals(range);
  return { ...item, ranges: [range], intervals, minutes: unionMinutes(intervals), start: range[0], startSource, endSource };
}

/**
 * Reserva sem IA: lê as frases como linha do tempo. Parada só com o começo termina no próximo horário que não seja de
 * parada; se o texto diz que ela continuava, ou nada vem depois, vai até o fim do turno. Havendo outra frase sem
 * horário depois, não dá para saber se é outra atividade: fica só o começo, e a pessoa informa o fim.
 */
export function localPauses(input: StandbyReportInput): Occurrence[] {
  const found = new Map(localOccurrences(input).map(({ position, ...item }) => [position, item as Occurrence]));
  const result: Occurrence[] = [];
  standbySources(input).forEach(({ text }, sourceIndex) => {
    let open: { index: number; start: number; stopped: boolean; followed: boolean } | null = null;
    const close = (end: number | null, endSource: PauseTimeSource) => {
      if (open && end !== null && end !== open.start) result[open.index] = withRange(result[open.index], [open.start, end], endSource);
      open = null;
    };
    const closeAtShiftEnd = () => close(open && (open.stopped || !open.followed) ? shiftEndAfter(input, open.start) : null, 'shift');

    fragments(text).forEach((excerpt, index) => {
      if (!excerpt) return;
      const normalized = fold(excerpt);
      const clocks = clocksIn(normalized);
      const item = found.get(`${sourceIndex}:${index}`);
      if (!item) {
        if (clocks.length && !notCurrent.test(normalized)) close(clocks[0].value, 'deduced');
        else if (open) open.followed = true;
        return;
      }
      if (conditional.test(normalized)) return;
      if (item.minutes !== null) {
        if (item.ranges.length) close(item.ranges[0][0], 'deduced');
        else closeAtShiftEnd();
        result.push(item);
        return;
      }
      // "Às 16h20, seguia suspensa" ou uma consequência sem horário: ainda é a mesma parada.
      if (open && (stillStopped.test(normalized) || !clocks.length)) {
        if (stillStopped.test(normalized)) open.stopped = true;
        else result.push({ ...item, continuation: true });
        return;
      }
      const routineContext = routine.test(normalized) || technicalWait.test(normalized);
      const approximate = approximately.test(normalized);
      // Tempo aproximado vale como estimativa, porque a pessoa confere. "Previsto" e "talvez" continuam sem tempo.
      if (!routineContext && (approximate || !uncertain.test(normalized))) {
        const ranges = rangesIn(normalized);
        const durations = ranges.length ? [] : durationsIn(normalized);
        const timed = ranges.length === 1 ? withRange(item, ranges[0], 'written')
          : approximate && durations.length === 1 && Number.isInteger(durations[0]) ? { ...item, minutes: durations[0] } : null;
        if (timed) {
          if (ranges.length) close(ranges[0][0], 'deduced'); else closeAtShiftEnd();
          result.push({ ...timed, approximate });
          return;
        }
      }
      if (clocks.length === 2 && resumed.test(normalized) && clocks[0].value !== clocks[1].value) {
        close(clocks[0].value, 'deduced');
        result.push(withRange(item, [clocks[0].value, clocks[1].value], 'written'));
        return;
      }
      if (clocks.length === 1 && !uncertain.test(normalized) && !routineContext) {
        const [{ value, until }] = clocks;
        const shiftStart = standbyShifts(input)[0].start;
        if (until) {
          result.push(shiftStart !== null && shiftEndAfter(input, value) !== null && shiftStart !== value
            ? withRange(item, [shiftStart, value], 'written', 'deduced') : item);
          return;
        }
        close(value, 'deduced');
        result.push({ ...item, start: value, startSource: 'written' });
        open = { index: result.length - 1, start: value, stopped: false, followed: false };
        return;
      }
      result.push(item);
    });
    closeAtShiftEnd();
  });
  return result;
}
