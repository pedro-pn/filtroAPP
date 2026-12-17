import { Router } from 'express';
import { AccountType, ReportType, UserRole } from '@prisma/client';
import { z } from 'zod';

import asyncHandler from '../../lib/async-handler.js';
import { ensureClientAccountForProject, ensureClientCcAccounts } from '../../lib/client-account.js';
import { projectListWhereForAuth } from '../../lib/projects/access.js';
import { normalizeCnpj } from '../../lib/cnpj.js';
import { clientSignersForReport, invalidateUnsignedInternalSignatureRound, signatureEvidenceFromRequest } from '../../lib/internal-report-signatures.js';
import { ModuleRoleCodes } from '../../lib/module-roles.js';
import prisma from '../../lib/prisma.js';
import { collaboratorIdentitySelect } from '../../lib/collaborators/identity-select.js';
import { requireVisibleCollaborators } from '../../lib/collaborators/workforce-policy.js';
import { clientProjectView } from '../../lib/reports/client-view.js';
import { clearPendingProjectLegacyExternalSignatureState, shouldProvisionProjectClientAccounts } from '../../lib/project-visibility.js';
import { clearProjectDerivedCaches } from '../../lib/resource-list-cache.js';
import { commercialProposalReference, commercialProposalSyncData } from '../../lib/projects/commercial-proposal-sync-state.js';
import { manualIntegrationDefaults, projectIntegrationSelect } from '../../lib/projects/integration-defaults.js';
import { projectDistributionDefaults } from '../../lib/projects/distribution.js';
import { PROJECT_DISTRIBUTION_CHANNELS } from '../../../../shared/modules/project-distribution.js';
import { RDO_ACCESS_ROLES, requireAuth, requireManager, requireModuleRole } from '../../middleware/auth.js';
import { ensureProjectReleasedServiceReportSignatureRounds, reconcileProjectClientSignatureRequirements } from './reports.js';

import { defineRoute } from '../../lib/api-contract/registry.js';
import { opsRoute, EMPTY, jsonResponseSchema, libValidatedBodySchema } from '../../lib/api-contract/domains/operacoes.js';
export { projectListWhereForAuth } from '../../lib/projects/access.js';

const router = Router();
const requireRdoAccess = requireModuleRole(...RDO_ACCESS_ROLES);
const emailSchema = z.string().trim().email();

const schema = z.object({
  serviceCategory: z.enum(['SERVICE', 'RENTAL']).default('SERVICE'),
  startDate: z.iso.date().nullable().optional().transform(value => value ? new Date(value) : value),
  endDate: z.iso.date().nullable().optional().transform(value => value ? new Date(value) : value),
  code: z.string().min(1),
  name: z.string().min(1),
  isActive: z.boolean().default(true),
  visibleToCollaborators: z.boolean().default(true),
  managerOnly: z.boolean().default(false),
  distributionSettings: z.object(Object.fromEntries(PROJECT_DISTRIBUTION_CHANNELS.map(({ key }) => [key, z.boolean()]))).strict().optional(),
  inhibitionServiceEnabled: z.boolean().default(false),
  requireServiceReportSignatures: z.boolean().default(false),
  clientName: z.string().min(1),
  clientCnpj: z.string().min(1),
  clientEmailPrimary: z.union([emailSchema, z.literal('')]).default(''),
  clientSignerFirstName: z.string().optional().default(''),
  clientSignerLastName: z.string().optional().default(''),
  clientSignerSignsServiceReports: z.boolean().default(true),
  clientEmailCc: z.array(emailSchema).default([]),
  clientSigners: z.array(z.object({
    name: z.string().optional().default(''),
    firstName: z.string().optional().default(''),
    lastName: z.string().optional().default(''),
    email: emailSchema,
    signsServiceReports: z.boolean().default(true)
  })).default([]),
  contractCode: z.string().min(1),
  location: z.string().trim().min(1),
  additionalWorkLocations: z.array(z.string().trim().min(1)).transform(values => [...new Set(values)]).default([]),
  workdayHours: z.string().min(1).default('09:00'),
  weekendWorkdayHours: z.string().min(1).default('08:00'),
  includesSaturday: z.boolean().default(false),
  includesSunday: z.boolean().default(false),
  operatorId: z.string().nullable().optional(),
  clientSegment: z.string().nullable().optional(),
  authorizedUserIds: z.array(z.string()).default([]),
  reportSequences: z.array(z.object({
    reportType: z.nativeEnum(ReportType),
    nextNumber: z.number().int().nonnegative()
  })).default([])
});

