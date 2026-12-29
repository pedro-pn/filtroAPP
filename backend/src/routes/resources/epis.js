import crypto from 'node:crypto';
import { collaboratorVisibilityWhere, isCollaboratorVisible, workforceVisibilityError } from '../../lib/collaborators/workforce-policy.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';

import asyncHandler from '../../lib/async-handler.js';
import { defineRoute } from '../../lib/api-contract/registry.js';
import { AUDIT_ENTITY_TYPES, AUDIT_MODULES, recordAuditEvent } from '../../lib/audit/events.js';
import {
  effectiveEpiRole,
  effectiveEpiRoleData,
  epiRoleSnapshotData,
  roleNameForEpiRequest
} from '../../lib/epi/collaborators.js';
import { saveEpiPdf } from '../../lib/epi-docx.js';
import { epiSignatureImageHash } from '../../lib/epi/evidence-pdf.js';
import { sortJobRolesByName } from '../../lib/job-roles/index.js';
import {
  decodableSignatureImageDataUrl,
  signatureEvidenceFromRequest,
  signatureTokenExpiresAt
} from '../../lib/signatures/common.js';
import { hasModuleRole } from '../../lib/module-roles.js';
import prisma from '../../lib/prisma.js';
import { SIGNATURE_EPI_LEGACY_NOTICE_VERSIONS, SIGNATURE_EPI_NOTICE_VERSION, validatePrivacyNoticeAcknowledgement } from '../../lib/privacy-consent.js';
import { createMemoryRateLimit, expensiveRouteLimit } from '../../lib/rate-limit.js';
import { requireAuth } from '../../middleware/auth.js';
import env from '../../config/env.js';
import { makeCommonSchemas } from '../../../../shared/schemas/common.js';

import { opsRoute, FILE, EMPTY, jsonResponseSchema, libValidatedBodySchema } from '../../lib/api-contract/domains/operacoes.js';
const router = Router();
const commonSchemas = makeCommonSchemas(z);
const EPI_SIGNATURE_TOKEN_DAYS = 7;
const EPI_SIGNED_PUBLIC_PDF_HOURS = 24;
const publicSignatureLimiter = createMemoryRateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Muitas tentativas. Tente novamente mais tarde.'
});
const publicPdfCache = new Map();
const PUBLIC_PDF_CACHE_MAX = 100;

const profileSchema = z.object({
  cpf: z.string().trim().max(40).optional().nullable(),
  registrationNumber: z.string().trim().max(80).optional().nullable(),
  admissionDate: z.string().trim().optional().nullable(),
  roleOverrideJobRoleId: z.string().trim().min(1).optional().nullable()
});

const optionalCaSchema = commonSchemas.optionalTrimmedString({ max: 80, emptyAs: '' });
const DEFAULT_EPI_SIZES = ['P', 'M', 'G', 'GG', 'XG', 'Especial'];

const sizeSchema = z.string().trim().max(40, 'O tamanho deve ter no máximo 40 caracteres.');

const catalogSchema = z.object({
  name: commonSchemas.nonEmptyTrimmedString({ max: 180 }),
  ca: optionalCaSchema,
  hasSizes: z.boolean().optional(),
  sizes: z.array(sizeSchema.min(1, 'Informe um tamanho válido.')).max(100).refine(
    sizes => new Set(sizes.map(size => size.toLocaleLowerCase('pt-BR'))).size === sizes.length,
    'Não repita os tamanhos disponíveis.'
  ).optional(),
  isActive: z.boolean().optional()
});

function parseEpiCatalogData(input, current = null) {
  const data = (current ? catalogSchema.partial() : catalogSchema).parse(input);
  const hasSizes = data.hasSizes ?? current?.hasSizes ?? false;
  const sizes = hasSizes
    ? data.sizes ?? (current?.sizes?.length ? current.sizes : [...DEFAULT_EPI_SIZES])
    : [];
  if (hasSizes && !sizes.length) {
    throw new z.ZodError([{
      code: z.ZodIssueCode.custom,
      path: ['sizes'],
      message: 'Informe pelo menos um tamanho disponível.'
    }]);
  }
  return { ...data, isActive: data.isActive ?? current?.isActive ?? true, hasSizes, sizes };
}

function resolveEpiRecordSize(catalogItem, value) {
  if (!catalogItem?.hasSizes) return null;
  const size = sizeSchema.optional().nullable().parse(value);
  if (!size || !catalogItem.sizes.includes(size)) {
    throw new z.ZodError([{
      code: z.ZodIssueCode.custom,
      path: ['size'],
      message: `Selecione um dos tamanhos disponíveis para ${catalogItem.name}.`
    }]);
  }
  return size;
}

const recordSchema = z.object({
  catalogItemId: z.string().trim().optional().nullable(),
  epiName: commonSchemas.nonEmptyTrimmedString({ max: 180, message: 'Informe o nome do EPI.' }),
  ca: optionalCaSchema,
  size: sizeSchema.optional().nullable(),
  // O banco aplica o padrão apenas na criação, preservando quantidade em edições parciais.
  quantity: z.coerce.number().int('Quantidade deve ser um número inteiro.').positive('Quantidade deve ser maior que zero.').max(999).optional(),
  lendDate: z.string().trim().min(1, 'Informe a data de fornecimento.'),
  devolutionDate: z.string().trim().optional().nullable()
});

const createRecordSchema = recordSchema.extend({
  newCatalogItem: catalogSchema.pick({ hasSizes: true, sizes: true }).optional()
}).refine(data => !data.catalogItemId || !data.newCatalogItem, {
  message: 'Configure tamanhos apenas ao cadastrar um novo EPI.',
  path: ['newCatalogItem']
});

const signatureRequestSchema = z.object({
  recordIds: commonSchemas.stringIdList({ min: 1, max: 100 })
});

const returnRecordSchema = z.object({
  quantity: z.coerce.number().int('Quantidade deve ser um número inteiro.').positive('Quantidade deve ser maior que zero.').max(999),
  devolutionDate: z.string().trim().min(1, 'Informe a data de devolução.')
}).strict();

const returnRecordsSchema = z.object({
  devolutionDate: returnRecordSchema.shape.devolutionDate,
  // Confirmação explícita para trocar uma devolução ainda não assinada; o link anterior é revogado.
  replacePending: z.boolean().optional(),
  items: z.array(z.object({
    recordId: z.string().trim().min(1),
    quantity: returnRecordSchema.shape.quantity
  }).strict()).min(1, 'Selecione ao menos um EPI.').max(100)
}).strict().refine(data => new Set(data.items.map(item => item.recordId)).size === data.items.length, {
  message: 'O mesmo EPI foi informado mais de uma vez.',
  path: ['items']
});

const archiveRecordsSchema = z.object({
  recordIds: commonSchemas.stringIdList({ min: 1, max: 100 }),
  archived: z.boolean().default(true)
});

export const publicSignatureConfirmSchema = z.object({
  signerName: z.string().trim().min(2).max(160),
  signatureImageDataUrl: z.string().trim().min(1).max(750_000),
  privacyNoticeAccepted: z.boolean().optional(),
  privacyNoticeVersion: z.string().trim().optional().nullable()
}).superRefine((data, ctx) => {
  const error = validatePrivacyNoticeAcknowledgement(data, SIGNATURE_EPI_NOTICE_VERSION, {
    legacyVersions: SIGNATURE_EPI_LEGACY_NOTICE_VERSIONS
  });
  if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['privacyNoticeVersion'], message: error });
});

function invalidSignatureImageError() {
  return new z.ZodError([{
    code: z.ZodIssueCode.custom,
    path: ['signatureImageDataUrl'],
    message: 'Assinatura visual invalida.'
  }]);
}

function epiReturnConflictError() {
  const error = new Error('Já existe uma devolução pendente ou assinada para este EPI.');
  error.status = 409;
  error.statusCode = 409;
  return error;
}

function isUniqueConstraintError(error) {
  return error?.code === 'P2002';
}

export function requireEpiAccess(req, res, next) {
  if (hasModuleRole(req.auth?.user, ['epi:technician', 'epi:collaborator'])) {
    return next();
  }
  return res.status(403).json({ error: 'Acesso restrito ao módulo de EPI.' });
}

