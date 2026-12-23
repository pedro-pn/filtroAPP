// Campanha de novidade da leitura automática das contagens de partículas (feature 045): 10 dias corridos a partir da
// implementação. Se o merge acontecer depois, atualize as duas datas juntas.
export const RDO_PARTICLE_COUNT_NOVELTY_STARTS_AT = new Date('2026-12-22T00:00:00-03:00');
export const RDO_PARTICLE_COUNT_NOVELTY_EXPIRES_AT = new Date('2027-01-01T23:59:59-03:00');
const PREFIX = 'filtrovali:rdo-particle-count-novelty:v1:';

function storage() {
  try { return globalThis.window?.localStorage ?? null; } catch { return null; }
}

export function shouldShowRdoParticleCountNovelty(userId: string, now = Date.now()) {
  if (!userId) return false;
  if (now < RDO_PARTICLE_COUNT_NOVELTY_STARTS_AT.getTime() || now > RDO_PARTICLE_COUNT_NOVELTY_EXPIRES_AT.getTime()) return false;
  // Sem armazenamento não há como lembrar que já viu: não mostra, para não repetir a cada visita.
  const store = storage();
  if (!store) return false;
  try { return store.getItem(`${PREFIX}${userId}`) !== '1'; } catch { return false; }
}

export function markRdoParticleCountNoveltySeen(userId: string) {
  if (!userId) return;
  try { storage()?.setItem(`${PREFIX}${userId}`, '1'); } catch { /* armazenamento indisponível */ }
}
