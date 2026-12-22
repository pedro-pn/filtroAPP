import type { ParticleTicket, ParticleTicketCheck } from '../../../shared/modules/particle-count.js';
import { apiClient, rdoApiPath } from './client';

// Leitura automática dos tickets de contagem de partículas (feature 045).

export type ParticleCountReadingState = 'TICKETS' | 'NAO_E_TICKET';

export interface ParticleCountReading {
  storagePath: string;
  estado: ParticleCountReadingState;
  tickets: Array<ParticleTicket & { checks: ParticleTicketCheck }>;
  reaproveitada: boolean;
}

export interface ParticleCountLookup {
  leituras: ParticleCountReading[];
  habilitada: boolean;
}

/** Lê uma foto (ou devolve a leitura já feita). `refazer` descarta a leitura gravada. */
export async function readParticleCountPhoto(storagePath: string, refazer = false) {
  const { data } = await apiClient.post<{ leitura: ParticleCountReading }>(rdoApiPath('/contagens-particulas/ler'), { storagePath, refazer });
  return data.leitura;
}

/** Leituras já feitas das fotos, sem chamar a IA (até 30 fotos por chamada). */
export async function lookupParticleCountPhotos(storagePaths: string[]) {
  const { data } = await apiClient.post<ParticleCountLookup>(rdoApiPath('/contagens-particulas/consultar'), { storagePaths: storagePaths.slice(0, 30) });
  return { leituras: Array.isArray(data?.leituras) ? data.leituras : [], habilitada: data?.habilitada !== false };
}