export function requireEpiTechnician(req, res, next) {
  if (hasModuleRole(req.auth?.user, 'epi:technician')) {
    return next();
  }
  return res.status(403).json({ error: 'Acesso restrito aos técnicos de EPI.' });
}

export function isEpiTechnician(user) {
  return hasModuleRole(user, 'epi:technician');
}

function isEpiCollaborator(user) {
  return hasModuleRole(user, 'epi:collaborator');
}

export function parseDateOnly(value, fieldName) {
  if (!value) return null;
  const match = String(value).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const invalid = () => {
    const error = new z.ZodError([{
      code: z.ZodIssueCode.custom,
      path: [fieldName],
      message: 'Data inválida. Use DD/MM/YYYY.'
    }]);
    throw error;
  };
  if (!match) invalid();

  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) invalid();
  if (year < 1900 || year > 2100 || month < 1 || month > 12) invalid();

  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) invalid();

  const date = new Date(`${yearText}-${monthText}-${dayText}T12:00:00.000-03:00`);
  if (Number.isNaN(date.getTime())) {
    invalid();
  }
  return date;
}

export function assertEpiDateOrder(lendDate, devolutionDate) {
  if (!lendDate || !devolutionDate) return;
  if (new Date(devolutionDate).getTime() >= new Date(lendDate).getTime()) return;
  throw new z.ZodError([{
    code: z.ZodIssueCode.custom,
    path: ['devolutionDate'],
    message: 'Data de devolução não pode ser anterior à data de fornecimento.'
  }]);
}

function normalizeNullableText(value) {
  const text = String(value || '').trim();
  return text || null;
}

function cpfDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

function isValidCpf(value) {
  const digits = cpfDigits(value);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  const numbers = digits.split('').map(Number);
  const calc = length => {
    const sum = numbers.slice(0, length).reduce((total, digit, index) => total + digit * (length + 1 - index), 0);
    const mod = (sum * 10) % 11;
    return mod === 10 ? 0 : mod;
  };

  return calc(9) === numbers[9] && calc(10) === numbers[10];
}

