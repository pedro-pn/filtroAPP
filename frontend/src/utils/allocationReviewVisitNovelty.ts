// Campanha de novidade da Visita técnica na Conferência de alocação: 10 dias corridos a partir da
// implementação. Se o merge acontecer depois, atualize as duas datas juntas.
export const ALLOCATION_REVIEW_VISIT_NOVELTY_IMPLEMENTED_AT = '2026-12-29';
const EXPIRES_AT = new Date('2027-01-08T23:59:59-03:00').getTime();
const PREFIX = 'filtrovali:allocation-review-visit-novelty:v1:';

export function shouldShowAllocationReviewVisitNovelty(userId: string, now = Date.now()) {
  if (!userId || now > EXPIRES_AT) return false;
  try { return localStorage.getItem(`${PREFIX}${userId}`) !== '1'; } catch { return false; }
}

export function markAllocationReviewVisitNoveltySeen(userId: string) {
  try { localStorage.setItem(`${PREFIX}${userId}`, '1'); } catch { /* armazenamento indisponível */ }
}
