export { DOCUMENT_SITUATIONS, documentSituation, evaluateCollaboratorDocuments } from './document-fit-rules.js';
import env from '../../config/env.js';
import { collaboratorVisibilityWhere } from '../collaborators/workforce-policy.js';
import { efetivoWorkflowProjectWhere } from '../efetivo/project-visibility.js';
import { planningError } from '../efetivo/planning/errors.js';
import { normalizeCollaboratorDocumentRequirements, normalizeDocumentTypeCode, COLLABORATOR_DOCUMENT_CATEGORIES } from '../../../../shared/modules/collaborator-documents.js';
import { readConectaSyncState } from './compliance.js';
import { evaluateCollaboratorDocuments } from './document-fit-rules.js';

async function complianceItemsByCollaborator(database, ids, companyId) {
  const result = new Map(ids.map(id => [id, { mapped: false, items: [] }]));
  if (!companyId || !ids.length) return result;
  const [mappings, rows] = await Promise.all([
    database.conectaRhPerson.findMany({ where: { companyId, collaboratorId: { in: ids } }, select: { collaboratorId: true, personId: true } }),
    database.conectaRhAggregate.findMany({ where: { companyId, aggregateType: 'compliance', localId: { in: ids }, status: 'APPLIED' }, select: { localId: true, data: true } })
  ]);
  const personByCollaborator = new Map(mappings.map(item => [item.collaboratorId, item.personId]));
  for (const [id, entry] of result) entry.mapped = personByCollaborator.has(id);
  for (const row of rows) {
    // Mesma regra do painel: só vale o item da pessoa do Conecta ligada hoje ao cadastro.
    if (personByCollaborator.get(row.localId) === row.data?.personId) result.get(row.localId)?.items.push(row.data);
  }
  return result;
}

const categoryOrder = category => {
  const index = COLLABORATOR_DOCUMENT_CATEGORIES.indexOf(category);
  return index < 0 ? COLLABORATOR_DOCUMENT_CATEGORIES.length : index;
};

// Catálogo para o planejamento escolher o que o cliente exige: tipos já publicados pelo Conecta.
export async function listConectaDocumentTypes(database, { companyId = env.conectaRhCompanyId } = {}) {
  if (!companyId) return { configured: false, items: [] };
  const rows = await database.conectaRhAggregate.findMany({
    where: { companyId, aggregateType: 'compliance', status: 'APPLIED' },
    select: { localId: true, data: true },
    orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }]
  });
  const byCode = new Map();
  for (const row of rows) {
    const typeCode = normalizeDocumentTypeCode(row.data?.typeCode);
    if (!typeCode) continue;
    let entry = byCode.get(typeCode);
    if (!entry) {
      // A linha mais recente define o nome exibido.
      entry = { typeCode, title: String(row.data.title || typeCode).trim(), category: COLLABORATOR_DOCUMENT_CATEGORIES.includes(row.data.category) ? row.data.category : null, people: new Set() };
      byCode.set(typeCode, entry);
    }
    if (row.localId) entry.people.add(row.localId);
  }
  const items = [...byCode.values()]
    .map(({ people, ...item }) => ({ ...item, collaboratorCount: people.size }))
    .sort((left, right) => categoryOrder(left.category) - categoryOrder(right.category) || left.title.localeCompare(right.title, 'pt-BR'));
  return { configured: true, items };
}

async function projectRequirements(database, projectId) {
  const workflow = await database.projectWorkflow.findUnique({
    where: { projectId },
    select: { projectId: true, collaboratorDocumentRequirements: true, project: { select: { code: true, name: true } } }
  });
  if (!workflow) throw planningError('O projeto não tem fluxo de gestão.', { statusCode: 404, code: 'PROJECT_WORKFLOW_NOT_FOUND' });
  return { workflow, requirements: normalizeCollaboratorDocumentRequirements(workflow.collaboratorDocumentRequirements) || [] };
}

// Conferência da equipe contra a documentação exigida pelo projeto. Sem `collaboratorIds`, avalia todos
// os colaboradores visíveis no Efetivo (ativos, ou também inativos com `includeInactive`).
export async function getProjectDocumentationFit(database, { projectId, date, endDate = date, collaboratorIds = null, includeInactive = false }, { companyId = env.conectaRhCompanyId, now = new Date() } = {}) {
  const { workflow, requirements } = await projectRequirements(database, projectId);
  const scope = collaboratorIds ? { id: { in: [...new Set(collaboratorIds)] } } : includeInactive ? {} : { isActive: true };
  const [collaborators, sync] = await Promise.all([
    database.collaborator.findMany({
      where: { AND: [scope, collaboratorVisibilityWhere('EFETIVO')] },
      select: { id: true, name: true, isActive: true, jobRole: { select: { name: true } } },
      orderBy: { name: 'asc' }
    }),
    readConectaSyncState(database, { companyId, now })
  ]);
  const compliance = requirements.length
    ? await complianceItemsByCollaborator(database, collaborators.map(item => item.id), companyId)
    : new Map();
  return {
    source: 'CONECTA',
    projectId: workflow.projectId,
    project: workflow.project,
    date,
    endDate,
    requirements,
    sync,
    collaborators: collaborators.map(collaborator => {
      const entry = compliance.get(collaborator.id) || { mapped: false, items: [] };
      const state = !companyId ? 'NOT_CONFIGURED' : entry.mapped ? 'MAPPED' : 'UNMAPPED';
      return {
        collaboratorId: collaborator.id,
        name: collaborator.name,
        role: collaborator.jobRole?.name || null,
        isActive: collaborator.isActive,
        state,
        ...evaluateCollaboratorDocuments(entry.items, requirements, date, endDate)
      };
    })
  };
}

// Projetos em andamento com documentação dos colaboradores cadastrada, para o filtro das telas do Efetivo.
export async function listProjectsWithCollaboratorDocuments(database) {
  const rows = await database.projectWorkflow.findMany({
    where: { stage: { not: 'FINISHED' }, project: efetivoWorkflowProjectWhere() },
    select: { projectId: true, collaboratorDocumentRequirements: true, project: { select: { code: true, name: true } } }
  });
  return rows
    .map(row => ({ projectId: row.projectId, code: row.project.code, name: row.project.name, requirements: normalizeCollaboratorDocumentRequirements(row.collaboratorDocumentRequirements) || [] }))
    .filter(row => row.requirements.length)
    .sort((left, right) => left.code.localeCompare(right.code, 'pt-BR', { numeric: true }));
}
