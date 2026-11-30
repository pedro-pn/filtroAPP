import { z } from 'zod';

import { heldCollaboratorIds } from '../privacy/collaborator-retention.js';
import { isValidCoordinate, nearestSite, ownersAt } from '../work-sites/geo.js';
import {
  BACKFILL_WINDOW_DAYS,
  LOCATION_COLLECTION_START,
  PUNCH_RETENTION_DAYS
} from '../work-sites/thresholds.js';
import {
  createCollaboratorResolver,
  createExternalEmployeeResolver,
  normalizeName,
  normalizeRegistrationNumber,
  parseDateKey
} from './normalize.js';

/*
 * Localização de cada batida do Ponto Mais (feature 043).
 *
 * As batidas ficam em PontoPunchLocation, fora do snapshot de horas/custo (PontoImport): gravar
 * ou regravar localização nunca muda horas, custo, pendências nem o contentHash (FR-004).
 * Coordenadas e endereços valem por 90 dias (D1); depois sobra só o resumo derivado.
 */

const DAY_MS = 86_400_000;
const SAO_PAULO_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
});
const PLUS_CODE_PREFIX = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\s*/i;
const CITY_UF = /^(.+?)\s+-\s+([A-Z]{2})$/;
const STATE_NAME = /^(?:state of|estado d[eoa])\s+(.+)$/i;
const NO_FIX = Symbol('no-fix');

const STATE_UF = new Map(Object.entries({
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF',
  'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS',
  'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI',
  'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO',
  roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO'
}));

export const PUNCH_SOURCES = Object.freeze(['APP', 'APP_OFFLINE', 'WHATSAPP', 'ADJUSTMENT', 'OTHER']);

const punchSchema = z.object({
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sequence: z.number().int().min(0),
  punchTime: z.string().regex(/^\d{2}:\d{2}$/),
  punchType: z.string().max(60).nullable(),
  source: z.enum(PUNCH_SOURCES),
  sourceLabel: z.string().max(200).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  originalLatitude: z.number().min(-90).max(90).nullable(),
  originalLongitude: z.number().min(-180).max(180).nullable(),
  accuracyM: z.number().positive().nullable(),
  noFix: z.boolean(),
  detectedAddress: z.string().max(500).nullable(),
  declaredAddress: z.string().max(500).nullable(),
  city: z.string().max(160).nullable()
});

function dateFromKey(key) {
  return new Date(`${key}T00:00:00.000Z`);
}

function shiftKey(key, days) {
  return new Date(dateFromKey(key).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function saoPauloDateKey(now = new Date()) {
  return SAO_PAULO_DATE.format(now);
}

// Primeiro dia cujo dado bruto ainda pode ser guardado: 90 dias contando hoje (São Paulo).
export function punchRetentionStart(now = new Date()) {
  return shiftKey(saoPauloDateKey(now), -(PUNCH_RETENTION_DAYS - 1));
}

// Corte de gravação: o maior entre o início da coleta e o início da retenção.
export function punchLocationCutoff(now = new Date()) {
  const retention = punchRetentionStart(now);
  return retention > LOCATION_COLLECTION_START ? retention : LOCATION_COLLECTION_START;
}

export function punchSourceOf(softwareMethod, source = null) {
  const text = normalizeName(softwareMethod);
  if (text.includes('whatsapp')) return 'WHATSAPP';
  if (text.includes('offline')) return 'APP_OFFLINE';
  if (text.includes('ajuste') || normalizeName(source).includes('ajuste')) return 'ADJUSTMENT';
  if (text.includes('aplicativo')) return 'APP';
  return 'OTHER';
}

function stripPlusCode(text) {
  return String(text || '').replace(PLUS_CODE_PREFIX, '').trim();
}

/*
 * "Cidade - UF" a partir do endereço aproximado do Ponto Mais. Aceita o formato brasileiro
 * ("…, Itajaí - SC, 88300-000, Brazil"), Plus Code com localidade ("QH57+WG Murici - Igarité,
 * Barra - BA, Brazil") e o estado por extenso ("Niterói, State of Rio de Janeiro, Brazil").
 * Plus Code sem localidade (alto-mar, área remota) não tem cidade.
 */
export function extractCity(address) {
  if (typeof address !== 'string' || !address.trim()) return null;
  const parts = address.split(',').map(part => part.trim()).filter(Boolean);
  for (const part of parts) {
    const match = part.match(CITY_UF);
    if (!match) continue;
    const city = stripPlusCode(match[1]);
    if (city && !/\d/.test(city)) return `${city} - ${match[2]}`;
  }
  for (let index = 1; index < parts.length; index += 1) {
    const state = parts[index].match(STATE_NAME);
    const uf = state ? STATE_UF.get(normalizeName(state[1])) : null;
    const city = stripPlusCode(parts[index - 1]);
    if (uf && city && !/\d/.test(city)) return `${city} - ${uf}`;
  }
  return null;
}

function parseGeolocation(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const [latText, lngText] = value.split(',');
  const latitude = Number(latText);
  const longitude = Number(lngText);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude === 0 && longitude === 0) return NO_FIX;
  return isValidCoordinate(latitude, longitude) ? { latitude, longitude } : null;
}

function trimmedOrNull(value, max = 500) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}

