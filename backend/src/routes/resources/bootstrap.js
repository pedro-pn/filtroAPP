import { Router } from 'express';
import { z } from 'zod';

import asyncHandler from '../../lib/async-handler.js';
import { collaboratorIdentity } from '../../lib/collaborators/identity-select.js';
import { listCollaboratorsWithCurrentJobRole } from '../../lib/collaborators/job-role-service.js';
import { UNIT_SYSTEMKEY_PREFIX, legacyUnitCategory } from '../../lib/equipment-categories.js';
import { listManometersCompat, listParticleCountersCompat, listRdoEquipments, listUnitsCompat } from '../../lib/equipment-compat.js';
import { resolveRdoSlotMap } from '../../lib/rdo-equipment-slots.js';
import { reportRomaneioEquipmentByProject } from '../../lib/reports/romaneio-equipment-suggestions.js';
import { seedInhibitionOptions } from '../../lib/inhibition-options.js';
import prisma from '../../lib/prisma.js';
import {
  collaboratorsCache,
  companyEquipmentCache,
  equipmentCache,
  inhibitionOptionsCache,
  manometersCache,
  particleCountersCache,
  unitCategoriesCache,
  unitsCache
} from '../../lib/resource-list-cache.js';
import { ensureCollaboratorSignatureDataUrl } from '../../lib/signature-image.js';
import { safeSurvey } from '../../lib/survey-mail.js';
import { RDO_INTERNAL_ROLES, requireAuth, requireModuleRole } from '../../middleware/auth.js';
import { rdoDraftItems } from './drafts.js';
import { projectView } from '../../lib/projects/project-view.js';
import { projectListInclude, projectListWhereForAuth } from './projects.js';
import { activeSurveyQuestions, safeQuestion } from './surveys.js';
import { defineRoute } from '../../lib/api-contract/registry.js';
import { rdoRoute, jsonObjectSchema } from '../../lib/api-contract/domains/rdo.js';

const router = Router();
const requireRdoInternal = requireModuleRole(...RDO_INTERNAL_ROLES);
const requireRdoManager = requireModuleRole('rdo:manager');

router.use(requireAuth, requireRdoInternal);

function cachedCollaboratorsWithCurrentJobRole() {
  return collaboratorsCache.get(() => listCollaboratorsWithCurrentJobRole(
    prisma,
    item => ensureCollaboratorSignatureDataUrl(prisma, item)
  ));
}

async function newReportBootstrapData(auth) {
  const [
    projects,
    collaborators,
    units,
    manometers,
    counters,
    equipments,
    rdoSlots,
    inhibitionOptions,
    drafts
  ] = await Promise.all([
    prisma.project.findMany({
      where: await projectListWhereForAuth(auth, 'true', prisma, { includeRegistrationPending: false }),
      include: projectListInclude,
      orderBy: { name: 'asc' }
    }),
    cachedCollaboratorsWithCurrentJobRole(),
    unitsCache.get(() => listUnitsCompat()),
    manometersCache.get(() => listManometersCompat()),
    particleCountersCache.get(() => listParticleCountersCompat()),
    companyEquipmentCache.get(() => listRdoEquipments()),
    resolveRdoSlotMap(),
    inhibitionOptionsCache.get(async () => {
      await seedInhibitionOptions(prisma);
      const [vessels, systems] = await Promise.all([
        prisma.inhibitionVessel.findMany({
          where: { isActive: true },
          orderBy: [{ order: 'asc' }, { code: 'asc' }]
        }),
        prisma.inhibitionSystem.findMany({
          where: { isActive: true },
          orderBy: [{ order: 'asc' }, { code: 'asc' }]
        })
      ]);
      return { vessels, systems };
    }),
    prisma.reportDraft.findMany({
      where: { userId: auth.user.id },
      include: { project: true },
      orderBy: { updatedAt: 'desc' }
    })
  ]);

  const romaneioEquipmentByProject = await reportRomaneioEquipmentByProject(prisma, projects.map(item => item.id), equipments);

  return {
    projects: projects.map(projectView),
    // O cadastro completo fica no painel do gestor (GET /gestor).
    collaborators: collaborators.map(collaboratorIdentity),
    units,
    manometers,
    counters,
    equipments,
    romaneioEquipmentByProject,
    rdoSlotMap: rdoSlots.map,
    rdoSecondarySlotMap: rdoSlots.secondaryMap,
    rdoEquipmentCategories: rdoSlots.categories,
    inhibitionOptions,
    drafts: rdoDraftItems(drafts)
  };
}

