import { calculateWorkedMinutes, parseDurationToMinutes } from './reportOvertime';
import type { StandbyReportInput } from './standbySuggestion';

/** Trecho do relógio em minutos, sem atravessar a meia-noite. */
export type Interval = [number, number];
/** Começo e fim como escritos: o fim pode ser menor que o começo (atravessa a meia-noite). */
export type ClockRange = [number, number];

export function clockMinutes(value: string): number | null {
  const match = /^(\d{1,2})(?:\s*[:h]\s*(\d{2})(?::00)?)?\s*(?:h(?:oras?)?)?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

export function rangeIntervals([start, end]: ClockRange): Interval[] {
  if (start === end) return [];
  return end > start ? [[start, end]] : [[start, 1440], [0, end]];
}

export function unionMinutes(intervals: Interval[]) {
  let total = 0;
  let previousEnd = -1;
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, end - Math.max(start, previousEnd));
    previousEnd = Math.max(previousEnd, end);
  }
  return total;
}

export function overlapIntervals(intervals: Interval[], windows: Interval[]): Interval[] {
  return intervals.flatMap(([from, to]) => windows
    .map(([start, end]): Interval => [Math.max(from, start), Math.min(to, end)])
    .filter(([start, end]) => end > start));
}

export function workedMinutes(input: StandbyReportInput) {
  return calculateWorkedMinutes(input.arrivalTime, input.departureTime, input.lunchBreak)
    + (input.noturno ? calculateWorkedMinutes(input.noturnoStart, input.noturnoEnd, input.noturnoInterval) : 0);
}

export interface StandbyShift {
  id: 'day' | 'night';
  /** Intervalo (almoço/janta) informado no relatório, em minutos; 0 quando ausente ou inválido. */
  breakMinutes: number;
  start: number | null;
  end: number | null;
  windows: Interval[];
  /** O intervalo é o almoço, assumido das 12h às 13h. Senão é janta, e só quem estava lá sabe a hora. */
  lunch: boolean;
}

const LUNCH: Interval[] = [[720, 780]];

/** Turnos do relatório. Somente noturno: chegada, saída e intervalo principais já são do turno da noite. */
export function standbyShifts(input: StandbyReportInput): StandbyShift[] {
  const shift = (id: StandbyShift['id'], from: string, to: string, interval: string, nocturnal: boolean): StandbyShift => {
    const start = clockMinutes(from || '');
    const end = clockMinutes(to || '');
    const minutes = parseDurationToMinutes(interval);
    const windows: Interval[] = start === null || end === null ? [[0, 1440]] : rangeIntervals([start, end]);
    return {
      id, start, end, windows,
      breakMinutes: Number.isInteger(minutes) && minutes > 0 && minutes < 1440 ? minutes : 0,
      lunch: !nocturnal && unionMinutes(overlapIntervals(LUNCH, windows)) === 60
    };
  };
  return [
    shift('day', input.arrivalTime, input.departureTime, input.lunchBreak, Boolean(input.somenteNoturno)),
    ...(input.noturno ? [shift('night', input.noturnoStart, input.noturnoEnd, input.noturnoInterval, true)] : [])
  ];
}

/** Saída do turno em que a parada começou; null quando ela começa fora da jornada ou a jornada está incompleta. */
export function shiftEndAfter(input: StandbyReportInput, start: number) {
  const shift = standbyShifts(input).find(item => item.start !== null && item.end !== null
    && item.windows.some(([from, to]) => start >= from && start < to));
  return shift?.end ?? null;
}

export function lunchOverlap(intervals: Interval[]) {
  return unionMinutes(overlapIntervals(intervals, LUNCH));
}