function formatCpf(value) {
  const digits = cpfDigits(value);
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

function normalizeCpf(value) {
  const digits = cpfDigits(value);
  if (!digits) return null;
  if (!isValidCpf(digits)) {
    const error = new Error('CPF inválido.');
    error.status = 400;
    error.statusCode = 400;
    throw error;
  }
  return formatCpf(digits);
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function createToken() {
  return crypto.randomBytes(32).toString('hex');
}

function publicSignUrl(token) {
  const base = String(env.appUrl || '').replace(/\/+$/, '');
  const path = `/epi/assinar/${encodeURIComponent(token)}`;
  return base ? `${base}${path}` : path;
}

function publicSignatureResult(record, token) {
  return {
    record,
    token,
    signUrl: publicSignUrl(token)
  };
}

function signedPublicPdfExpiresAt(signedAt = new Date()) {
  return new Date(new Date(signedAt).getTime() + EPI_SIGNED_PUBLIC_PDF_HOURS * 60 * 60 * 1000);
}

function contentDisposition(fileName) {
  const ascii = fileName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._\-]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

function selectedCollaboratorFields() {
  return {
    include: {
      jobRole: true,
      epiProfile: { include: { roleOverrideJobRole: true } },
      epiRecords: {
        select: {
          id: true,
          collaboratorId: true,
          catalogItemId: true,
          epiName: true,
          ca: true,
          size: true,
          quantity: true,
          lendDate: true,
          devolutionDate: true,
          signatureRequestId: true,
          signatureSignerName: true,
          signedAt: true,
          pendingReturn: true,
          returnSourceRecordId: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
          catalogItem: true,
          signatureRequest: { select: { id: true, status: true, expiresAt: true, signedAt: true } }
        },
        orderBy: [{ lendDate: 'desc' }, { createdAt: 'desc' }]
      }
    }
  };
}

function epiCollaboratorDto(collaborator) {
  const effectiveRole = effectiveEpiRoleData(collaborator);
  const returns = new Map();
  for (const record of collaborator.epiRecords || []) {
    if (!record.returnSourceRecordId) continue;
    const balance = returns.get(record.returnSourceRecordId) || { returnedQuantity: 0, pendingReturnQuantity: 0 };
    if (record.pendingReturn && !record.archivedAt) balance.pendingReturnQuantity += record.quantity;
    else if (!record.pendingReturn && (record.signedAt || record.signatureImageDataUrl)) balance.returnedQuantity += record.quantity;
    returns.set(record.returnSourceRecordId, balance);
  }
  return {
    ...collaborator,
    epiRecords: (collaborator.epiRecords || []).map(record => {
      const balance = returns.get(record.id) || { returnedQuantity: 0, pendingReturnQuantity: 0 };
      return {
        ...record,
        ...balance,
        remainingQuantity: record.devolutionDate ? 0 : Math.max(0, record.quantity - balance.returnedQuantity)
      };
    }),
    currentJobRole: collaborator.jobRole,
    roleOverrideJobRole: collaborator.epiProfile?.roleOverrideJobRole || null,
    effectiveRole,
    // Alias de leitura durante a migração do cliente; nunca é aceito como escrita canônica.
    role: collaborator.jobRole?.name || '',
    epiRoleOverride: collaborator.epiProfile?.roleOverrideJobRole?.name || null
  };
}

async function loadEpiRoleSnapshot(tx, collaboratorId) {
  const collaborator = await tx.collaborator.findUniqueOrThrow({
    where: { id: collaboratorId },
    include: { jobRole: true, epiProfile: { include: { roleOverrideJobRole: true } } }
  });
  return epiRoleSnapshotData(collaborator);
}

export function epiCollaboratorAccessWhere(auth) {
  if (isEpiTechnician(auth?.user)) return {};
  if (isEpiCollaborator(auth?.user)) {
    return { id: auth?.user?.collaboratorId || '__NO_MATCH__' };
  }
  return { id: '__NO_MATCH__' };
}

export function canAccessEpiCollaborator(auth, collaboratorId) {
  if (isEpiTechnician(auth?.user)) return true;
  return isEpiCollaborator(auth?.user) && auth?.user?.collaboratorId === collaboratorId;
}

function assertEpiCollaboratorAccess(req, collaboratorId) {
  if (canAccessEpiCollaborator(req.auth, collaboratorId)) return;
  const error = new Error('Você não tem permissão para acessar este colaborador.');
  error.status = 403;
  error.statusCode = 403;
  throw error;
}

function documentRecordFilter({ archived = false, recordIds = null } = {}) {
  const where = {};
  if (Array.isArray(recordIds)) where.id = { in: recordIds };
  else {
    where.archivedAt = archived ? { not: null } : null;
    if (!archived) where.pendingReturn = false;
  }
  return where;
}

async function collaboratorForDocument(collaboratorId, options = {}, tx = prisma) {
  return tx.collaborator.findUniqueOrThrow({
    where: { id: collaboratorId },
    include: {
      jobRole: true,
      epiProfile: { include: { roleOverrideJobRole: true } },
      epiRecords: {
        where: documentRecordFilter(options),
        orderBy: [{ lendDate: 'asc' }, { createdAt: 'asc' }],
        include: {
          signatureRequest: {
            select: {
              id: true,
              status: true,
              createdAt: true,
              signedAt: true,
              signatureImageDataUrl: true,
              signatureSignerName: true,
              validationCode: true,
              sourceDocumentHash: true,
              signatureImageHash: true,
              signedPdfHash: true,
              ipAddress: true,
              userAgent: true,
              privacyNoticeAcceptedAt: true,
              privacyNoticeVersion: true,
              auditLogs: { orderBy: { createdAt: 'asc' } }
            }
          }
        }
      }
    }
  });
}

async function findRequestByToken(rawToken, tx = prisma) {
  return tx.epiSignatureRequest.findUnique({
    where: { tokenHash: tokenHash(rawToken) },
    include: {
      collaborator: { include: { jobRole: true, epiProfile: { include: { roleOverrideJobRole: true } } } },
      records: { orderBy: [{ lendDate: 'asc' }, { createdAt: 'asc' }] },
      auditLogs: { orderBy: { createdAt: 'asc' } }
    }
  });
}

export function requestStatus(request) {
  if (!request) return 'INVALID';
  if (request.expiresAt <= new Date()) return 'EXPIRED';
  if (request.status === 'SIGNED') return 'SIGNED';
  if (request.status === 'EXPIRED') return 'EXPIRED';
  if ((request.records || []).some(record => record.archivedAt)) return 'EXPIRED';
  if (Array.isArray(request.records) && !request.records.length) return 'INVALID';
  return 'ACTIVE';
}

export async function expirePendingPublicEpiRequest(tx, request, evidence = {}) {
  if (!request?.id) return false;
  const expired = await tx.epiSignatureRequest.updateMany({
    where: {
      id: request.id,
      status: 'PENDING',
      expiresAt: { lte: new Date() }
    },
    data: { status: 'EXPIRED' }
  });
  if (expired.count !== 1) return false;

  await logEpiSignatureRequestEvent(tx, request, 'EXPIRED', evidence);
  return true;
}

function isActivePendingRequest(request) {
  if (!request) return false;
  return request.status === 'PENDING' && request.expiresAt > new Date();
}

export function publicEpiSignaturePayload(request, status = requestStatus(request)) {
  if (!request || status === 'INVALID') return { status };
  if (status !== 'ACTIVE') {
    return {
      status,
      expiresAt: request.expiresAt || null,
      signedAt: request.signedAt || null,
      collaborator: null,
      records: []
    };
  }
  return {
    status,
    expiresAt: request.expiresAt || null,
    signedAt: request.signedAt || null,
    collaborator: {
      id: request.collaborator.id,
      name: request.collaborator.name,
      role: roleNameForEpiRequest(request)
    },
    records: (request.records || []).map(record => ({
      id: record.id,
      collaboratorId: record.collaboratorId,
      catalogItemId: record.catalogItemId,
      epiName: record.epiName,
      ca: record.ca,
      size: record.size ?? null,
      quantity: record.quantity,
      lendDate: record.lendDate,
      devolutionDate: record.devolutionDate,
      // Quem assina precisa saber se confirma uma entrega ou uma devolução.
      isReturn: !!record.returnSourceRecordId,
      signatureRequestId: record.signatureRequestId,
      signedAt: record.signedAt,
      archivedAt: record.archivedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    }))
  };
}

export async function activePublicEpiRequestOrThrow(token, tx = prisma) {
  const request = await findRequestByToken(token, tx);
  const status = requestStatus(request);
  if (status !== 'ACTIVE') {
    const error = new Error('Link de assinatura indisponível.');
    error.status = status === 'INVALID' ? 404 : 410;
    error.statusCode = error.status;
    throw error;
  }
  return request;
}

export async function publicPdfEpiRequestOrThrow(token, tx = prisma) {
  const request = await findRequestByToken(token, tx);
  const status = requestStatus(request);
  if (status !== 'ACTIVE' && status !== 'SIGNED') {
    const error = new Error('Link de assinatura indisponível.');
    error.status = status === 'INVALID' ? 404 : 410;
    error.statusCode = error.status;
    throw error;
  }
  return request;
}

async function createEpiSignatureRequestAuditLog(tx, requestId, action, evidence = {}) {
  if (!requestId) return null;
  return recordAuditEvent(tx, {
    module: AUDIT_MODULES.EPI,
    entityType: AUDIT_ENTITY_TYPES.EPI_SIGNATURE_REQUEST,
    entityId: requestId,
    action,
    evidence
  });
}

async function logEpiSignatureRequestEvent(tx, request, action, evidence = {}) {
  if (!request?.id) return;
  await createEpiSignatureRequestAuditLog(tx, request.id, action, evidence);
}

export function assertNoActivePendingEpiSignatureRequest(record) {
  if (!isActivePendingRequest(record?.signatureRequest)) return;
  const error = new Error('EPI com solicitação de assinatura ativa não pode ser alterado. Aguarde a assinatura ou expire a solicitação.');
  error.status = 409;
  error.statusCode = 409;
  throw error;
}

function assertNotPendingReturnRevision(record) {
  if (!record?.pendingReturn) return;
  const error = new Error('EPI com devolução pendente de assinatura não pode ser alterado ou removido. Reemita ou revogue a solicitação de devolução.');
  error.status = 409;
  error.statusCode = 409;
  throw error;
}

export function assertCanDeleteEpiRecord(record) {
  assertNotPendingReturnRevision(record);
  if (!record?.signedAt && !record?.signatureImageDataUrl
    && record?.signatureRequest?.status !== 'SIGNED'
    && !record?.signatureRequest?.signedAt && !record?.signatureRequest?.signatureImageDataUrl) return;
  const error = new Error('EPI assinado não pode ser removido: a ficha de entrega é guardada por 20 anos (NR-6). Arquive o registro para preservá-lo.');
  error.code = 'EPI_SIGNED_HISTORY_LOCKED';
  error.status = 409;
  error.statusCode = 409;
  throw error;
}

export function assertCanUpdateEpiRecord(record) {
  assertNotPendingReturnRevision(record);
  assertNoActivePendingEpiSignatureRequest(record);
  if (!record?.signedAt && !record?.signatureImageDataUrl) return;
  const error = new Error('EPI assinado não pode ser alterado: a evidência assinada é guardada por 20 anos (NR-6). Arquive o registro para preservá-la.');
  error.code = 'EPI_SIGNED_HISTORY_LOCKED';
  error.status = 409;
  error.statusCode = 409;
  throw error;
}

export function isSignedEpiReturnUpdate(record, data) {
  if (!record || (!record.signedAt && !record.signatureImageDataUrl)) return false;
  const changedFields = Object.entries(data || {})
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  return changedFields.length === 1
    && changedFields[0] === 'devolutionDate'
    && !!data.devolutionDate
    && !record.devolutionDate;
}

function signedEpiReturnRevisionData(record, devolutionDate, userId, quantity) {
  return {
    collaboratorId: record.collaboratorId,
    catalogItemId: record.catalogItemId || null,
    epiName: record.epiName,
    ca: record.ca,
    size: record.size ?? null,
    quantity,
    lendDate: record.lendDate,
    devolutionDate,
    pendingReturn: true,
    returnSourceRecordId: record.id,
    createdByUserId: userId || null
  };
}

function recordSignatureRequestStatus(record) {
  if (!record?.signatureRequest) return null;
  return requestStatus({ ...record.signatureRequest, records: [{}] });
}

export function expiredEpiSignatureRequestIdsForRecords(records) {
  return records
    .map(record => record.signatureRequest)
    .filter(requestItem => requestItem && requestStatus({ ...requestItem, records: [{}] }) === 'EXPIRED')
    .map(requestItem => requestItem.id);
}

export function activePendingEpiSignatureRequestIdsForRecords(records) {
  return records
    .map(record => record.signatureRequest)
    .filter(isActivePendingRequest)
    .map(request => request.id);
}

export function assertCanCreateEpiSignatureRequest(records, selectedCount) {
  if (records.length !== selectedCount) {
    const error = new Error('Selecione apenas EPIs ativos e sem assinatura.');
    error.status = 400;
    error.statusCode = 400;
    throw error;
  }

  const blocked = records.find(record => {
    const status = recordSignatureRequestStatus(record);
    return record.signatureRequest?.status === 'SIGNED'
      || (status && status !== 'EXPIRED' && !isActivePendingRequest(record.signatureRequest));
  });
  if (blocked) {
    const error = new Error('Já existe uma solicitação de assinatura ativa para um dos EPIs selecionados.');
    error.status = 409;
    error.statusCode = 409;
    throw error;
  }
}

export function assertCanUnarchiveEpiRecords(records, activeSuccessors = []) {
  const successorSourceIds = new Set(
    activeSuccessors
      .map(record => record.returnSourceRecordId)
      .filter(Boolean)
  );
  const blocked = records.find(record => successorSourceIds.has(record.id));
  if (!blocked) return;
  const error = new Error('EPI devolvido não pode ser restaurado enquanto a revisão de devolução assinada estiver ativa.');
  error.status = 409;
  error.statusCode = 409;
  throw error;
}

async function lockEpiRecord(tx, recordId) {
  await tx.$queryRaw`SELECT id FROM "EpiRecord" WHERE id = ${recordId} FOR UPDATE`;
}

async function confirmedEpiReturnQuantity(tx, recordId) {
  // Arquivar uma devolução assinada não desfaz a baixa de suas unidades.
  const records = await tx.epiRecord.findMany({
    where: {
      returnSourceRecordId: recordId,
      pendingReturn: false,
      OR: [{ signedAt: { not: null } }, { signatureImageDataUrl: { not: null } }]
    },
    select: { quantity: true }
  });
  return records.reduce((total, record) => total + record.quantity, 0);
}

async function assertNoEpiReturnHistory(tx, recordId) {
  const linked = await tx.epiRecord.findFirst({
    where: {
      returnSourceRecordId: recordId,
      OR: [
        { pendingReturn: true, archivedAt: null },
        { pendingReturn: false, signedAt: { not: null } },
        { pendingReturn: false, signatureImageDataUrl: { not: null } }
      ]
    },
    select: { id: true }
  });
  if (linked) throw epiReturnConflictError();
}

async function createReturnSignatureRequest(tx, { userId, collaboratorId }) {
  const token = createToken();
  const roleSnapshot = await loadEpiRoleSnapshot(tx, collaboratorId);
  const request = await tx.epiSignatureRequest.create({
    data: {
      collaboratorId,
      requestedByUserId: userId,
      tokenHash: tokenHash(token),
      expiresAt: signatureTokenExpiresAt(EPI_SIGNATURE_TOKEN_DAYS),
      ...roleSnapshot
    }
  });
  return { request, token };
}

async function createPendingReturnSignatureRequest(tx, { current, returnedAt, quantity, userId, collaboratorId }) {
  const { request, token } = await createReturnSignatureRequest(tx, { userId, collaboratorId });
  const record = await attachPendingReturn(tx, { current, returnedAt, quantity, userId, signatureRequestId: request.id });
  return publicSignatureResult(record, token);
}

// Vincula uma devolução a uma solicitação de assinatura, que pode reunir vários EPIs.
async function attachPendingReturn(tx, { current, returnedAt, quantity, userId, signatureRequestId, replacePending = false, evidence }) {
  if (current.archivedAt || current.devolutionDate || current.pendingReturn || current.returnSourceRecordId) {
    throw epiReturnConflictError();
  }
  assertNoActivePendingEpiSignatureRequest(current);
  assertEpiDateOrder(current.lendDate, returnedAt);
  const remainingQuantity = current.quantity - await confirmedEpiReturnQuantity(tx, current.id);
  const returnQuantity = quantity ?? remainingQuantity;
  if (returnQuantity <= 0 || returnQuantity > remainingQuantity) {
    throw new z.ZodError([{
      code: z.ZodIssueCode.custom,
      path: ['quantity'],
      message: `A quantidade deve ser maior que zero e não pode exceder o saldo disponível (${remainingQuantity}).`
    }]);
  }
  const pending = await tx.epiRecord.findFirst({
    where: {
      returnSourceRecordId: current.id,
      pendingReturn: true,
      archivedAt: null
    },
    include: { signatureRequest: true, catalogItem: true }
  });

  if (pending) {
    const status = recordSignatureRequestStatus(pending);
    const isReplacing = replacePending && isActivePendingRequest(pending.signatureRequest);
    if (status && status !== 'EXPIRED' && !isReplacing) {
      assertNoActivePendingEpiSignatureRequest(pending);
      const error = new Error('Já existe uma devolução pendente de assinatura para este EPI.');
      error.status = 409;
      error.statusCode = 409;
      throw error;
    }
    if (pending.signatureRequestId) {
      await tx.epiSignatureRequest.updateMany({
        where: { id: pending.signatureRequestId, status: 'PENDING' },
        data: { status: 'EXPIRED' }
      });
      if (isReplacing) await logEpiSignatureRequestEvent(tx, pending.signatureRequest, 'EXPIRED', evidence);
    }
    return tx.epiRecord.update({
      where: { id: pending.id },
      data: {
        devolutionDate: returnedAt,
        quantity: returnQuantity,
        signatureRequestId
      },
      include: { catalogItem: true, signatureRequest: true }
    });
  }

  try {
    return await tx.epiRecord.create({
      data: {
        ...signedEpiReturnRevisionData(current, returnedAt, userId, returnQuantity),
        signatureRequestId
      },
      include: { catalogItem: true, signatureRequest: true }
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw epiReturnConflictError();
    throw error;
  }
}

// Em lote, a mensagem precisa dizer qual EPI impediu a devolução.
function epiReturnItemError(error, record, index) {
  const label = record.size ? `${record.epiName} (tam. ${record.size})` : record.epiName;
  if (error instanceof z.ZodError) {
    return new z.ZodError(error.issues.map(issue => ({
      ...issue,
      path: issue.path[0] === 'quantity' ? ['items', index, 'quantity'] : issue.path,
      message: `${label}: ${issue.message}`
    })));
  }
  if (error?.statusCode === 409) error.message = `${label}: ${error.message}`;
  return error;
}

async function createEpiReturnRequest(tx, { collaboratorId, items, returnedAt, userId, replacePending, evidence }) {
  // Mesma ordem de bloqueio da confirmação, para não haver deadlock entre lotes.
  for (const id of items.map(item => item.recordId).sort()) await lockEpiRecord(tx, id);
  const found = await tx.epiRecord.findMany({
    where: { id: { in: items.map(item => item.recordId) }, collaboratorId },
    include: { signatureRequest: true, catalogItem: true }
  });
  if (found.length !== items.length) {
    const error = new Error('Um dos EPIs selecionados não foi encontrado na ficha do colaborador.');
    error.status = 404;
    error.statusCode = 404;
    throw error;
  }
  const byId = new Map(found.map(record => [record.id, record]));
  const { request, token } = await createReturnSignatureRequest(tx, { userId, collaboratorId });
  const records = [];
  for (const [index, item] of items.entries()) {
    const current = byId.get(item.recordId);
    try {
      records.push(await attachPendingReturn(tx, {
        current, returnedAt, quantity: item.quantity, userId, signatureRequestId: request.id, replacePending, evidence
      }));
    } catch (error) {
      throw epiReturnItemError(error, current, index);
    }
  }
  return { records, token, signUrl: publicSignUrl(token) };
}

async function ensureCatalogForRecord(data, tx = prisma) {
  const ca = data.ca || '';
  if (data.catalogItemId) {
    const item = await tx.epiCatalogItem.findFirst({ where: { id: data.catalogItemId, isActive: true } });
    if (!item) {
      const error = new Error('EPI do catálogo inválido ou inativo.');
      error.status = 400;
      error.statusCode = 400;
      throw error;
    }
    return item;
  }

  const newCatalogData = data.newCatalogItem
    ? parseEpiCatalogData({ name: data.epiName, ca, ...data.newCatalogItem })
    : null;
  const item = await tx.epiCatalogItem.upsert({
    where: { name_ca: { name: data.epiName, ca } },
    create: newCatalogData || { name: data.epiName, ca, isActive: true },
    update: { isActive: true }
  });
  if (newCatalogData && (item.hasSizes !== newCatalogData.hasSizes
    || item.sizes.length !== newCatalogData.sizes.length
    || !item.sizes.every(size => newCatalogData.sizes.includes(size)))) {
    const error = new Error('Já existe um EPI com este nome e CA e outra configuração de tamanhos. Selecione o EPI cadastrado ou ajuste-o no catálogo.');
    error.status = 409;
    error.statusCode = 409;
    throw error;
  }
  return item;
}

async function sendCollaboratorPdf(res, collaboratorId, options = {}) {
  const collaborator = await collaboratorForDocument(collaboratorId, options);
  const file = await saveEpiPdf(collaborator, {
    variantLabel: options.archived ? 'Arquivados' : ''
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', contentDisposition(file.fileName));
  res.setHeader('X-Content-SHA256', file.signedPdfHash);
  res.send(await fs.readFile(file.pdfPath));
}

export function publicPdfCacheKey(request) {
  const recordStamp = (request.records || [])
    .map(record => `${record.id}:${new Date(record.updatedAt || record.createdAt || 0).getTime()}`)
    .join('|');
  const collaboratorStamp = [
    request.collaborator?.id || request.collaboratorId || '',
    request.collaborator?.name || '',
    request.jobRoleIdSnapshot || '',
    roleNameForEpiRequest(request),
    request.roleSourceSnapshot || ''
  ].join(':');
  return `${request.id}:${new Date(request.updatedAt || request.createdAt || 0).getTime()}:${collaboratorStamp}:${recordStamp}`;
}

function signedPdfHash(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function signedPdfSnapshotCollaborator(request, { signerName, signatureImageDataUrl, signedAt, evidence, privacyNoticeVersion, validationCode }) {
  const signatureRequest = {
    ...request,
    id: request.id,
    status: 'SIGNED',
    signedAt,
    signatureImageDataUrl,
    signatureSignerName: signerName,
    signatureImageHash: epiSignatureImageHash(signatureImageDataUrl),
    ipAddress: evidence?.ipAddress || null,
    userAgent: evidence?.userAgent || null,
    privacyNoticeVersion,
    privacyNoticeAcceptedAt: privacyNoticeVersion ? signedAt : null,
    validationCode
  };
  return {
    ...request.collaborator,
    epiDocumentJobRoleIdSnapshot: request.jobRoleIdSnapshot || null,
    epiDocumentRoleSnapshot: request.roleNameSnapshot,
    epiDocumentRoleSourceSnapshot: request.roleSourceSnapshot,
    epiRecords: (request.records || []).map(record => ({
      ...record,
      signatureImageDataUrl: null,
      signedAt,
      signatureSignerName: signerName,
      signatureRequest
    }))
  };
}

export async function createSignedPublicPdfArtifact(request, signing, { savePdf = saveEpiPdf } = {}) {
  const validationCode = crypto.randomBytes(18).toString('base64url');
  const file = await savePdf(signedPdfSnapshotCollaborator(request, { ...signing, validationCode }), {
    variantLabel: 'Assinado',
    redactCollaboratorFields: true
  });
  const bytes = await fs.readFile(file.pdfPath);
  return {
    validationCode,
    sourceDocumentHash: file.sourceDocumentHash,
    signatureImageHash: epiSignatureImageHash(signing.signatureImageDataUrl),
    signedPdfPath: file.pdfPath,
    signedPdfHash: signedPdfHash(bytes),
    signedPdfFileName: file.fileName
  };
}

async function cachedPublicPdfFile(request) {
  const key = publicPdfCacheKey(request);
  const cached = publicPdfCache.get(key);
  if (cached) {
    try {
      await fs.access(cached.pdfPath);
      return cached;
    } catch {
      publicPdfCache.delete(key);
    }
  }

  const collaborator = await collaboratorForDocument(request.collaboratorId, {
    recordIds: request.records.map(record => record.id)
  });
  const file = await saveEpiPdf({
    ...collaborator,
    epiDocumentJobRoleIdSnapshot: request.jobRoleIdSnapshot || null,
    epiDocumentRoleSnapshot: request.roleNameSnapshot,
    epiDocumentRoleSourceSnapshot: request.roleSourceSnapshot
  }, {
    variantLabel: 'Solicitação de assinatura',
    redactCollaboratorFields: true
  });
  publicPdfCache.set(key, file);
  if (publicPdfCache.size > PUBLIC_PDF_CACHE_MAX) {
    const oldestKey = publicPdfCache.keys().next().value;
    if (oldestKey) publicPdfCache.delete(oldestKey);
  }
  return file;
}

export async function signedPublicPdfFileOrThrow(request) {
  const status = requestStatus(request);
  if (status !== 'SIGNED') return null;
  if (!request.signedPdfPath) {
    const error = new Error('PDF assinado indisponível.');
    error.status = 410;
    error.statusCode = 410;
    throw error;
  }
  const bytes = await fs.readFile(request.signedPdfPath);
  const hash = signedPdfHash(bytes);
  if (request.signedPdfHash && hash !== request.signedPdfHash) {
    const error = new Error('PDF assinado não corresponde mais ao hash registrado.');
    error.status = 409;
    error.statusCode = 409;
    throw error;
  }
  return {
    pdfPath: request.signedPdfPath,
    fileName: request.signedPdfFileName || path.basename(request.signedPdfPath),
    hash
  };
}

async function sendPublicRequestPdf(res, request) {
  const signedFile = await signedPublicPdfFileOrThrow(request);
  if (signedFile) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', contentDisposition(signedFile.fileName));
    res.setHeader('X-Content-SHA256', signedFile.hash);
    res.send(await fs.readFile(signedFile.pdfPath));
    return;
  }
  const file = await cachedPublicPdfFile(request);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', contentDisposition(file.fileName));
  res.send(await fs.readFile(file.pdfPath));
}

export async function publicEpiValidationPayload(validationCode, client = prisma) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(String(validationCode || ''))) return { status: 'INVALID' };
  const request = await client.epiSignatureRequest.findUnique({
    where: { validationCode },
    select: {
      status: true, validationCode: true, sourceDocumentHash: true,
      signedPdfHash: true, signatureImageHash: true, signedAt: true,
      signatureSignerName: true,
      collaborator: { select: { name: true } },
      records: {
        orderBy: [{ lendDate: 'asc' }, { createdAt: 'asc' }],
        select: { epiName: true, ca: true, size: true, quantity: true, lendDate: true, devolutionDate: true }
      }
    }
  });
  if (!request) return { status: 'INVALID' };
  if (request.status !== 'SIGNED' || !request.signedPdfHash || !request.signedAt || !request.records.length) {
    return { status: 'UNAVAILABLE' };
  }
  return {
    status: 'VALID',
    validationCode: request.validationCode,
    sourceDocumentHash: request.sourceDocumentHash,
    finalDocumentHash: request.signedPdfHash,
    signatureImageHash: request.signatureImageHash,
    completedAt: request.signedAt,
    epi: { collaboratorName: request.collaborator.name, records: request.records },
    signers: [{ name: request.signatureSignerName || 'Não registrado', status: 'SIGNED', signedAt: request.signedAt }]
  };
}

defineRoute(router, opsRoute('GET /validate-signature/:validationCode', { tag: 'epi', summary: 'EPI: Consultar validar assinatura (por id)', auth: 'publicToken', responses: { 200: jsonResponseSchema }, errors: [429] }), publicSignatureLimiter, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await publicEpiValidationPayload(req.params.validationCode));
}));

defineRoute(router, opsRoute('GET /public-sign/:token', { tag: 'epi', summary: 'EPI: Consultar assinatura pública (por id)', auth: 'publicToken', responses: { 200: jsonResponseSchema }, errors: [429] }), publicSignatureLimiter, asyncHandler(async (req, res) => {
  const evidence = signatureEvidenceFromRequest(req);
  let request = await findRequestByToken(req.params.token);
  let status = requestStatus(request);
  if (request && status === 'EXPIRED' && request.status === 'PENDING') {
    const expired = await prisma.$transaction(tx => expirePendingPublicEpiRequest(tx, request, evidence));
    if (expired) {
      status = 'EXPIRED';
    } else {
      request = await findRequestByToken(req.params.token);
      status = requestStatus(request);
    }
  } else if (request && status === 'ACTIVE') {
    await logEpiSignatureRequestEvent(prisma, request, 'VIEWED', evidence);
  }
  res.json(publicEpiSignaturePayload(request, status));
}));

defineRoute(router, opsRoute('GET /public-sign/:token/pdf', { tag: 'epi', summary: 'EPI: Gerar PDF assinatura pública', auth: 'publicToken', responses: { 200: FILE }, errors: [429] }), publicSignatureLimiter, asyncHandler(async (req, res) => {
  const evidence = signatureEvidenceFromRequest(req);
  const request = await publicPdfEpiRequestOrThrow(req.params.token);
  await logEpiSignatureRequestEvent(prisma, request, 'PDF_DOWNLOADED', evidence);
  return sendPublicRequestPdf(res, request);
}));

export async function confirmPublicEpiSignatureRequest({
  token,
  body,
  req = { headers: {} },
  client = prisma,
  pdfArtifactFactory = createSignedPublicPdfArtifact
}) {
  const evidence = signatureEvidenceFromRequest(req);
  const preflightRequest = await findRequestByToken(token, client);
  const preflightStatus = requestStatus(preflightRequest);
  if (!preflightRequest || preflightStatus === 'INVALID') {
    const error = new Error('Link de assinatura inválido.');
    error.status = 404;
    error.statusCode = 404;
    throw error;
  }
  if (preflightStatus === 'EXPIRED') {
    const error = new Error('Link de assinatura expirado.');
    error.status = 410;
    error.statusCode = 410;
    throw error;
  }
  if (preflightStatus === 'SIGNED') {
    return { signed: preflightRequest, evidence, alreadySigned: true };
  }

  const data = publicSignatureConfirmSchema.parse(body || {});
  const signatureImage = await decodableSignatureImageDataUrl(data.signatureImageDataUrl);
  if (!signatureImage) throw invalidSignatureImageError();
  const signedAt = new Date();
  const signedPdfArtifact = await pdfArtifactFactory(preflightRequest, {
    signerName: data.signerName,
    signatureImageDataUrl: data.signatureImageDataUrl,
    signedAt,
    evidence,
    privacyNoticeVersion: data.privacyNoticeVersion
  });

  const signed = await client.$transaction(async tx => {
    const request = await findRequestByToken(token, tx);
    const status = requestStatus(request);
    if (!request || status === 'INVALID') {
      const error = new Error('Link de assinatura inválido.');
      error.status = 404;
      error.statusCode = 404;
      throw error;
    }
    if (status === 'EXPIRED') {
      const error = new Error('Link de assinatura expirado.');
      error.status = 410;
      error.statusCode = 410;
      throw error;
    }
    if (status === 'SIGNED') {
      return request;
    }

    if (publicPdfCacheKey(request) !== publicPdfCacheKey(preflightRequest)) {
      const error = new Error('A solicitação foi alterada durante a geração do PDF. Abra o link novamente.');
      error.statusCode = 409;
      throw error;
    }

    const pendingReturnRecords = request.records.filter(record => record.pendingReturn && record.returnSourceRecordId);
    const sourceIds = Array.from(new Set(pendingReturnRecords.map(record => record.returnSourceRecordId))).sort();
    for (const id of sourceIds) await lockEpiRecord(tx, id);

    const result = await tx.epiRecord.updateMany({
      where: { signatureRequestId: request.id, signedAt: null, archivedAt: null },
      data: {
        signatureSignerName: data.signerName,
        signedAt
      }
    });
    if (result.count !== request.records.length) {
      const error = new Error('Solicitação de assinatura não corresponde mais aos EPIs selecionados.');
      error.status = 409;
      error.statusCode = 409;
      throw error;
    }
    if (pendingReturnRecords.length) {
      for (const id of sourceIds) {
        const source = await tx.epiRecord.findUnique({ where: { id } });
        const returnedQuantity = pendingReturnRecords.filter(record => record.returnSourceRecordId === id)
          .reduce((total, record) => total + record.quantity, 0);
        const confirmedQuantity = await confirmedEpiReturnQuantity(tx, id);
        if (!source || source.archivedAt || source.devolutionDate || source.returnSourceRecordId
          || returnedQuantity + confirmedQuantity > source.quantity) {
          const error = new Error('Solicitação de devolução não corresponde mais ao EPI assinado original ou ao saldo disponível.');
          error.status = 409;
          error.statusCode = 409;
          throw error;
        }
        // A entrega original permanece intacta e ativa enquanto houver saldo.
        if (returnedQuantity + confirmedQuantity === source.quantity) {
          await tx.epiRecord.updateMany({
            where: { id: { in: [id] }, archivedAt: null },
            data: { archivedAt: signedAt }
          });
        }
      }
      const promotedReturns = await tx.epiRecord.updateMany({
        where: {
          id: { in: pendingReturnRecords.map(record => record.id) },
          pendingReturn: true
        },
        data: { pendingReturn: false }
      });
      if (promotedReturns.count !== pendingReturnRecords.length) {
        const error = new Error('Solicitação de devolução não corresponde mais ao EPI pendente.');
        error.status = 409;
        error.statusCode = 409;
        throw error;
      }
    }
    const signedRequest = await tx.epiSignatureRequest.update({
      where: { id: request.id },
      data: {
        status: 'SIGNED',
        signedAt,
        expiresAt: signedPublicPdfExpiresAt(signedAt),
        signatureImageDataUrl: data.signatureImageDataUrl,
        signatureSignerName: data.signerName,
        signedPdfPath: signedPdfArtifact.signedPdfPath || null,
        signedPdfHash: signedPdfArtifact.signedPdfHash || null,
        signedPdfFileName: signedPdfArtifact.signedPdfFileName || null,
        validationCode: signedPdfArtifact.validationCode || null,
        sourceDocumentHash: signedPdfArtifact.sourceDocumentHash || null,
        signatureImageHash: signedPdfArtifact.signatureImageHash || null,
        ipAddress: evidence.ipAddress || null,
        userAgent: evidence.userAgent || null,
        privacyNoticeAcceptedAt: data.privacyNoticeAccepted === true && data.privacyNoticeVersion ? signedAt : null,
        privacyNoticeVersion: data.privacyNoticeVersion || null,
        requestedByUserId: request.requestedByUserId || null
      },
      include: { collaborator: true, records: true }
    });
    await createEpiSignatureRequestAuditLog(tx, request.id, 'SIGNED', evidence);
    return signedRequest;
  });

  return { signed, evidence };
}

defineRoute(router, opsRoute('POST /public-sign/:token/confirm', { tag: 'epi', summary: 'EPI: Confirmar assinatura pública', auth: 'publicToken', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 429] }), publicSignatureLimiter, asyncHandler(async (req, res) => {
  const { signed, evidence } = await confirmPublicEpiSignatureRequest({
    token: req.params.token,
    body: req.body || {},
    req,
    client: prisma
  });

  res.json({ success: true, evidence: { ipAddress: evidence.ipAddress }, request: publicEpiSignaturePayload(signed, 'SIGNED') });
}));

