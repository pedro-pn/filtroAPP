import { isCollaboratorDismissedOn } from '../collaborators/employment-status.js';
import { isCollaboratorVisible } from '../collaborators/workforce-policy.js';

function nightCollaboratorIds(specialConditions) {
  const ids = specialConditions?.noturnoDetails?.collaboratorIds;
  return Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && id) : [];
}

// Equipe do último RDO que ainda pode entrar em um relatório da data escolhida:
// quem foi desligado antes dela, ou saiu da lista do RDO, não é copiado.
export async function getLastReportCollaboratorPrefill({ projectId, date }, database) {
  const report = await database.report.findFirst({
    where: {
      projectId,
      reportType: 'RDO',
      deletedAt: null,
      reportDate: { lte: new Date(`${date}T23:59:59.999Z`) }
    },
    orderBy: [{ reportDate: 'desc' }, { createdAt: 'desc' }],
    select: {
      specialConditions: true,
      collaborators: { select: { collaboratorId: true } }
    }
  });
  if (!report) return null;
  const dayIds = report.collaborators.map(link => link.collaboratorId).filter(Boolean);
  const nightIds = nightCollaboratorIds(report.specialConditions);
  const ids = [...new Set([...dayIds, ...nightIds])];
  const collaborators = ids.length ? await database.collaborator.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, isActive: true, terminationDate: true, workforceClassificationOverride: true,
      jobRole: { select: { workforceClassification: true, isOperational: true } }
    }
  }) : [];
  const available = new Set(collaborators
    .filter(item => !isCollaboratorDismissedOn(item, date) && isCollaboratorVisible(item, 'RDO'))
    .map(item => item.id));
  return {
    collaboratorIds: dayIds.filter(id => available.has(id)),
    nightCollaboratorIds: nightIds.filter(id => available.has(id))
  };
}
