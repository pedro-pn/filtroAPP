import prisma from '../../prisma.js';
import { invalidateAllocationAudit } from '../../acompanhamento/allocation-audit.js';
import { clearProjectDerivedCaches } from '../../resource-list-cache.js';
import { AllocationReviewError } from './errors.js';
import { matchVisit, normalizeVisitName } from './visit-matching.js';

/*
 * Visitas técnicas da conferência: dias em que a pessoa visitou um lugar que ainda não tem missão.
 * Vincular grava o projeto em todos os dias da visita, inclusive os de semanas fechadas (decisão do
 * usuário, 29/12/2026): o custo HH e o relatório mensal passam a apontar para a missão.
 */

const DAY_MS = 86400000;
// Mesmo nome em dias próximos é a mesma visita; meses depois, é outra.
const SAME_VISIT_DAYS = 60;
const RECENT_LINK_DAYS = 14;
const PROJECT_SELECT = {
  id: true, code: true, name: true, clientName: true, location: true, additionalWorkLocations: true,
  createdAt: true, isActive: true, deletedAt: true, managerOnly: true
};
const VISIT_INCLUDE = {
  days: { select: { workDate: true, collaboratorId: true }, orderBy: { workDate: 'asc' } },
  project: { select: PROJECT_SELECT }
};

const dateKeyOf = value => new Date(value).toISOString().slice(0, 10);

function notFound() {
  return new AllocationReviewError('VISIT_NOT_FOUND', 'Visita técnica não encontrada.', 404);
}

/*
 * Visita de um dia que está sendo salvo. O update sem mudança trava a linha até o fim da transação
 * e devolve o vínculo atual: um vínculo simultâneo não deixa este dia para trás.
 */
export async function resolveVisitForDay(tx, item, { userId = null, cache = new Map() } = {}) {
  const normalizedName = normalizeVisitName(item.visitName);
  const key = item.visitId ? `id:${item.visitId}` : `name:${normalizedName}`;
  if (cache.has(key)) return cache.get(key);
  let id = null;
  if (item.visitId) {
    id = (await tx.allocationReviewVisit.findUnique({ where: { id: item.visitId }, select: { id: true } }))?.id;
    if (!id) throw notFound();
  } else {
    if (!normalizedName) {
      throw new AllocationReviewError('INVALID_VISIT_NAME', 'Informe o nome do projeto ou lugar da visita técnica.', 400);
    }
    const day = Date.parse(`${item.date}T00:00:00.000Z`);
    id = (await tx.allocationReviewVisit.findFirst({
      where: {
        normalizedName,
        projectId: null,
        days: { some: { workDate: { gte: new Date(day - SAME_VISIT_DAYS * DAY_MS), lte: new Date(day + SAME_VISIT_DAYS * DAY_MS) } } }
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true }
    }))?.id;
  }
  const visit = id
    ? await tx.allocationReviewVisit.update({ where: { id }, data: { updatedAt: new Date() } })
    : await tx.allocationReviewVisit.create({ data: { name: item.visitName.trim(), normalizedName, createdByUserId: userId } });
  cache.set(key, visit);
  return visit;
}

function visitView(visit) {
  return {
    ...visit,
    firstDay: dateKeyOf(visit.days[0].workDate),
    lastDay: dateKeyOf(visit.days.at(-1).workDate)
  };
}

function projectView(project) {
  return project ? { id: project.id, code: project.code, name: project.name, clientName: project.clientName || null } : null;
}

async function loadCandidateProjects(database, visits) {
  if (!visits.length) return [];
  const oldest = visits.map(visit => visit.firstDay).sort()[0];
  return database.project.findMany({
    where: { isActive: true, deletedAt: null, managerOnly: false, createdAt: { gte: new Date(`${oldest}T03:00:00.000Z`) } },
    select: PROJECT_SELECT
  });
}

// Visitas sem missão (com as sugestões) e as vinculadas há pouco, para conferir ou desfazer.
export async function listVisits({ now = new Date() } = {}, { database = prisma } = {}) {
  const rows = await database.allocationReviewVisit.findMany({
    where: {
      days: { some: {} },
      OR: [{ projectId: null }, { linkedAt: { gte: new Date(now.getTime() - RECENT_LINK_DAYS * DAY_MS) } }]
    },
    include: VISIT_INCLUDE,
    orderBy: { createdAt: 'desc' }
  });
  const visits = rows.map(visitView);
  const projects = await loadCandidateProjects(database, visits.filter(visit => !visit.projectId));
  return {
    items: visits.map(visit => ({
      id: visit.id,
      name: visit.name,
      firstDay: visit.firstDay,
      lastDay: visit.lastDay,
      dayCount: visit.days.length,
      collaboratorCount: new Set(visit.days.map(day => day.collaboratorId)).size,
      project: projectView(visit.project),
      linkSource: visit.linkSource || null,
      linkedAt: visit.linkedAt || null,
      suggestions: visit.projectId ? [] : matchVisit(visit, projects).suggestions.map(projectView)
    }))
  };
}