router.use(requireAuth, requireEpiAccess);

defineRoute(router, opsRoute('GET /job-roles', { tag: 'epi', summary: 'EPI: Listar job roles', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), requireEpiTechnician, asyncHandler(async (_req, res) => {
  const items = await prisma.jobRole.findMany({
    orderBy: { name: 'asc' }
  });
  res.json(sortJobRolesByName(items));
}));

defineRoute(router, opsRoute('GET /collaborators', { tag: 'epi', summary: 'EPI: Listar colaboradores', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), asyncHandler(async (_req, res) => {
  const items = await prisma.collaborator.findMany({
    // All sectors are enabled by default; the administrator controls visibility.
    where: { isActive: true, ...epiCollaboratorAccessWhere(_req.auth), ...collaboratorVisibilityWhere('EPI') },
    ...selectedCollaboratorFields(),
    orderBy: { name: 'asc' }
  });
  res.json(items.map(epiCollaboratorDto));
}));

defineRoute(router, opsRoute('PUT /collaborators/:id/profile', { tag: 'epi', summary: 'EPI: Atualizar colaboradores › perfil', body: profileSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = profileSchema.parse(req.body || {});
  const item = await prisma.$transaction(async tx => {
    if (data.roleOverrideJobRoleId) {
      const role = await tx.jobRole.findUnique({ where: { id: data.roleOverrideJobRoleId } });
      if (!role) {
        const error = new Error('Cargo histórico do EPI não encontrado.');
        error.status = 400;
        error.statusCode = 400;
        throw error;
      }
    }
    await tx.collaborator.update({
      where: { id: req.params.id },
      data: {
        cpf: data.cpf === undefined ? undefined : normalizeCpf(data.cpf),
        registrationNumber: data.registrationNumber === undefined ? undefined : normalizeNullableText(data.registrationNumber),
        admissionDate: data.admissionDate === undefined ? undefined : (data.admissionDate ? parseDateOnly(data.admissionDate, 'admissionDate') : null)
      }
    });
    if (data.roleOverrideJobRoleId !== undefined) {
      await tx.epiCollaboratorProfile.upsert({
        where: { collaboratorId: req.params.id },
        create: {
          collaboratorId: req.params.id,
          roleOverrideJobRoleId: data.roleOverrideJobRoleId,
          updatedByUserId: req.auth.user.id
        },
        update: {
          roleOverrideJobRoleId: data.roleOverrideJobRoleId,
          updatedByUserId: req.auth.user.id
        }
      });
    }
    return tx.collaborator.findUniqueOrThrow({ where: { id: req.params.id }, ...selectedCollaboratorFields() });
  });
  res.json(epiCollaboratorDto(item));
}));

defineRoute(router, opsRoute('GET /collaborators/:id/pdf', { tag: 'epi', summary: 'EPI: Gerar PDF colaboradores', responses: { 200: FILE }, errors: [401, 403, 429] }), ...expensiveRouteLimit('document'), asyncHandler(async (req, res) => {
  assertEpiCollaboratorAccess(req, req.params.id);
  const archived = String(req.query.archived || '').toLowerCase() === 'true';
  return sendCollaboratorPdf(res, req.params.id, { archived });
}));

defineRoute(router, opsRoute('POST /collaborators/:id/records', { tag: 'epi', summary: 'EPI: Criar colaboradores › registros', body: createRecordSchema, responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = createRecordSchema.parse(req.body || {});
  const item = await prisma.$transaction(async tx => {
    const collaborator = await tx.collaborator.findFirst({ where: { id: req.params.id, isActive: true }, include: { jobRole: true } });
    if (!collaborator) {
      const error = new Error('Colaborador inválido.');
      error.status = 400;
      error.statusCode = 400;
      throw error;
    }
    if (!isCollaboratorVisible(collaborator, 'EPI')) throw workforceVisibilityError([collaborator.id], 'EPI');
    const catalogItem = await ensureCatalogForRecord(data, tx);
    const lendDate = parseDateOnly(data.lendDate, 'lendDate');
    const devolutionDate = data.devolutionDate ? parseDateOnly(data.devolutionDate, 'devolutionDate') : null;
    assertEpiDateOrder(lendDate, devolutionDate);
    return tx.epiRecord.create({
      data: {
        collaboratorId: req.params.id,
        catalogItemId: catalogItem.id,
        epiName: catalogItem.name,
        ca: catalogItem.ca,
        size: resolveEpiRecordSize(catalogItem, data.size),
        quantity: data.quantity,
        lendDate,
        devolutionDate,
        createdByUserId: req.auth.user.id
      },
      include: { catalogItem: true, signatureRequest: true }
    });
  });
  res.status(201).json(item);
}));

defineRoute(router, opsRoute('PUT /records/:id', { tag: 'epi', summary: 'EPI: Atualizar registros (por id)', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = recordSchema.partial().parse(req.body || {});
  const item = await prisma.$transaction(async tx => {
    await lockEpiRecord(tx, req.params.id);
    const current = await tx.epiRecord.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { signatureRequest: true, catalogItem: true }
    });
    if (isSignedEpiReturnUpdate(current, data)) {
      assertNoActivePendingEpiSignatureRequest(current);
      const returnedAt = parseDateOnly(data.devolutionDate, 'devolutionDate');
      return createPendingReturnSignatureRequest(tx, {
        current,
        returnedAt,
        userId: req.auth.user.id,
        collaboratorId: current.collaboratorId
      });
    }
    assertCanUpdateEpiRecord(current);
    await assertNoEpiReturnHistory(tx, current.id);
    const shouldResolveCatalog = data.catalogItemId !== undefined || data.epiName !== undefined || data.ca !== undefined;
    const catalogItem = shouldResolveCatalog ? await ensureCatalogForRecord({
      catalogItemId: data.catalogItemId,
      epiName: data.epiName ?? current.epiName,
      ca: data.ca ?? current.ca
    }, tx) : null;
    let size;
    if (catalogItem || data.size !== undefined) {
      const sameItem = !catalogItem || catalogItem.id === current.catalogItemId;
      const existingSize = sameItem ? current.size : null;
      size = resolveEpiRecordSize(catalogItem || current.catalogItem, data.size === undefined ? existingSize : data.size);
    }
    const lendDate = data.lendDate ? parseDateOnly(data.lendDate, 'lendDate') : undefined;
    const devolutionDate = data.devolutionDate === undefined ? undefined : (data.devolutionDate ? parseDateOnly(data.devolutionDate, 'devolutionDate') : null);
    assertEpiDateOrder(lendDate ?? current.lendDate, devolutionDate === undefined ? current.devolutionDate : devolutionDate);
    return tx.epiRecord.update({
      where: { id: req.params.id },
      data: {
        catalogItemId: catalogItem?.id,
        epiName: catalogItem?.name ?? data.epiName,
        ca: catalogItem?.ca ?? data.ca,
        size,
        quantity: data.quantity,
        lendDate,
        devolutionDate
      },
      include: { catalogItem: true, signatureRequest: true }
    });
  });
  res.json(item);
}));