function rdoClientSignerEmails(project) {
  return new Set(clientSignersForReport({ reportType: ReportType.RDO, project }).map(signer => signer.email));
}

function parseProjectUpdateInput(input) {
  const parsed = schema.partial().parse(input);
  const presentKeys = new Set(Object.keys(input && typeof input === 'object' ? input : {}));
  return Object.fromEntries(
    Object.entries(parsed).filter(([key]) => presentKeys.has(key))
  );
}

function splitPersonName(name = '') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' ')
  };
}

function normalizeClientSigner(rawSigner) {
  const fromName = splitPersonName(rawSigner?.name);
  const firstName = String(rawSigner?.firstName || fromName.firstName || '').trim();
  const lastName = String(rawSigner?.lastName || fromName.lastName || '').trim();
  const name = [firstName, lastName].filter(Boolean).join(' ') || String(rawSigner?.name || '').trim();
  return {
    name,
    firstName,
    lastName,
    email: String(rawSigner?.email || '').trim().toLowerCase(),
    signsServiceReports: rawSigner?.signsServiceReports !== false
  };
}

function normalizeProjectInput(data) {
  if (data.serviceCategory === 'RENTAL') {
    if (data.startDate && data.endDate && data.endDate < data.startDate) throw Object.assign(new Error('O fim da locação não pode ser anterior ao início.'), { status: 400 });
    data = { ...data, operatorId: null, defaultReportResponsibleUserId: null, visibleToCollaborators: false, requireServiceReportSignatures: false };
  }
  const normalizedCnpj = normalizeCnpj(data.clientCnpj);
  if (!normalizedCnpj || normalizedCnpj.length !== 14) {
    throw new z.ZodError([{
      code: z.ZodIssueCode.custom,
      path: ['clientCnpj'],
      message: 'CNPJ inválido. Informe 14 dígitos.'
    }]);
  }

  const primary = String(data.clientEmailPrimary || '').trim().toLowerCase();
  const clientEmailCc = Array.from(new Set((data.clientEmailCc || [])
    .map(email => String(email || '').trim().toLowerCase())
    .filter(Boolean)
    .filter(email => email !== primary)));

  const seenSignerEmails = new Set();
  const clientSigners = (data.clientSigners || [])
    .map(normalizeClientSigner)
    .filter(s => s.name && s.email && s.email !== primary)
    .filter(s => { if (seenSignerEmails.has(s.email)) return false; seenSignerEmails.add(s.email); return true; });
  const signerEmails = clientSigners.map(s => s.email);
  const allClientEmailCc = Array.from(new Set([...clientEmailCc, ...signerEmails]))
    .filter(email => email !== primary);

  return {
    ...data,
    visibleToCollaborators: data.managerOnly ? false : data.visibleToCollaborators,
    clientCnpj: normalizedCnpj,
    clientEmailPrimary: primary,
    clientSignerFirstName: String(data.clientSignerFirstName || '').trim(),
    clientSignerLastName: String(data.clientSignerLastName || '').trim(),
    clientEmailCc: allClientEmailCc,
    clientSigners
  };
}

function projectRegistrationComplete(project = {}) {
  return Boolean(
    String(project.name || '').trim() &&
    String(project.clientName || '').trim() &&
    normalizeCnpj(project.clientCnpj).length === 14 &&
    String(project.contractCode || '').trim() &&
    String(project.location || '').trim()
  );
}

function uniqueIds(values = []) {
  return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))];
}

