import { lunchOverlap, overlapIntervals, rangeIntervals, standbyShifts, unionMinutes, workedMinutes, clockMinutes, type Interval } from './standbyTime';
import { parseDurationToMinutes } from './reportOvertime';
import type { StandbyFields, StandbyPause, StandbyReportInput } from './standbySuggestion';

/** "2h12", "3h" ou "45 min", para leitura; os campos do relatório continuam em HH:MM. */
export function pauseTime(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : `${minutes / 60}h`;
}

/** O que o relatório já tem registrado, em uma frase curta. */
export function registeredStandby(fields: StandbyFields) {
  const parts = [
    fields.standby ? `standby de ${pauseTime(parseDurationToMinutes(fields.standbyDuration))}` : '',
    fields.internalStandby ? `pausa por nossa conta de ${pauseTime(parseDurationToMinutes(fields.internalStandbyDuration))}` : ''
  ].filter(Boolean);
  return parts.join(' e ');
}

export function pauseIntervals(pause: Pick<StandbyPause, 'start' | 'end'>): Interval[] {
  const start = clockMinutes(pause.start);
  const end = clockMinutes(pause.end);
  return start === null || end === null ? [] : rangeIntervals([start, end]);
}

/** Tempo da parada, sem descontar intervalo; null quando falta horário e duração. */
export function pauseMinutes(pause: Pick<StandbyPause, 'start' | 'end' | 'minutes'>): number | null {
  const intervals = pauseIntervals(pause);
  return intervals.length ? unionMinutes(intervals) : pause.minutes;
}

export interface StandbyBreakQuestion {
  id: 'day' | 'night';
  name: 'janta' | 'intervalo';
  /** Duração do intervalo informada no relatório. */
  breakMinutes: number;
  /** O quanto dela cabe dentro das paradas: é o que se desconta com a resposta "sim". */
  deductMinutes: number;
}

export interface StandbyTotals {
  clientMinutes: number;
  internalMinutes: number;
  totalMinutes: number;
  /** Almoço (12h às 13h) descontado sem perguntar. */
  lunchMinutes: number;
  /** Intervalos que só a equipe sabe se caíram na parada. */
  questions: StandbyBreakQuestion[];
  deductedMinutes: number;
  exceedsShift: boolean;
}

/**
 * Soma das paradas confirmadas: horários sobrepostos contam uma vez, o almoço sai sozinho e a janta sai só com a
 * resposta "sim". No que se sobrepõe, vale a nossa conta (não é cobrado do cliente).
 */
export function standbyTotals(input: StandbyReportInput, pauses: StandbyPause[], answers: Partial<Record<StandbyBreakQuestion['id'], boolean>> = {}): StandbyTotals {
  const worked = workedMinutes(input);
  const timed = pauses.filter(pause => pauseMinutes(pause) !== null);
  const fullDay = timed.find(pause => pause.fullDay && !pauseIntervals(pause).length);
  const byDuration = (internal: boolean) => timed
    .filter(pause => pause !== fullDay && !pauseIntervals(pause).length && (pause.responsibility === 'internal') === internal)
    .reduce((sum, pause) => sum + (pause.minutes ?? 0), 0);
  const all = timed.flatMap(pauseIntervals);
  const internal = timed.filter(pause => pause.responsibility === 'internal').flatMap(pauseIntervals);

  if (fullDay) {
    // A jornada inteira já vem sem os intervalos, e nenhuma outra parada cabe além dela.
    const total = fullDay.minutes ?? 0;
    const ours = fullDay.responsibility === 'internal';
    const others = Math.min(total, ours ? unionMinutes(all) - unionMinutes(internal) + byDuration(false) : unionMinutes(internal) + byDuration(true));
    return { clientMinutes: ours ? others : total - others, internalMinutes: ours ? total - others : others, totalMinutes: total,
      lunchMinutes: 0, questions: [], deductedMinutes: 0, exceedsShift: false };
  }

  let internalMinutes = unionMinutes(internal) + byDuration(true);
  let clientMinutes = unionMinutes(all) - unionMinutes(internal) + byDuration(false);
  let lunchMinutes = 0;
  let deductedMinutes = 0;
  let pendingMinutes = 0;
  const questions: StandbyBreakQuestion[] = [];
  for (const shift of standbyShifts(input)) {
    if (!shift.breakMinutes) continue;
    if (shift.lunch) {
      lunchMinutes = Math.min(shift.breakMinutes, lunchOverlap(all));
      const ours = Math.min(lunchMinutes, lunchOverlap(internal));
      internalMinutes -= ours;
      clientMinutes -= lunchMinutes - ours;
      deductedMinutes += lunchMinutes;
      continue;
    }
    const deductMinutes = Math.min(shift.breakMinutes, unionMinutes(overlapIntervals(all, shift.windows)));
    if (!deductMinutes) continue;
    questions.push({ id: shift.id, name: shift.start !== null && shift.start < 720 && shift.start >= 240 ? 'intervalo' : 'janta', breakMinutes: shift.breakMinutes, deductMinutes });
    if (answers[shift.id]) {
      const fromClient = Math.min(deductMinutes, clientMinutes);
      clientMinutes -= fromClient;
      internalMinutes = Math.max(0, internalMinutes - (deductMinutes - fromClient));
      deductedMinutes += deductMinutes;
    } else if (answers[shift.id] === undefined) pendingMinutes += deductMinutes;
  }
  const totalMinutes = clientMinutes + internalMinutes;
  return { clientMinutes, internalMinutes, totalMinutes, lunchMinutes, questions, deductedMinutes,
    exceedsShift: worked > 0 && totalMinutes - pendingMinutes > worked };
}