const pendingReturnResponseSchema = z.looseObject({
  id: z.string(),
  collaboratorId: z.string(),
  epiName: z.string(),
  ca: z.string(),
  size: z.string().nullable(),
  quantity: z.number().int().positive(),
  lendDate: z.string(),
  devolutionDate: z.string(),
  pendingReturn: z.literal(true),
  returnSourceRecordId: z.string()
});

defineRoute(router, {
  method: 'post',
  path: '/collaborators/:id/returns',
  summary: 'Solicitar uma única assinatura para a devolução de um ou mais EPIs (técnico)',
  tags: ['epi'],
  auth: 'session',
  params: z.object({ id: z.string().trim().min(1) }),
  body: returnRecordsSchema,
  responses: {
    201: z.object({
      records: z.array(pendingReturnResponseSchema),
      token: z.string(),
      signUrl: z.string()
    })
  },
  errors: [400, 401, 403, 404, 409]
}, requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = returnRecordsSchema.parse(req.body || {});
  const returnedAt = parseDateOnly(data.devolutionDate, 'devolutionDate');
  const result = await prisma.$transaction(tx => createEpiReturnRequest(tx, {
    collaboratorId: req.params.id,
    items: data.items,
    returnedAt,
    userId: req.auth.user.id,
    replacePending: data.replacePending,
    evidence: signatureEvidenceFromRequest(req)
  }));
  res.status(201).json(result);
}));

