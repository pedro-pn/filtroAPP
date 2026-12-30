const DAY_MS = 86400000;
const BRASILIA_OFFSET_MS = 3 * 3600000;

function calendarDate(value) {
  if (value == null || value === '') return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

// Mesmo intervalo dos dias corridos: início incluído, data de referência excluída.
// Dias úteis representam segunda a sexta; não há calendário de feriados no projeto.
export function projectElapsedDays(startDate, referenceDate) {
  const start = calendarDate(startDate);
  const end = calendarDate(referenceDate);
  if (!start || !end) return { elapsedDays: null, businessDays: null };
  const elapsedDays = Math.max(0, Math.floor((new Date(referenceDate) - new Date(startDate)) / DAY_MS));
  const calendarDays = Math.max(0, Math.round((end - start) / DAY_MS));
  let businessDays = Math.floor(calendarDays / 7) * 5;
  for (let offset = 0; offset < calendarDays % 7; offset += 1) {
    const weekday = (start.getUTCDay() + offset) % 7;
    if (weekday !== 0 && weekday !== 6) businessDays += 1;
  }
  return { elapsedDays, businessDays };
}

// A conclusão de campo informada no Efetivo (Evolução) encerra a contagem do prazo. RDO posterior a ela
// prova que a obra seguiu: vale a data mais recente entre as duas.
export function deadlineEndDate(fieldCompletionDate, lastRdoDate = null) {
  const completion = calendarDate(fieldCompletionDate);
  if (!completion) return null;
  const lastRdo = calendarDate(lastRdoDate);
  return lastRdo && lastRdo > completion ? lastRdo : completion;
}

// Dia em que o prazo já encerrou, ou null se segue em aberto (sem conclusão ou com data futura em Brasília).
// `limit` é o fim da divisão de escopo, que o prazo dela nunca ultrapassa.
export function closedDeadlineDate(now, fieldCompletionDate, lastRdoDate = null, limit = null) {
  let end = deadlineEndDate(fieldCompletionDate, lastRdoDate);
  if (!end) return null;
  const limitDate = calendarDate(limit);
  if (limitDate && limitDate < end) end = limitDate;
  return end.getTime() + BRASILIA_OFFSET_MS <= new Date(now).getTime() ? end : null;
}

// O dia do término também foi trabalhado: como a contagem exclui a data de referência, ela passa a ser o dia
// seguinte. O meio-dia UTC cobre inícios gravados à meia-noite de Brasília (03:00Z).
export function closedDeadlineReferenceDate(closedDate) {
  return new Date(closedDate.getTime() + 1.5 * DAY_MS);
}

export function reportDayStatus(standbyMinutes, journeyMinutes) {
  if (standbyMinutes > 0 && journeyMinutes > 0 && standbyMinutes >= journeyMinutes) return 'PARADO';
  if (standbyMinutes > 0) return 'STANDBY';
  return 'TRABALHADO';
}

export function countStoppedReportDays(byDay, journeyForDate) {
  return [...byDay.values()].filter(day =>
    reportDayStatus(day.statusStandbyMin, journeyForDate(day.reportDate)) === 'PARADO'
  ).length;
}
