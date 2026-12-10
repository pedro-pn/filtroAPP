// RDO "somente turno noturno": a equipe trabalhou só à noite.
// Gravado em Report.specialConditions como `somenteNoturno: true`. Os campos principais do relatório
// (chegada, saída, intervalo, equipe e o DDS do bloco `dds.diurno`) passam a descrever o turno noturno,
// e o bloco extra de turno noturno (`noturno`/`noturnoDetails`) fica desligado.
// Este módulo é a regra única usada pelo formulário, pelo servidor, pelo DOCX/PDF e pelo Data Book.

export const RDO_NIGHT_ONLY_KEY = 'somenteNoturno';

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export function isNightOnlyRdo(specialConditions) {
  return record(specialConditions)[RDO_NIGHT_ONLY_KEY] === true;
}

// Rótulos do turno principal do relatório (o que o formulário chama de "diurno" quando há só um turno).
export function rdoMainShiftLabels(specialConditionsOrNightOnly) {
  const nightOnly = typeof specialConditionsOrNightOnly === 'boolean'
    ? specialConditionsOrNightOnly
    : isNightOnlyRdo(specialConditionsOrNightOnly);
  return nightOnly
    ? { shift: 'Noturno', turno: 'Turno noturno', team: 'Equipe noturna', breakLabel: 'Intervalo de janta' }
    : { shift: 'Diurno', turno: 'Turno diurno', team: 'Equipe diurna', breakLabel: 'Intervalo de almoço' };
}

// Gravação: com "somente noturno", o bloco extra de turno noturno não vale (nem as horas, nem a equipe,
// nem o DDS noturno). Sem a marcação, o valor sai sem a chave para não deixar `somenteNoturno: false` solto.
export function normalizeNightOnlySpecialConditions(specialConditions) {
  const special = record(specialConditions);
  if (!isNightOnlyRdo(special)) {
    if (!Object.prototype.hasOwnProperty.call(special, RDO_NIGHT_ONLY_KEY)) return special;
    const { [RDO_NIGHT_ONLY_KEY]: _ignored, ...rest } = special;
    return rest;
  }
  const night = record(special.noturnoDetails);
  const dds = record(special.dds);
  return {
    ...special,
    noturno: false,
    noturnoDetails: { ...night, enabled: false, collaboratorIds: [], colaboradores: [] },
    ...(special.dds ? { dds: { ...dds, noturno: { ...record(dds.noturno), enabled: false } } } : {})
  };
}