// Quem está com a semana aberta na tela recebe conflito de versão em vez de gravar por cima.
async function bumpWeeks(tx, visitId, alreadyBumped = new Set()) {
  const days = await tx.allocationReviewDay.findMany({ where: { visitId }, select: { id: true, row: { select: { weekId: true } } } });
  const weekIds = [...new Set(days.map(day => day.row.weekId))].filter(id => !alreadyBumped.has(id)).sort();
  if (weekIds.length) {
    await tx.allocationReviewWeek.updateMany({ where: { id: { in: weekIds } }, data: { version: { increment: 1 } } });
  }
  return { dayIds: days.map(day => day.id), weekIds: new Set([...alreadyBumped, ...weekIds]) };
}

function invalidateCaches() {
  invalidateAllocationAudit();
  clearProjectDerivedCaches();
}

export async function linkVisit({ id, projectId, source = 'MANUAL', userId = null, now = new Date() }, { database = prisma } = {}) {
  const project = await database.project.findUnique({ where: { id: projectId }, select: PROJECT_SELECT });
  if (!project || project.deletedAt) throw new AllocationReviewError('PROJECT_NOT_FOUND', 'Projeto não encontrado.', 404);
  if (!project.isActive) throw new AllocationReviewError('PROJECT_INACTIVE', 'Escolha um projeto ativo.', 400);
  await database.$transaction(async tx => {
    if (!await tx.allocationReviewVisit.findUnique({ where: { id }, select: { id: true } })) throw notFound();
    const before = await bumpWeeks(tx, id);
    const linked = await tx.allocationReviewVisit.updateMany({
      where: { id, projectId: null },
      data: { projectId, linkSource: source, linkedAt: now, linkedByUserId: userId }
    });
    if (linked.count !== 1) throw new AllocationReviewError('VISIT_ALREADY_LINKED', 'Esta visita já está vinculada a uma missão.', 409);
    const { dayIds } = await bumpWeeks(tx, id, before.weekIds);
    await tx.allocationReviewDayProject.deleteMany({ where: { dayId: { in: dayIds } } });
    await tx.allocationReviewDayProject.createMany({ data: dayIds.map(dayId => ({ dayId, projectId })) });
    // Renova updatedAt: a trilha de alocação em cache e a API usam essa data para notar a mudança.
    await tx.allocationReviewDay.updateMany({ where: { id: { in: dayIds } }, data: { visitId: id } });
  });
  invalidateCaches();
  return { id, projectId };
}

export async function unlinkVisit({ id }, { database = prisma } = {}) {
  await database.$transaction(async tx => {
    const visit = await tx.allocationReviewVisit.findUnique({ where: { id }, select: { projectId: true } });
    if (!visit) throw notFound();
    const before = await bumpWeeks(tx, id);
    const changed = visit.projectId ? await tx.allocationReviewVisit.updateMany({
      where: { id, projectId: visit.projectId },
      data: { projectId: null, linkSource: null, linkedAt: null, linkedByUserId: null, dismissedProjectIds: { push: visit.projectId } }
    }) : { count: 0 };
    if (changed.count !== 1) throw new AllocationReviewError('VISIT_NOT_LINKED', 'Esta visita não está vinculada a uma missão.', 409);
    const { dayIds } = await bumpWeeks(tx, id, before.weekIds);
    await tx.allocationReviewDayProject.deleteMany({ where: { dayId: { in: dayIds } } });
    await tx.allocationReviewDay.updateMany({ where: { id: { in: dayIds } }, data: { visitId: id } });
  });
  invalidateCaches();
  return { id, projectId: null };
}

// Rotina periódica: cobre todos os caminhos de cadastro de projeto (integração, tela e romaneio).
export async function autoLinkVisits({ now = new Date() } = {}, { database = prisma } = {}) {
  const rows = await database.allocationReviewVisit.findMany({
    where: { projectId: null, days: { some: {} } },
    include: VISIT_INCLUDE
  });
  const visits = rows.map(visitView);
  const projects = await loadCandidateProjects(database, visits);
  let linked = 0;
  for (const visit of visits) {
    const { auto } = matchVisit(visit, projects);
    if (!auto) continue;
    try {
      await linkVisit({ id: visit.id, projectId: auto.id, source: 'AUTO', now }, { database });
      linked += 1;
    } catch (error) {
      // Alguém vinculou ou o projeto foi desativado entre a leitura e a gravação.
      if (!(error instanceof AllocationReviewError)) throw error;
    }
  }
  return { pending: visits.length - linked, linked };
}
