import { z } from 'zod';

import { IntegrationApiError } from '../../middleware/api-request-context.js';
import prisma from '../prisma.js';
import { clearProjectDerivedCaches } from '../resource-list-cache.js';
import { projectChannelWhere } from './distribution.js';

// Situação comercial do projeto no CRM (Prisma), enviada depois da criação do projeto.
// É um aviso para conferência: nada aqui arquiva, cancela ou altera o projeto.
export const CRM_COMMERCIAL_STATUSES = Object.freeze(['WON', 'LOST', 'DISCARDED', 'REOPENED', 'POSTPONED', 'CANCELLED', 'DELETED']);
// Venda que ainda pode voltar: aviso em amarelo, não em vermelho.
const UNDECIDED_STATUSES = new Set(['REOPENED', 'POSTPONED']);

const STATUS_LABELS = Object.freeze({
  WON: 'Venda confirmada no Prisma',
  LOST: 'Perdido no Prisma',
  DISCARDED: 'Descartado no Prisma',
  REOPENED: 'Venda reaberta no Prisma',
  POSTPONED: 'Venda adiada no Prisma',
  CANCELLED: 'Missão cancelada no Prisma',
  DELETED: 'Oportunidade excluída no Prisma'
});

export const CRM_COMMERCIAL_STATUS_NOTIFICATION_KIND = 'PROJECT_CRM_COMMERCIAL_STATUS';

const NOTIFICATION_TITLES = Object.freeze({
  LOST: 'Projeto perdido no Prisma',
  DISCARDED: 'Projeto descartado no Prisma',
  REOPENED: 'Venda do projeto reaberta no Prisma',
  POSTPONED: 'Venda do projeto adiada no Prisma',
  CANCELLED: 'Missão cancelada no Prisma',
  DELETED: 'Oportunidade do projeto excluída no Prisma'
});

export function crmCommercialStatusNotificationTitle(status) {
  return NOTIFICATION_TITLES[status] || 'Situação comercial do projeto mudou no Prisma';
}

export function crmCommercialStatusLabel(status) {
  return STATUS_LABELS[status] || 'Situação comercial alterada no Prisma';
}

const optionalText = max => z.string().trim().max(max).nullable().optional().transform(value => value || null);

