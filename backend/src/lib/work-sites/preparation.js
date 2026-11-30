import { createHash } from 'node:crypto';

import prisma from '../prisma.js';
import { isSedeCostCenterCode } from '../acompanhamento/sede-cost-centers.js';
import { locateAddresses } from '../projects/commercialapp-client.js';
import { normalizeName } from '../pontomais/normalize.js';
import { isValidCoordinate } from './geo.js';
import {
  FAILED_LOOKUP_RETRY_DAYS,
  PRECISE_SITE_RADIUS_M,
  PREPARATION_MAX_LOOKUPS,
  REGION_SITE_RADIUS_M
} from './thresholds.js';

/*
 * Locais sugeridos das obras (feature 043, US3 / research R7).
 *
 * Origens, nesta ordem de preferência:
 *   - destinos do orçamento do Precifica (proposta SELECTED): com `geo` vira local direto;
 *     só com texto é localizado pelo Precifica;
 *   - projetos sem proposta selecionada: local do cadastro e locais adicionais de trabalho;
 *   - Sede: endereço configurado no Precifica.
 *
 * Idempotente pelo `sourceKey`: um local existente (inclusive removido) nunca é recriado.
 * Sugestão cuja origem sumiu é descartada (SUPERSEDED); local confirmado nunca muda sem decisão
 * humana (D3). A cota do Google é compartilhada com os orçamentistas: no máximo 25 endereços
 * por execução, e endereço não localizado só é tentado de novo depois de 7 dias (FR-015).
 */

const DAY_MS = 86_400_000;
const ACTIVE = new Set(['SUGGESTED', 'CONFIRMED']);
const AUTOMATIC_ORIGINS = new Set(['BUDGET', 'REGISTRATION']);

function textHash(text) {
  return createHash('sha1').update(normalizeName(text)).digest('hex').slice(0, 16);
}

function trimmed(value, max = 300) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function precisionOf(confidence) {
  return confidence === 'regiao' ? 'REGION' : 'PRECISE';
}

function validGeo(destination, address) {
  const geo = destination?.geo;
  if (!geo || typeof geo !== 'object') return null;
  if (!isValidCoordinate(geo.latitude, geo.longitude)) return null;
  if (trimmed(geo.resolvidoPara) !== address) return null;
  if (!['exata', 'parcial', 'regiao'].includes(geo.confianca)) return null;
  return geo;
}

function siteData({ scope, projectId = null, origin, latitude, longitude, confidence, label, referenceAddress, sourceKey, sourceDetail }) {
  const precision = precisionOf(confidence);
  const data = {
    scope,
    projectId,
    origin,
    status: 'SUGGESTED',
    precision,
    latitude,
    longitude,
    radiusM: precision === 'REGION' ? REGION_SITE_RADIUS_M : PRECISE_SITE_RADIUS_M,
    label: label.slice(0, 120),
    referenceAddress: referenceAddress ? referenceAddress.slice(0, 300) : null,
    geocodeConfidence: confidence || null,
    sourceKey,
    sourceDetail
  };
  return {
    ...data,
    events: { create: { type: 'CREATED', actorUserId: null, after: { origin, latitude, longitude, radiusM: data.radiusM, precision } } }
  };
}

function budgetCandidates(proposal) {
  const destinations = proposal.snapshot?.costBreakdown?.logisticsDestinations;
  if (!Array.isArray(destinations)) return [];
  return destinations.flatMap(destination => {
    const address = trimmed(destination?.address);
    const destinationId = trimmed(destination?.id, 120);
    if (!address || !destinationId) return [];
    return [{
      projectId: proposal.projectId,
      origin: 'BUDGET',
      text: address,
      geo: validGeo(destination, address),
      label: `Orçamento: ${trimmed(destination.name, 100) || 'Obra'}`,
      sourceKey: `budget:${proposal.proposalCode}:${proposal.revisionNumber}:${destinationId}`,
      sourceDetail: {
        proposalCode: proposal.proposalCode,
        revision: proposal.revisionNumber,
        destinationId,
        destinationName: trimmed(destination.name, 100) || null
      }
    }];
  });
}

