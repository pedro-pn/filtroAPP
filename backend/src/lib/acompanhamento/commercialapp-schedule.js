// Prazos de uma revisão do ComercialAPP (Precifica) com o mesmo sentido do Access:
// plannedDays = permanência prevista em obra (dias corridos, `n_dias`) e
// workedDays = prazo efetivo de execução (dias trabalhados, `n_dias_trabalhados`).
//
// O produtor envia `schedule` com os dois números. Revisões recebidas antes disso
// trazem os mesmos campos (`permanence` e `execution`) na cópia da proposta, então
// a leitura cai para eles sem exigir reenvio.

const MAX_DAYS = 3650;

/** Aceita "30", "30 dias", "30 dias corridos" e "22 dias trabalhados"; o resto vira null. */
export function proposalDays(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0 && value <= MAX_DAYS ? value : null;
  const match = String(value ?? '').trim().match(/^(\d+)(?:\s+dias?(?:\s+(?:corridos?|trabalhados?))?)?$/i);
  if (!match) return null;
  const days = Number(match[1]);
  return Number.isSafeInteger(days) && days <= MAX_DAYS ? days : null;
}

export function commercialAppScheduleDays(snapshot) {
  const schedule = snapshot?.schedule;
  const proposal = snapshot?.proposalSnapshot;
  const pick = (sent, copied) => sent !== undefined && sent !== null ? proposalDays(sent) : proposalDays(copied);
  return {
    plannedDays: pick(schedule?.calendarDays, proposal?.permanence),
    workedDays: pick(schedule?.workingDays, proposal?.execution)
  };
}
