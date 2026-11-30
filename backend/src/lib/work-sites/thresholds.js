/*
 * Limiares da localização das batidas e dos locais das obras (feature 043).
 *
 * Os valores iniciais vêm do teste com batidas reais de 26–27/11/2026 e podem ser recalibrados
 * pelo relatório somente leitura (scripts/allocation-review-location-calibration.mjs). Fiquem
 * todos aqui, nomeados, para a calibração mexer num lugar só.
 */

// Primeiro dia em que o Ponto Mais passou a registrar a localização das batidas.
export const LOCATION_COLLECTION_START = '2026-11-25';

// D1: coordenadas e endereços das batidas são expurgados depois deste prazo.
export const PUNCH_RETENTION_DAYS = 90;

// FR-025: precisão máxima (metros) para a batida contar como evidência.
export const MAX_RELIABLE_ACCURACY_M = 1000;

// FR-016: raio padrão por precisão do local.
export const PRECISE_SITE_RADIUS_M = 2000;
export const REGION_SITE_RADIUS_M = 30_000;
export const SITE_RADIUS_MIN_M = 200;
export const SITE_RADIUS_MAX_M = 50_000;

// FR-026: além desta distância de todos os locais da alocação, o dia diverge.
export const FAR_FROM_ALLOCATION_M = 30_000;

// FR-020/FR-021/FR-022: local observado e conciliação.
export const OBSERVATION_WINDOW_DAYS = 60;
export const OBSERVATION_CLUSTER_LINK_M = 10_000;
export const OBSERVATION_MIN_PUNCHES = 5;
export const OBSERVATION_MIN_DAYS = 2;
export const RECONCILIATION_DISTANCE_M = 3000;

// FR-015: proteção da cota do Google, compartilhada com os orçamentistas do Precifica.
export const PREPARATION_MAX_LOOKUPS = 25;
export const FAILED_LOOKUP_RETRY_DAYS = 7;

// FR-006 / research R12: tamanho máximo da janela pedida ao Ponto Mais.
export const BACKFILL_WINDOW_DAYS = 31;