function registrationCandidates(project) {
  const texts = [project.location, ...(project.additionalWorkLocations || [])].map(value => trimmed(value)).filter(Boolean);
  return [...new Set(texts)].map(text => ({
    projectId: project.id,
    origin: 'REGISTRATION',
    text,
    geo: null,
    label: `Cadastro: ${text}`,
    sourceKey: `registration:${project.id}:${textHash(text)}`,
    sourceDetail: { text }
  }));
}

function mobilizationTime(project) {
  return project?.mobilizationDate ? new Date(project.mobilizationDate).getTime() : -Infinity;
}

export async function prepareWorkSiteSuggestions({ db, locate, now = new Date() }) {
  const projects = (await db.project.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true, code: true, name: true, location: true, additionalWorkLocations: true, mobilizationDate: true }
  })).filter(project => !isSedeCostCenterCode(project.code));
  const projectIds = projects.map(project => project.id);
  const projectsById = new Map(projects.map(project => [project.id, project]));
  const [proposals, sites, syncState] = await Promise.all([
    projectIds.length
      ? db.commercialAppProposal.findMany({
        where: { projectId: { in: projectIds }, selectionStatus: 'SELECTED' },
        select: { projectId: true, proposalCode: true, revisionNumber: true, snapshot: true }
      })
      : [],
    db.workSiteLocation.findMany({ select: { id: true, scope: true, projectId: true, status: true, origin: true, sourceKey: true } }),
    db.pontoSyncState.findUnique({ where: { id: 'pontomais' }, select: { workSitesPreparationWarnings: true } })
  ]);

  const withProposal = new Set(proposals.map(item => item.projectId));
  const candidates = [
    ...proposals.flatMap(budgetCandidates),
    ...projects.filter(project => !withProposal.has(project.id)).flatMap(registrationCandidates)
  ];
  const candidateKeys = new Set(candidates.map(item => item.sourceKey));
  const existingKeys = new Set(sites.map(site => site.sourceKey).filter(Boolean));
  const fresh = candidates.filter(item => !existingKeys.has(item.sourceKey));

  const warnings = [];
  const failedLookups = { ...(syncState?.workSitesPreparationWarnings?.failedLookups || {}) };
  let created = 0;

  // Destinos com coordenada do orçamento: sem consulta ao Google.
  for (const candidate of fresh.filter(item => item.geo)) {
    await db.workSiteLocation.create({
      data: siteData({
        scope: 'PROJECT', projectId: candidate.projectId, origin: candidate.origin,
        latitude: candidate.geo.latitude, longitude: candidate.geo.longitude, confidence: candidate.geo.confianca,
        label: candidate.label, referenceAddress: trimmed(candidate.geo.enderecoEncontrado) || candidate.text,
        sourceKey: candidate.sourceKey, sourceDetail: candidate.sourceDetail
      })
    });
    created += 1;
  }

  // Endereços a localizar, respeitando a cota e o prazo de nova tentativa.
  const retryBefore = now.getTime() - FAILED_LOOKUP_RETRY_DAYS * DAY_MS;
  const pending = fresh
    .filter(item => !item.geo)
    .filter(item => {
      const failure = failedLookups[textHash(item.text)];
      return !failure || new Date(failure.lastTriedAt).getTime() <= retryBefore;
    })
    .sort((a, b) => mobilizationTime(projectsById.get(b.projectId)) - mobilizationTime(projectsById.get(a.projectId)));
  const lookups = pending.slice(0, PREPARATION_MAX_LOOKUPS);
  if (pending.length > lookups.length) {
    warnings.push({
      projectId: null,
      message: `${pending.length - lookups.length} endereços ficaram para a próxima execução (limite de ${PREPARATION_MAX_LOOKUPS} por vez).`
    });
  }
  const needsSede = !sites.some(site => site.scope === 'SEDE' && ACTIVE.has(site.status));

  if (lookups.length || needsSede) {
    let response = null;
    try {
      response = await locate(lookups.map((item, index) => ({ id: String(index), endereco: item.text })), { includeSede: needsSede });
    } catch (error) {
      warnings.push({
        projectId: null,
        message: `Não foi possível consultar o Precifica (${typeof error?.code === 'string' ? error.code : 'erro desconhecido'}). Os locais existentes foram mantidos; a sugestão será tentada de novo.`
      });
    }
    if (response) {
      const byId = new Map((response.items || []).map(item => [item.id, item]));
      for (const [index, candidate] of lookups.entries()) {
        const result = byId.get(String(index));
        const key = textHash(candidate.text);
        if (!result || !isValidCoordinate(result.latitude, result.longitude)) {
          failedLookups[key] = { lastTriedAt: now.toISOString(), motivo: result?.reason || 'Endereço não localizado.' };
          warnings.push({ projectId: candidate.projectId, message: `Não foi possível localizar "${candidate.text}": ${failedLookups[key].motivo}` });
          continue;
        }
        delete failedLookups[key];
        await db.workSiteLocation.create({
          data: siteData({
            scope: 'PROJECT', projectId: candidate.projectId, origin: candidate.origin,
            latitude: result.latitude, longitude: result.longitude, confidence: result.confidence,
            label: candidate.label, referenceAddress: result.foundAddress || candidate.text,
            sourceKey: candidate.sourceKey, sourceDetail: candidate.sourceDetail
          })
        });
        created += 1;
      }
      const sede = response.sede;
      if (needsSede && sede && isValidCoordinate(sede.latitude, sede.longitude)) {
        const sourceKey = `sede:precifica:${textHash(sede.placeId || sede.foundAddress)}`;
        if (!existingKeys.has(sourceKey)) {
          await db.workSiteLocation.create({
            data: siteData({
              scope: 'SEDE', origin: 'BUDGET', latitude: sede.latitude, longitude: sede.longitude,
              confidence: sede.confidence, label: 'Sede', referenceAddress: sede.foundAddress,
              sourceKey, sourceDetail: { source: 'precifica', placeId: sede.placeId || null }
            })
          });
          created += 1;
        }
      }
    }
  }

  // Sugestão automática cuja origem sumiu (outra revisão, cadastro alterado) deixa de valer.
  let superseded = 0;
  for (const site of sites) {
    if (site.status !== 'SUGGESTED' || !AUTOMATIC_ORIGINS.has(site.origin) || site.scope !== 'PROJECT') continue;
    if (!projectsById.has(site.projectId) || !site.sourceKey || candidateKeys.has(site.sourceKey)) continue;
    await db.workSiteLocation.update({
      where: { id: site.id },
      data: { status: 'DISMISSED', events: { create: { type: 'SUPERSEDED', actorUserId: null, note: 'A origem da sugestão mudou.' } } }
    });
    superseded += 1;
  }

  return { created, superseded, warnings, preparationWarnings: { warnings, failedLookups } };
}

/*
 * Botão "Atualizar sugestões": prepara na hora e grava a data e os avisos em PontoSyncState,
 * como a manutenção diária faz. Falha do Precifica vira aviso, nunca erro (US3, cenário 6).
 */
export async function prepareAndRecordWorkSites({ db = prisma, locate = locateAddresses, now = new Date() } = {}) {
  const result = await prepareWorkSiteSuggestions({ db, locate, now });
  await db.pontoSyncState.upsert({
    where: { id: 'pontomais' },
    create: { id: 'pontomais', workSitesPreparedAt: now, workSitesPreparationWarnings: result.preparationWarnings },
    update: { workSitesPreparedAt: now, workSitesPreparationWarnings: result.preparationWarnings }
  });
  return { created: result.created, superseded: result.superseded, warnings: result.warnings };
}