const statusSchema = z.object({
  status: z.enum(CRM_COMMERCIAL_STATUSES),
  reason: optionalText(500),
  changedAt: z.iso.datetime({ offset: true }).nullable().optional().transform(value => value ? new Date(value) : null),
  dealId: z.string().trim().min(1).max(180),
  missionId: optionalText(180),
  missionNumber: optionalText(40),
  externalUrl: z.url().max(2000).refine(value => /^https:\/\//i.test(value), 'Use um endereço HTTPS.').nullable().optional()
    .transform(value => value || null),
  sourceVersion: z.string().trim().regex(/^[0-9]{1,18}$/, 'Versão deve ser um inteiro positivo.'),
  sourceUpdatedAt: z.iso.datetime({ offset: true }).transform(value => new Date(value))
}).strict();

export function validateCrmCommercialStatus(input) {
  return statusSchema.parse(input);
}

const compareVersions = (left, right) => {
  const a = BigInt(left), b = BigInt(right);
  return a === b ? 0 : a > b ? 1 : -1;
};

const iso = value => value ? new Date(value).toISOString() : null;

function sameContent(existing, input) {
  return existing.status === input.status && (existing.reason || null) === input.reason &&
    iso(existing.changedAt) === iso(input.changedAt) && existing.dealId === input.dealId &&
    (existing.missionId || null) === input.missionId && (existing.missionNumber || null) === input.missionNumber &&
    (existing.externalUrl || null) === input.externalUrl && iso(existing.sourceUpdatedAt) === iso(input.sourceUpdatedAt);
}

export async function upsertCrmCommercialStatus(database, projectId, rawInput, { now = new Date() } = {}) {
  const input = validateCrmCommercialStatus(rawInput);
  const project = await database.project.findFirst({
    where: { ...projectChannelWhere('api'), id: projectId },
    select: { id: true }
  });
  if (!project) throw new IntegrationApiError(404, 'NOT_FOUND', 'Projeto não encontrado.');

  const mutate = async tx => {
    const existing = await tx.projectCrmCommercialStatus.findUnique({ where: { projectId } });
    const result = outcome => ({ outcome, projectId, commercialStatus: (outcome === 'IGNORED_OLDER' ? existing : input).status,
      sourceVersion: input.sourceVersion });
    if (existing) {
      const order = compareVersions(input.sourceVersion, existing.sourceVersion);
      if (order < 0) return result('IGNORED_OLDER');
      if (order === 0) {
        if (!sameContent(existing, input)) {
          throw new IntegrationApiError(409, 'SOURCE_VERSION_CONFLICT', 'A versão recebida já existe com dados diferentes.');
        }
        await tx.projectCrmCommercialStatus.update({ where: { projectId }, data: { lastSyncedAt: now } });
        return result('REPLAYED');
      }
    }
    // A ciência vale para a situação em que foi dada. Venda confirmada de novo limpa a ciência,
    // para que uma perda futura volte a avisar.
    const keepAcknowledgement = existing && input.status !== 'WON' && existing.acknowledgedStatus === input.status;
    const data = {
      status: input.status, reason: input.reason, changedAt: input.changedAt, dealId: input.dealId,
      missionId: input.missionId, missionNumber: input.missionNumber, externalUrl: input.externalUrl,
      sourceVersion: input.sourceVersion, sourceUpdatedAt: input.sourceUpdatedAt, lastSyncedAt: now,
      ...(keepAcknowledgement ? {} : { acknowledgedStatus: null, acknowledgedAt: null, acknowledgedByUserId: null })
    };
    await tx.projectCrmCommercialStatus.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
    const previousStatus = existing?.status ?? 'WON';
    if (input.status !== 'WON' && input.status !== previousStatus) {
      await tx.notificationEvent.upsert({
        where: { dedupeKey: `crm-commercial-status:${projectId}:${input.sourceVersion}` },
        create: {
          kind: CRM_COMMERCIAL_STATUS_NOTIFICATION_KIND, dedupeKey: `crm-commercial-status:${projectId}:${input.sourceVersion}`,
          projectId, data: { status: input.status, reason: input.reason, previousStatus }
        },
        update: {}
      });
    }
    return result(existing ? 'UPDATED' : 'CREATED');
  };

  let response;
  if (!database.$transaction) response = await mutate(database);
  for (let attempt = 0; !response && attempt < 3; attempt += 1) {
    try {
      response = await database.$transaction(mutate, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (!['P2034', 'P2002'].includes(error?.code) || attempt === 2) throw error;
    }
  }
  if (['CREATED', 'UPDATED'].includes(response.outcome)) clearProjectDerivedCaches();
  return response;
}

// Selo do cartão do Acompanhamento: só enquanto a situação não foi conferida.
export function crmCommercialStatusAlert(row) {
  if (!row || row.status === 'WON' || row.acknowledgedStatus === row.status) return null;
  return { code: 'CRM_COMERCIAL', level: UNDECIDED_STATUSES.has(row.status) ? 'warn' : 'danger', label: crmCommercialStatusLabel(row.status) };
}

export async function crmCommercialStatusAlertsByProject(projectIds, client = prisma) {
  if (!projectIds.length) return new Map();
  const rows = await client.projectCrmCommercialStatus.findMany({
    where: { projectId: { in: projectIds }, status: { not: 'WON' } },
    select: { projectId: true, status: true, acknowledgedStatus: true }
  });
  return new Map(rows.map(row => [row.projectId, crmCommercialStatusAlert(row)]).filter(([, alert]) => alert));
}

export function publicCrmCommercialStatus(row, acknowledgedBy = null) {
  if (!row) return null;
  return {
    status: row.status,
    label: crmCommercialStatusLabel(row.status),
    reason: row.reason ?? null,
    changedAt: iso(row.changedAt),
    missionNumber: row.missionNumber ?? null,
    externalUrl: row.externalUrl ?? null,
    receivedAt: iso(row.updatedAt),
    pendingReview: Boolean(crmCommercialStatusAlert(row)),
    acknowledged: row.status !== 'WON' && row.acknowledgedStatus === row.status
      ? { at: iso(row.acknowledgedAt), by: acknowledgedBy } : null
  };
}

export async function getProjectCrmCommercialStatus(projectId, client = prisma) {
  const row = await client.projectCrmCommercialStatus.findUnique({ where: { projectId } });
  if (!row) return null;
  const user = row.acknowledgedByUserId
    ? await client.user.findUnique({ where: { id: row.acknowledgedByUserId }, select: { name: true } })
    : null;
  return publicCrmCommercialStatus(row, user?.name ?? null);
}

export class CrmCommercialStatusError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

// "Manter projeto": registra quem conferiu a situação atual. Recusa se a situação mudou
// entre a leitura e o clique, para não dar ciência a algo que a pessoa não viu.
export async function acknowledgeProjectCrmCommercialStatus(projectId, { userId, status }, client = prisma, { now = new Date() } = {}) {
  const updated = await client.projectCrmCommercialStatus.updateMany({
    where: { projectId, status, NOT: { status: 'WON' } },
    data: { acknowledgedStatus: status, acknowledgedAt: now, acknowledgedByUserId: userId }
  });
  if (!updated.count) {
    throw new CrmCommercialStatusError(409, 'A situação comercial mudou. Atualize a página e confira de novo.');
  }
  clearProjectDerivedCaches();
  return getProjectCrmCommercialStatus(projectId, client);
}
