import { displayDateOnly } from './calendarGrid';

export interface ForecastEndConflict {
  collaboratorName: string;
  admissionDate: string | null;
  entryDate: string;
  /** Última data que a alocação precisa cobrir (saída informada ou a própria entrada). */
  requiredDate: string;
  forecastEnd: string;
}

function addOneDay(date: string) {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** Menor nova previsão aceita: cobre a alocação e fica depois do término atual (o backend só estende). */
export function minimumForecastEnd(conflict: Pick<ForecastEndConflict, 'requiredDate' | 'forecastEnd'>) {
  return conflict.requiredDate > conflict.forecastEnd ? conflict.requiredDate : addOneDay(conflict.forecastEnd);
}

/** Texto da inconsistência: quem foi contratado depois do término previsto ou entra depois dele. */
export function forecastEndConflictMessage(conflict: ForecastEndConflict) {
  const admission = conflict.admissionDate?.slice(0, 10) || null;
  const end = displayDateOnly(conflict.forecastEnd);
  if (admission && admission > conflict.forecastEnd) {
    return `${conflict.collaboratorName} foi contratado em ${displayDateOnly(admission)}, depois do término previsto do projeto (${end}).`;
  }
  return `A entrada de ${conflict.collaboratorName} em ${displayDateOnly(conflict.entryDate)} é posterior ao término previsto do projeto (${end}).`;
}