async function assertAuthorizedProjectUsers(userIds, prismaClient = prisma) {
  const ids = uniqueIds(userIds);
  if (!ids.length) return ids;
  const users = await prismaClient.user.findMany({
    where: {
      id: { in: ids },
      isActive: true,
      role: UserRole.COLLABORATOR,
      accountType: { in: [AccountType.INTERNAL, AccountType.ADMIN] },
      moduleRoles: { some: { role: ModuleRoleCodes.RDO_COLLABORATOR } }
    },
    select: { id: true }
  });
  if (users.length === ids.length) return ids;
  throw new z.ZodError([{
    code: z.ZodIssueCode.custom,
    path: ['authorizedUserIds'],
    message: 'Selecione apenas usuários internos ativos com perfil de colaborador RDO.'
  }]);
}

export async function assertActiveClientSegment(slug, prismaClient = prisma) {
  if (!slug) return;
  const segment = await prismaClient.clientSegment.findFirst({
    where: { slug, isActive: true },
    select: { id: true }
  });
  if (segment) return;
  throw new z.ZodError([{
    code: z.ZodIssueCode.custom,
    path: ['clientSegment'],
    message: 'Segmento inválido ou inativo.'
  }]);
}

export async function removeProjectById(projectId, prismaClient = prisma, options = {}) {
  await prismaClient.$transaction(async tx => {
    const reports = await tx.report.findMany({
      where: { projectId },
      select: { id: true }
    });
    const reportIds = reports.map(report => report.id);

    if (options.userId) {
      for (const reportId of reportIds) {
        await invalidateUnsignedInternalSignatureRound(tx, {
          reportId,
          userId: options.userId,
          evidence: options.evidence || null,
          description: 'Rodada de assinatura invalidada por exclusao do projeto.',
          invalidateSignedRound: true
        });
      }
    }

    // Outros módulos mantêm vínculos históricos, inclusive missões já removidas.
    // Preservar o cadastro evita violações de FK e a recriação por integrações.
    await tx.project.update({
      where: { id: projectId },
      data: {
        isActive: false,
        deletedAt: new Date()
      }
    });
    await clearPendingProjectLegacyExternalSignatureState(tx, projectId);
  });
}

async function invalidateProjectInternalSignatureRounds(tx, projectId, {
  userId = null,
  evidence = {},
  description = 'Rodada de assinatura invalidada por alteracao de visibilidade do projeto.'
} = {}) {
  const reports = await tx.report.findMany({
    where: {
      projectId,
      reportType: ReportType.RDO,
      status: { in: ['APPROVED', 'SIGNED'] },
      versions: { some: { status: 'ACTIVE', finalDocumentHash: null } }
    },
    select: { id: true }
  });

  for (const report of reports) {
    await invalidateUnsignedInternalSignatureRound(tx, {
      reportId: report.id,
      userId,
      evidence,
      description,
      invalidateSignedRound: true
    });
  }
}

export const projectListInclude = {
  plannedServices: { select: { id: true, scopeName: true, contributionKey: true }, orderBy: [{ order: 'asc' }, { createdAt: 'asc' }] },
  operator: { select: collaboratorIdentitySelect },
  defaultReportResponsibleUser: { select: { id: true, name: true } },
  authorizedUsers: {
    include: {
      user: {
        select: {
          id: true,
          username: true,
          name: true,
          email: true,
          role: true,
          accountType: true,
          isActive: true,
          collaboratorId: true,
          collaborator: { select: collaboratorIdentitySelect },
          moduleRoles: true
        }
      }
    }
  },
  reportSequences: true,
  surveys: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      projectId: true,
      emailTo: true,
      expiresAt: true,
      respondedAt: true,
      sentAt: true,
      lastReminderAt: true,
      reminderCount: true,
      reminderOptOutAt: true,
      expirationNotifiedAt: true,
      createdAt: true
    }
  }
};

function collaboratorWithCurrentRole(collaborator) {
  return collaborator ? { ...collaborator, role: collaborator.jobRole?.name || '' } : collaborator;
}