function punchTimeOf(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

// Uma linha do relatório `reports/time_cards` → batida normalizada (sem identidade).
export function normalizePunchLocation(row, sequence) {
  const workDate = parseDateKey(row?.date);
  const punchTime = punchTimeOf(row?.time);
  if (!workDate || !punchTime) return null;
  const final = parseGeolocation(row.geolocation);
  const original = parseGeolocation(row.original_geolocation);
  const noFix = final === NO_FIX || (final === null && original === NO_FIX);
  const point = final && final !== NO_FIX ? final : null;
  const originalPoint = original && original !== NO_FIX ? original : null;
  const accuracy = Number(row.accuracy);
  const detectedAddress = trimmedOrNull(row.original_address);
  const candidate = {
    workDate,
    sequence,
    punchTime,
    punchType: trimmedOrNull(row.time_card_index, 60),
    source: punchSourceOf(row.software_method, row.source),
    sourceLabel: trimmedOrNull(row.software_method, 200),
    latitude: point?.latitude ?? null,
    longitude: point?.longitude ?? null,
    originalLatitude: originalPoint?.latitude ?? null,
    originalLongitude: originalPoint?.longitude ?? null,
    accuracyM: !noFix && Number.isFinite(accuracy) && accuracy > 0 ? accuracy : null,
    noFix,
    detectedAddress,
    declaredAddress: trimmedOrNull(row.edited_address),
    city: extractCity(detectedAddress)
  };
  const parsed = punchSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/*
 * Batidas do relatório com identidade: colaborador externo (matrícula ou nome únicos) e
 * colaborador do cadastro pela mesma regra da normalização (research R4). A sequência é a
 * ordem da batida no dia, por colaborador externo.
 */
export function buildPunchLocations({ timeCards = [], employees = [], collaborators = [], externalLinks = [] } = {}) {
  const resolveExternal = createExternalEmployeeResolver(employees);
  const resolveCollaborator = createCollaboratorResolver({ collaborators, externalLinks });
  const employeesById = new Map(employees.map(employee => [String(employee.id), employee]));
  const sequences = new Map();
  const punches = [];
  let skipped = 0;
  for (const row of timeCards) {
    const externalEmployeeId = resolveExternal({ registrationNumber: row?.registration_number, name: row?.employee_name });
    const workDate = parseDateKey(row?.date);
    if (!externalEmployeeId || !workDate) { skipped += 1; continue; }
    const sequenceKey = `${externalEmployeeId}|${workDate}`;
    const sequence = sequences.get(sequenceKey) || 0;
    const normalized = normalizePunchLocation(row, sequence);
    if (!normalized) { skipped += 1; continue; }
    sequences.set(sequenceKey, sequence + 1);
    const employee = employeesById.get(externalEmployeeId) || {};
    const collaboratorId = resolveCollaborator(externalEmployeeId, {
      registrationNumber: normalizeRegistrationNumber(employee.registration_number || row.registration_number),
      cpf: employee.cpf,
      name: employee.name || row.employee_name
    });
    punches.push({ externalEmployeeId, collaboratorId, ...normalized });
  }
  return { punches, skipped };
}

/*
 * Substitui as batidas da janela efetiva [max(início, corte), fim] numa transação: apaga e
 * recria, sem duplicar e sem manter batida que sumiu do Ponto Mais (FR-005). Linhas anteriores
 * ao corte (expurgadas ou anteriores à coleta) nunca são tocadas.
 */
export async function replacePunchLocations(db, { startDate, endDate, punches = [], now = new Date() }) {
  const cutoff = punchLocationCutoff(now);
  const from = startDate > cutoff ? startDate : cutoff;
  if (from > endDate) return { written: 0, window: null };
  const syncedAt = now;
  const rows = punches
    .filter(item => item.workDate >= from && item.workDate <= endDate)
    .map(item => ({ ...item, workDate: dateFromKey(item.workDate), syncedAt }));
  await db.$transaction(async tx => {
    await tx.pontoPunchLocation.deleteMany({ where: { workDate: { gte: dateFromKey(from), lte: dateFromKey(endDate) } } });
    if (rows.length) await tx.pontoPunchLocation.createMany({ data: rows });
  });
  return { written: rows.length, window: [from, endDate] };
}

// Resumo derivado guardado no expurgo: cidade fica na linha; aqui, local e distância.
export function retainedSummaryOf(punch, sites = []) {
  const empty = {
    insideSiteIds: [], insideProjectIds: [], insideSede: false,
    nearestSiteId: null, nearestProjectId: null, nearestIsSede: false, nearestDistanceM: null
  };
  if (!isValidCoordinate(punch.latitude, punch.longitude)) return empty;
  const point = { latitude: punch.latitude, longitude: punch.longitude };
  const owners = ownersAt(point, sites);
  const nearest = nearestSite(point, sites);
  return {
    insideSiteIds: owners.siteIds,
    insideProjectIds: owners.projectIds,
    insideSede: owners.sede,
    nearestSiteId: nearest?.site.id || null,
    nearestProjectId: nearest?.site.scope === 'SEDE' ? null : nearest?.site.projectId || null,
    nearestIsSede: nearest?.site.scope === 'SEDE',
    nearestDistanceM: nearest ? Math.round(nearest.distanceM) : null
  };
}

/*
 * Expurgo de 90 dias (D1/FR-007): zera coordenadas, precisão e endereços das batidas anteriores
 * ao início da retenção, guardando o resumo derivado contra os locais ativos. Colaboradores sob
 * exceção de retenção (DataRetentionHold COLLABORATOR) ficam intactos.
 */
export async function purgePunchLocations(db, { now = new Date(), sites = [], batchSize = 500 } = {}) {
  const held = await heldCollaboratorIds(db);
  const before = dateFromKey(punchRetentionStart(now));
  const where = {
    purgedAt: null,
    workDate: { lt: before },
    OR: [{ collaboratorId: null }, { collaboratorId: { notIn: held } }]
  };
  let purged = 0;
  for (;;) {
    const batch = await db.pontoPunchLocation.findMany({
      where,
      take: batchSize,
      orderBy: { id: 'asc' },
      select: { id: true, latitude: true, longitude: true }
    });
    if (!batch.length) break;
    await db.$transaction(async tx => {
      for (const item of batch) {
        await tx.pontoPunchLocation.update({
          where: { id: item.id },
          data: {
            retainedSummary: retainedSummaryOf(item, sites),
            latitude: null,
            longitude: null,
            originalLatitude: null,
            originalLongitude: null,
            accuracyM: null,
            detectedAddress: null,
            declaredAddress: null,
            purgedAt: now
          }
        });
      }
    });
    purged += batch.length;
    if (batch.length < batchSize) break;
  }
  return { purged };
}

/*
 * Preenchimento das batidas sem criar PontoImport (FR-006): janelas de até 31 dias, só com
 * colaboradores e batidas do Ponto Mais. Em dry-run (`apply: false`) só conta.
 */
export async function backfillPunchLocations({ db, client, from = LOCATION_COLLECTION_START, to, apply = false, now = new Date() }) {
  const end = to || saoPauloDateKey(now);
  const cutoff = punchLocationCutoff(now);
  let cursor = from > cutoff ? from : cutoff;
  const [employees, collaborators, externalLinks] = await Promise.all([
    client.listEmployees(),
    db.collaborator.findMany({ select: { id: true, name: true, cpf: true, registrationNumber: true } }),
    db.pontoExternalEmployeeLink.findMany({ select: { externalEmployeeId: true, collaboratorId: true } })
  ]);
  const bySource = {};
  let windows = 0;
  let total = 0;
  let written = 0;
  while (cursor <= end) {
    const windowEnd = shiftKey(cursor, BACKFILL_WINDOW_DAYS - 1) < end ? shiftKey(cursor, BACKFILL_WINDOW_DAYS - 1) : end;
    const timeCards = await client.listTimeCards(cursor, windowEnd);
    const { punches } = buildPunchLocations({ timeCards, employees, collaborators, externalLinks });
    const inWindow = punches.filter(item => item.workDate >= cursor && item.workDate <= windowEnd);
    for (const item of inWindow) bySource[item.source] = (bySource[item.source] || 0) + 1;
    total += inWindow.length;
    if (apply) written += (await replacePunchLocations(db, { startDate: cursor, endDate: windowEnd, punches: inWindow, now })).written;
    windows += 1;
    cursor = shiftKey(windowEnd, 1);
  }
  return { windows, punches: total, written, bySource };
}

// Locais ativos usados pelo expurgo e pela conferência.
export async function loadActiveWorkSites(db) {
  if (!db.workSiteLocation?.findMany) return [];
  return db.workSiteLocation.findMany({ where: { status: { in: ['SUGGESTED', 'CONFIRMED'] } } });
}