defineRoute(router, {
  method: 'post',
  path: '/records/:id/returns',
  summary: 'Solicitar assinatura de devolução total ou parcial de EPI (técnico)',
  tags: ['epi'],
  auth: 'session',
  params: z.object({ id: z.string().trim().min(1) }),
  body: returnRecordSchema,
  responses: {
    201: z.object({
      record: pendingReturnResponseSchema,
      token: z.string(),
      signUrl: z.string()
    })
  },
  errors: [400, 401, 403, 404, 409]
}, requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = returnRecordSchema.parse(req.body || {});
  const item = await prisma.$transaction(async tx => {
    await lockEpiRecord(tx, req.params.id);
    const current = await tx.epiRecord.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { signatureRequest: true, catalogItem: true }
    });
    return createPendingReturnSignatureRequest(tx, {
      current,
      quantity: data.quantity,
      returnedAt: parseDateOnly(data.devolutionDate, 'devolutionDate'),
      userId: req.auth.user.id,
      collaboratorId: current.collaboratorId
    });
  });
  res.status(201).json(item);
}));

defineRoute(router, opsRoute('POST /collaborators/:id/records/archive', { tag: 'epi', summary: 'EPI: Arquivar colaboradores › registros', body: archiveRecordsSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = archiveRecordsSchema.parse(req.body || {});
  const uniqueIds = Array.from(new Set(data.recordIds));
  await prisma.$transaction(async tx => {
    const records = await tx.epiRecord.findMany({
      where: { id: { in: uniqueIds }, collaboratorId: req.params.id },
      include: { signatureRequest: true }
    });
    if (!data.archived) {
      const successors = await tx.epiRecord.findMany({
        where: {
          returnSourceRecordId: { in: records.map(record => record.id) },
          archivedAt: null
        },
        select: { id: true, returnSourceRecordId: true }
      });
      assertCanUnarchiveEpiRecords(records, successors);
    }
    const activeRequestIds = activePendingEpiSignatureRequestIdsForRecords(records);

    if (data.archived && activeRequestIds.length) {
      await tx.epiSignatureRequest.updateMany({
        where: { id: { in: Array.from(new Set(activeRequestIds)) }, status: 'PENDING' },
        data: { status: 'EXPIRED' }
      });
    }

    await tx.epiRecord.updateMany({
      where: { id: { in: uniqueIds }, collaboratorId: req.params.id },
      data: { archivedAt: data.archived ? new Date() : null }
    });
  });
  const collaborator = await prisma.collaborator.findUniqueOrThrow({
    where: { id: req.params.id },
    ...selectedCollaboratorFields()
  });
  res.json(epiCollaboratorDto(collaborator));
}));