function projectWithCurrentRoles(project) {
  return {
    ...project,
    operator: collaboratorWithCurrentRole(project.operator),
    authorizedUsers: (project.authorizedUsers || []).map(link => ({
      ...link,
      user: link.user ? { ...link.user, collaborator: collaboratorWithCurrentRole(link.user.collaborator) } : link.user
    }))
  };
}

defineRoute(router, opsRoute('GET /', { tag: 'cadastros-rdo', summary: 'Projetos: Listar projetos', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), requireAuth, requireRdoAccess, asyncHandler(async (req, res) => {
  const where = await projectListWhereForAuth(req.auth, req.query.active);

  const items = await prisma.project.findMany({
    where,
    include: projectListInclude,
    orderBy: { name: 'asc' }
  });
  res.json(items.map(req.auth.user.role === 'CLIENT' ? clientProjectView : projectWithCurrentRoles));
}));

defineRoute(router, opsRoute('POST /', { tag: 'cadastros-rdo', summary: 'Projetos: Criar projeto', body: schema, responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireRdoAccess, requireManager, asyncHandler(async (req, res) => {
  const data = normalizeProjectInput(schema.parse(req.body));
  await assertActiveClientSegment(data.clientSegment);
  const authorizedUserIds = await assertAuthorizedProjectUsers(data.authorizedUserIds);
  const { reportSequences, authorizedUserIds: _authorizedUserIds, ...projectData } = data;
  const item = await prisma.$transaction(async tx => {
    await requireVisibleCollaborators(tx, [projectData.operatorId], { target: 'RDO' });
    const created = await tx.project.create({
      data: {
        ...projectData,
        distributionSettings: projectData.distributionSettings ?? projectDistributionDefaults(projectData),
        ...manualIntegrationDefaults({}, projectData),
        ...commercialProposalSyncData(commercialProposalReference(projectData.contractCode)),
        authorizedUsers: {
          create: authorizedUserIds.map(userId => ({ userId }))
        },
        reportSequences: {
          create: reportSequences
        }
      },
      include: {
        operator: { select: collaboratorIdentitySelect },
        defaultReportResponsibleUser: { select: { id: true, name: true } },
        authorizedUsers: {
          include: {
            user: {
              select: {
                id: true,
                username: true,
                name: true,
                email: true,
                role: true,
                accountType: true,
                isActive: true,
                collaboratorId: true,
                collaborator: { select: collaboratorIdentitySelect },
                moduleRoles: true
              }
            }
          }
        },
        reportSequences: true
      }
    });
    if (shouldProvisionProjectClientAccounts(created)) {
      await ensureClientAccountForProject(tx, created);
      await ensureClientCcAccounts(tx, created);
    }
    return created;
  });
  clearProjectDerivedCaches();
  res.status(201).json(projectWithCurrentRoles(item));
}));

defineRoute(router, opsRoute('PUT /:id', { tag: 'cadastros-rdo', summary: 'Projetos: Atualizar projeto', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireRdoAccess, requireManager, asyncHandler(async (req, res) => {
  const parsed = parseProjectUpdateInput(req.body);
  const shouldReconcileClientSigners = parsed.clientEmailPrimary !== undefined
    || parsed.clientSignerSignsServiceReports !== undefined
    || parsed.clientSignerFirstName !== undefined
    || parsed.clientSignerLastName !== undefined
    || parsed.clientSigners !== undefined;
  const shouldUpdateProjectVisibility = parsed.managerOnly !== undefined || parsed.isActive !== undefined;
  const evidence = shouldReconcileClientSigners || shouldUpdateProjectVisibility ? signatureEvidenceFromRequest(req) : null;
  let data = parsed;
  if (parsed.clientCnpj !== undefined
    || parsed.clientEmailPrimary !== undefined
    || parsed.clientSignerFirstName !== undefined
    || parsed.clientSignerLastName !== undefined
    || parsed.clientEmailCc !== undefined
    || parsed.clientSigners !== undefined) {
    const existingProject = await prisma.project.findUniqueOrThrow({
      where: { id: req.params.id },
      select: {
        clientCnpj: true,
        clientEmailPrimary: true,
        clientSignerFirstName: true,
        clientSignerLastName: true,
        clientEmailCc: true,
        clientSigners: true
      }
    });
    data = normalizeProjectInput({
      ...parsed,
      clientCnpj: parsed.clientCnpj ?? existingProject.clientCnpj,
      clientEmailPrimary: parsed.clientEmailPrimary ?? existingProject.clientEmailPrimary,
      clientSignerFirstName: parsed.clientSignerFirstName ?? existingProject.clientSignerFirstName,
      clientSignerLastName: parsed.clientSignerLastName ?? existingProject.clientSignerLastName,
      clientEmailCc: parsed.clientEmailCc ?? existingProject.clientEmailCc,
      clientSigners: parsed.clientSigners ?? existingProject.clientSigners
    });
  }
  if (data.managerOnly === true) {
    data = { ...data, visibleToCollaborators: false };
  }
  if (data.clientSegment !== undefined) {
    await assertActiveClientSegment(data.clientSegment);
  }
  const authorizedUserIds = data.authorizedUserIds !== undefined
    ? await assertAuthorizedProjectUsers(data.authorizedUserIds)
    : null;
  const { reportSequences, authorizedUserIds: _authorizedUserIds, ...projectData } = data;

  let previousRdoSignerEmails = new Set();
  const item = await prisma.$transaction(async tx => {
    const previousProject = await tx.project.findUniqueOrThrow({
      where: { id: req.params.id },
      select: {
        ...projectIntegrationSelect,
        serviceCategory: true, startDate: true, endDate: true,
        operatorId: true,
        name: true,
        clientCnpj: true,
        clientName: true,
        clientEmailPrimary: true,
        clientSignerFirstName: true,
        clientSignerLastName: true,
        clientEmailCc: true,
        clientSigners: true,
        contractCode: true,
        commercialProposalSync: true,
        location: true,
        managerOnly: true,
        visibleToCollaborators: true,
        distributionSettings: true,
        registrationPending: true,
        isActive: true
      }
    });
    previousRdoSignerEmails = rdoClientSignerEmails(previousProject);
    if (reportSequences) {
      await tx.projectReportSeq.deleteMany({ where: { projectId: req.params.id } });
    }
    if (authorizedUserIds) {
      await tx.projectAuthorizedUser.deleteMany({ where: { projectId: req.params.id } });
    }

    const contractChanged = projectData.contractCode !== undefined && projectData.contractCode !== previousProject.contractCode;
    const cnpjChanged = projectData.clientCnpj !== undefined && projectData.clientCnpj !== previousProject.clientCnpj;
    const syncReference = !contractChanged && previousProject.commercialProposalSync
      ? { proposalCode: previousProject.commercialProposalSync.proposalCode, revisionNumber: previousProject.commercialProposalSync.revisionNumber }
      : commercialProposalReference(projectData.contractCode ?? previousProject.contractCode);
    if ((projectData.serviceCategory ?? previousProject.serviceCategory) === 'RENTAL'
      && (projectData.endDate !== undefined ? projectData.endDate : previousProject.endDate) && (projectData.startDate !== undefined ? projectData.startDate : previousProject.startDate)
      && (projectData.endDate !== undefined ? projectData.endDate : previousProject.endDate) < (projectData.startDate !== undefined ? projectData.startDate : previousProject.startDate)) {
      throw Object.assign(new Error('O fim da locação não pode ser anterior ao início.'), { status: 400 });
    }
    const projectUpdateData = {
      ...projectData,
      ...((projectData.managerOnly !== undefined && projectData.managerOnly !== previousProject.managerOnly
        || projectData.visibleToCollaborators !== undefined && projectData.visibleToCollaborators !== previousProject.visibleToCollaborators)
        && projectData.distributionSettings === undefined
        ? { distributionSettings: projectDistributionDefaults({ ...previousProject, ...projectData }) } : {}),
      ...manualIntegrationDefaults(previousProject, projectData),
      ...((projectData.serviceCategory ?? previousProject.serviceCategory) === 'RENTAL'
        ? { operatorId: null, defaultReportResponsibleUserId: null, visibleToCollaborators: false, requireServiceReportSignatures: false } : {}),
      ...(contractChanged || cnpjChanged || projectData.contractCode !== undefined && !previousProject.commercialProposalSync
        ? commercialProposalSyncData(syncReference, previousProject.commercialProposalSync, { force: cnpjChanged })
        : {}),
      ...(previousProject.isActive && projectData.isActive === false
        ? { acompanhamentoReviewedAt: null, acompanhamentoReportArchivedAt: new Date() }
        : !previousProject.isActive && projectData.isActive === true
          ? { acompanhamentoReportArchivedAt: null }
          : {}),
      ...(projectRegistrationComplete({ ...previousProject, ...projectData })
        ? { registrationPending: false }
        : {}),
      ...(authorizedUserIds
        ? {
            authorizedUsers: {
              create: authorizedUserIds.map(userId => ({ userId }))
            }
          }
        : {}),
      ...(reportSequences
        ? {
            reportSequences: {
              create: reportSequences
            }
          }
        : {})
    };
    await requireVisibleCollaborators(tx, [projectUpdateData.operatorId], { target: 'RDO', preservedIds: [previousProject.operatorId] });
    const updated = await tx.project.update({
      where: { id: req.params.id },
      data: projectUpdateData,
      include: {
        operator: { select: collaboratorIdentitySelect },
        defaultReportResponsibleUser: { select: { id: true, name: true } },
        authorizedUsers: {
          include: {
            user: {
              select: {
                id: true,
                username: true,
                name: true,
                email: true,
                role: true,
                accountType: true,
                isActive: true,
                collaboratorId: true,
                collaborator: { select: collaboratorIdentitySelect },
                moduleRoles: true
              }
            }
          }
        },
        reportSequences: true
      }
    });
    if (!shouldProvisionProjectClientAccounts(updated)) {
      await invalidateProjectInternalSignatureRounds(tx, updated.id, {
        userId: req.auth.user.id,
        evidence,
        description: 'Rodada de assinatura invalidada por projeto oculto ou inativo.'
      });
      await clearPendingProjectLegacyExternalSignatureState(tx, updated.id);
    } else {
      await ensureClientAccountForProject(tx, updated, { previousProject });
      await ensureClientCcAccounts(tx, { ...updated, id: req.params.id }, { previousProject });
    }
    return updated;
  });

  if (shouldReconcileClientSigners) {
    // Só cria rodadas para RDOs aprovados sem rodada quando entra um signatário novo; salvar o
    // projeto sem mexer nos signatários não dispara pedidos de assinatura de relatórios antigos.
    const signerAdded = [...rdoClientSignerEmails(item)].some(email => !previousRdoSignerEmails.has(email));
    await reconcileProjectClientSignatureRequirements(item.id, {
      userId: req.auth.user.id,
      evidence,
      includeApprovedWithoutRound: signerAdded
    });
  }
  if (parsed.requireServiceReportSignatures === true) {
    await ensureProjectReleasedServiceReportSignatureRounds(item.id, {
      userId: req.auth.user.id,
      evidence: signatureEvidenceFromRequest(req)
    });
  }

  clearProjectDerivedCaches();
  res.json(projectWithCurrentRoles(item));
}));

defineRoute(router, opsRoute('DELETE /:id', { tag: 'cadastros-rdo', summary: 'Projetos: Excluir projeto', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 204: EMPTY }, errors: [401, 403] }), requireAuth, requireRdoAccess, requireManager, asyncHandler(async (req, res) => {
  await removeProjectById(req.params.id, prisma, {
    userId: req.auth.user.id,
    evidence: signatureEvidenceFromRequest(req)
  });
  clearProjectDerivedCaches();
  res.status(204).end();
}));

export default router;