defineRoute(router, rdoRoute('GET /new-report', { summary: 'Dados para abrir o formulário de novo RDO', tag: 'rdo-bootstrap', responses: { 200: jsonObjectSchema } }), asyncHandler(async (req, res) => {
  res.json(await newReportBootstrapData(req.auth));
}));

defineRoute(router, rdoRoute('GET /report-detail/:reportId', { summary: 'Dados para a tela de detalhe do relatório', tag: 'rdo-bootstrap', responses: { 200: jsonObjectSchema }, errors: [401, 403, 404] }), asyncHandler(async (req, res) => {
  const reportProjectWhere = await projectListWhereForAuth(req.auth, undefined, prisma, { includeRegistrationPending: false });
  const [data, equipment, sequenceReports] = await Promise.all([
    newReportBootstrapData(req.auth),
    equipmentCache.get(() => prisma.equipment.findMany({ orderBy: { name: 'asc' } })),
    prisma.report.findMany({
      where: {
        deletedAt: null,
        project: reportProjectWhere
      },
      select: {
        id: true,
        projectId: true,
        reportType: true,
        sequenceNumber: true
      }
    })
  ]);

  res.json({
    ...data,
    equipment,
    sequenceReports
  });
}));

const gestorBootstrapSections = {
  projetos: ['activeProjects', 'collaborators', 'projectSegments'],
  arquivados: ['archivedProjects', 'projectSegments'],
  equipe: ['collaborators'],
  usuarios: ['activeProjects', 'archivedProjects', 'collaborators'],
  nps: ['surveys', 'surveyQuestions'],
  relatorios: ['activeProjects', 'archivedProjects', 'collaborators']
};
const gestorBootstrapQuery = z.object({ section: z.enum(Object.keys(gestorBootstrapSections)).optional() }).strict();

export async function gestorBootstrapData(auth, section) {
  const includes = key => !section || gestorBootstrapSections[section].includes(key);
  const [
    activeProjects,
    archivedProjects,
    collaborators,
    surveys,
    projectSegments,
    surveyQuestions
  ] = await Promise.all([
    includes('activeProjects') ? prisma.project.findMany({
      where: await projectListWhereForAuth(auth, 'true'),
      include: projectListInclude,
      orderBy: { name: 'asc' }
    }) : [],
    includes('archivedProjects') ? prisma.project.findMany({
      where: await projectListWhereForAuth(auth, 'false'),
      include: projectListInclude,
      orderBy: { name: 'asc' }
    }) : [],
    includes('collaborators') ? cachedCollaboratorsWithCurrentJobRole() : [],
    includes('surveys') ? prisma.satisfactionSurvey.findMany({
      where: { project: { deletedAt: null } },
      include: { project: true },
      orderBy: { createdAt: 'desc' }
    }) : [],
    includes('projectSegments') ? prisma.clientSegment.findMany({
      where: { isActive: true },
      orderBy: [{ order: 'asc' }, { label: 'asc' }]
    }) : [],
    includes('surveyQuestions') ? activeSurveyQuestions() : []
  ]);

  return {
    activeProjects: activeProjects.map(projectView),
    archivedProjects: archivedProjects.map(projectView),
    collaborators,
    surveys: surveys.map(item => ({
      ...safeSurvey(item),
      responses: item.responses,
      project: item.project ? {
        id: item.project.id,
        code: item.project.code,
        name: item.project.name,
        clientName: item.project.clientName,
        isActive: item.project.isActive
      } : null
    })),
    projectSegments,
    surveyQuestions: surveyQuestions.map(safeQuestion)
  };
}

defineRoute(router, rdoRoute('GET /gestor', { summary: 'Dados do painel do gestor (por seção)', tag: 'rdo-bootstrap', responses: { 200: jsonObjectSchema }, errors: [400, 401, 403], query: gestorBootstrapQuery }), requireRdoManager, asyncHandler(async (req, res) => {
  const { section } = gestorBootstrapQuery.parse(req.query);
  res.json(await gestorBootstrapData(req.auth, section));
}));

export default router;
