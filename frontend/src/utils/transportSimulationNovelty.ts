// Campanha de novidade do simulador de transporte (feature 044): 10 dias corridos a partir da implementação.
// Se o merge acontecer depois, atualize as duas datas juntas.
export const TRANSPORT_SIMULATION_NOVELTY_STARTS_AT = new Date('2026-12-17T00:00:00-03:00');
export const TRANSPORT_SIMULATION_NOVELTY_EXPIRES_AT = new Date('2026-12-27T23:59:59-03:00');
const PREFIX = 'filtrovali:transport-simulation-novelty:v1:';

function storage() {
  try { return globalThis.window?.localStorage ?? null; } catch { return null; }
}

export function shouldShowTransportSimulationNovelty(userId: string, now = Date.now()) {
  if (!userId) return false;
  if (now < TRANSPORT_SIMULATION_NOVELTY_STARTS_AT.getTime() || now > TRANSPORT_SIMULATION_NOVELTY_EXPIRES_AT.getTime()) return false;
  // Sem armazenamento não há como lembrar que já viu: não mostra, para não repetir a cada visita.
  const store = storage();
  if (!store) return false;
  try { return store.getItem(`${PREFIX}${userId}`) !== '1'; } catch { return false; }
}

export function markTransportSimulationNoveltySeen(userId: string) {
  if (!userId) return;
  try { storage()?.setItem(`${PREFIX}${userId}`, '1'); } catch { /* armazenamento indisponível */ }
}