export async function removeUnsignedEpiRecord({ recordId, evidence = {}, client = prisma }) {
  await client.$transaction(async tx => {
    await lockEpiRecord(tx, recordId);
    const record = await tx.epiRecord.findUniqueOrThrow({
      where: { id: recordId },
      include: { signatureRequest: true }
    });
    assertCanDeleteEpiRecord(record);
    await assertNoEpiReturnHistory(tx, recordId);
    // Match the unsigned state again so a concurrent signature or new request wins safely.
    const removed = await tx.epiRecord.deleteMany({
      where: {
        id: recordId,
        signedAt: null,
        signatureImageDataUrl: record.signatureImageDataUrl,
        signatureRequestId: record.signatureRequestId,
        pendingReturn: false
      }
    });
    if (removed.count !== 1) {
      const error = new Error('O EPI foi alterado. Atualize a ficha e tente novamente.');
      error.statusCode = 409;
      throw error;
    }
    if (record.signatureRequest?.status === 'PENDING') {
      const revoked = await tx.epiSignatureRequest.updateMany({
        where: { id: record.signatureRequestId, status: 'PENDING', signedAt: null, signatureImageDataUrl: null },
        data: { status: 'EXPIRED' }
      });
      if (revoked.count !== 1) {
        const error = new Error('A solicitação de assinatura foi alterada. Atualize a ficha e tente novamente.');
        error.statusCode = 409;
        throw error;
      }
      await logEpiSignatureRequestEvent(tx, record.signatureRequest, 'EXPIRED', evidence);
    }
  });
}

