// Campanha de novidade do GPS das batidas na Conferência de alocação (feature 043): 10 dias
// corridos a partir da implementação. Se o merge acontecer depois, atualize as duas datas juntas.
export const ALLOCATION_REVIEW_LOCATION_NOVELTY_IMPLEMENTED_AT = '2026-11-30';
export const ALLOCATION_REVIEW_LOCATION_NOVELTY_STARTS_AT = new Date('2026-11-30T00:00:00-03:00');
export const ALLOCATION_REVIEW_LOCATION_NOVELTY_EXPIRES_AT = new Date('2026-12-10T23:59:59-03:00');
const PREFIX = 'filtrovali:allocation-review-location-novelty:v1:';

function storage() {
  try { return globalThis.window?.localStorage ?? null; } catch { return null; }
}

export function shouldShowAllocationReviewLocationNovelty(userId: string, now = Date.now()) {
  if (!userId) return false;
  if (now < ALLOCATION_REVIEW_LOCATION_NOVELTY_STARTS_AT.getTime() || now > ALLOCATION_REVIEW_LOCATION_NOVELTY_EXPIRES_AT.getTime()) return false;
  // Sem armazenamento não há como lembrar que já viu: não mostra, para não repetir a cada visita.
  const store = storage();
  if (!store) return false;
  try { return store.getItem(`${PREFIX}${userId}`) !== '1'; } catch { return false; }
}

export function markAllocationReviewLocationNoveltySeen(userId: string) {
  if (!userId) return;
  try { storage()?.setItem(`${PREFIX}${userId}`, '1'); } catch { /* armazenamento indisponível */ }
}
