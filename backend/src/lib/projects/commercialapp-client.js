import { z } from 'zod';

import env from '../../config/env.js';

function syncError(code) { return Object.assign(new Error(code), { code }); }

export function commercialAppConnection({ apiUrl = env.comercialAppApiUrl, token = env.comercialAppServiceToken,
  production = env.nodeEnv === 'production', appEnv = env.appEnv, allowStagingHttp = env.comercialAppAllowStagingHttp } = {}) {
  if (!apiUrl || !token) throw syncError('COMERCIALAPP_NOT_CONFIGURED');
  let base;
  try { base = new URL(apiUrl); } catch { throw syncError('COMERCIALAPP_URL_INVALID'); }
  const local = !production && base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
  const staging = appEnv === 'staging' && allowStagingHttp === true && base.protocol === 'http:';
  if (base.username || base.password || base.search || base.hash ||
      base.pathname !== '/' || !(base.protocol === 'https:' || local || staging)) throw syncError('COMERCIALAPP_URL_INVALID');
  return { origin: base.origin, token };
}

export async function readLimitedCommercialResponse(response, maximumBytes) {
  if (!response.ok) {
    await response.body?.cancel();
    throw syncError(`COMERCIALAPP_HTTP_${response.status}`);
  }
  if (Number(response.headers.get('content-length')) > maximumBytes) {
    await response.body?.cancel();
    throw syncError('COMERCIALAPP_RESPONSE_TOO_LARGE');
  }
  if (!response.body) throw syncError('COMERCIALAPP_EMPTY_RESPONSE');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maximumBytes) {
        await reader.cancel();
        throw syncError('COMERCIALAPP_RESPONSE_TOO_LARGE');
      }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

/*
 * Localização de endereços de obra pelo Precifica (feature 043). Quem fala com o Google é o
 * Precifica (mesma chave, cota e critério de confiança); aqui só vão endereços de obra, nunca
 * dado de colaborador. Sem retentativa: cada endereço consome cota, e quem chama tenta de novo
 * em outro dia.
 */
const MAX_LOCATION_BYTES = 256 * 1024;
const locationSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  placeId: z.string(),
  enderecoEncontrado: z.string(),
  confianca: z.enum(['exata', 'parcial', 'regiao', 'nenhuma']),
  locationType: z.string().nullable(),
  motivo: z.string()
});
const locationResponseSchema = z.object({
  sede: locationSchema.nullable(),
  itens: z.array(locationSchema.extend({ id: z.string() }))
});

function locationFromCommercial(item) {
  if (!item) return null;
  return {
    latitude: item.latitude,
    longitude: item.longitude,
    placeId: item.placeId,
    foundAddress: item.enderecoEncontrado,
    confidence: item.confianca,
    locationType: item.locationType,
    reason: item.motivo
  };
}

export async function locateAddresses(items = [], { includeSede = true, transport = fetch, timeoutMs = 15_000, ...connectionOptions } = {}) {
  const connection = commercialAppConnection(connectionOptions);
  let response;
  try {
    response = await transport(`${connection.origin}/api/integrations/filtroapp/localizacoes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ itens: items.map(({ id, endereco }) => ({ id, endereco })), incluirSede: includeSede }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    throw syncError('COMERCIALAPP_UNAVAILABLE');
  }
  const body = await readLimitedCommercialResponse(response, MAX_LOCATION_BYTES);
  let parsed;
  try {
    parsed = locationResponseSchema.parse(JSON.parse(body.toString('utf8')));
  } catch {
    throw syncError('COMERCIALAPP_CONTRACT_INVALID');
  }
  return {
    sede: locationFromCommercial(parsed.sede),
    items: parsed.itens.map(item => ({ id: item.id, ...locationFromCommercial(item) }))
  };
}