defineRoute(router, opsRoute('DELETE /records/:id', { tag: 'epi', summary: 'EPI: Excluir registros (por id)', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 204: EMPTY }, errors: [401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  await removeUnsignedEpiRecord({ recordId: req.params.id, evidence: signatureEvidenceFromRequest(req) });
  res.status(204).send();
}));

export async function createEpiSignatureRequestForRecords({ collaboratorId, requestedByUserId, recordIds, client = prisma }) {
  const uniqueIds = Array.from(new Set(recordIds));
  const token = createToken();
  const request = await client.$transaction(async tx => {
    const records = await tx.epiRecord.findMany({
      where: { id: { in: uniqueIds }, collaboratorId, signedAt: null, archivedAt: null },
      include: { signatureRequest: true }
    });
    assertCanCreateEpiSignatureRequest(records, uniqueIds.length);
    const activeRequestIds = Array.from(new Set(activePendingEpiSignatureRequestIdsForRecords(records)));
    const expiredRequestIds = Array.from(new Set(expiredEpiSignatureRequestIdsForRecords(records)));

    const created = await tx.epiSignatureRequest.create({
      data: {
        collaboratorId,
        requestedByUserId,
        tokenHash: tokenHash(token),
        expiresAt: signatureTokenExpiresAt(EPI_SIGNATURE_TOKEN_DAYS),
        ...(await loadEpiRoleSnapshot(tx, collaboratorId))
      }
    });
    const result = await tx.epiRecord.updateMany({
      where: {
        id: { in: records.map(record => record.id) },
        collaboratorId,
        signedAt: null,
        archivedAt: null,
        OR: [
          { signatureRequestId: null },
          { signatureRequestId: { in: [...activeRequestIds, ...expiredRequestIds] } }
        ]
      },
      data: { signatureRequestId: created.id }
    });
    if (result.count !== records.length) {
      const error = new Error('Não foi possível vincular todos os EPIs à solicitação de assinatura.');
      error.status = 409;
      error.statusCode = 409;
      throw error;
    }
    if (activeRequestIds.length) {
      const revoked = await tx.epiSignatureRequest.updateMany({
        where: { id: { in: activeRequestIds }, status: 'PENDING' },
        data: { status: 'EXPIRED' }
      });
      if (revoked.count !== activeRequestIds.length) {
        const error = new Error('A solicitação de assinatura foi alterada. Tente novamente.');
        error.status = 409;
        error.statusCode = 409;
        throw error;
      }
    }
    if (expiredRequestIds.length) {
      await tx.epiSignatureRequest.updateMany({
        where: { id: { in: expiredRequestIds }, status: 'PENDING' },
        data: { status: 'EXPIRED' }
      });
    }
    return tx.epiSignatureRequest.findUniqueOrThrow({
      where: { id: created.id },
      include: { records: true, collaborator: { include: { jobRole: true, epiProfile: { include: { roleOverrideJobRole: true } } } } }
    });
  });

  return { request, token, signUrl: publicSignUrl(token) };
}

defineRoute(router, opsRoute('POST /collaborators/:id/signature-requests', { tag: 'epi', summary: 'EPI: Criar colaboradores › solicitações de assinatura', body: signatureRequestSchema, responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = signatureRequestSchema.parse(req.body || {});
  const result = await createEpiSignatureRequestForRecords({
    collaboratorId: req.params.id,
    requestedByUserId: req.auth.user.id,
    recordIds: data.recordIds
  });
  res.status(201).json(result);
}));

defineRoute(router, opsRoute('GET /catalog', { tag: 'epi', summary: 'EPI: Listar catálogo', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), asyncHandler(async (_req, res) => {
  const items = await prisma.epiCatalogItem.findMany({
    where: { isActive: true },
    orderBy: [{ name: 'asc' }, { ca: 'asc' }]
  });
  res.json(items);
}));

defineRoute(router, opsRoute('POST /catalog', { tag: 'epi', summary: 'EPI: Criar catálogo', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  const data = parseEpiCatalogData(req.body || {});
  const item = await prisma.epiCatalogItem.upsert({
    where: { name_ca: { name: data.name, ca: data.ca } },
    create: data,
    update: data
  });
  res.status(201).json(item);
}));

defineRoute(router, opsRoute('PUT /catalog/:id', { tag: 'epi', summary: 'EPI: Atualizar catálogo (por id)', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  const item = await prisma.$transaction(async tx => {
    const current = await tx.epiCatalogItem.findUniqueOrThrow({ where: { id: req.params.id } });
    const data = parseEpiCatalogData(req.body || {}, current);
    return tx.epiCatalogItem.update({ where: { id: req.params.id }, data });
  });
  res.json(item);
}));

defineRoute(router, opsRoute('DELETE /catalog/:id', { tag: 'epi', summary: 'EPI: Excluir catálogo (por id)', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 204: EMPTY }, errors: [401, 403] }), requireEpiTechnician, asyncHandler(async (req, res) => {
  await prisma.epiCatalogItem.update({ where: { id: req.params.id }, data: { isActive: false } });
  res.status(204).send();
}));

export default router;
