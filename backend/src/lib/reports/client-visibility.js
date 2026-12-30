import { ReportStatus, ReportType } from '@prisma/client';

export function isManualClientReleaseActive(report) {
  if (!report?.clientReleasedAt || !report?.updatedAt) return false;
  return new Date(report.clientReleasedAt).getTime() === new Date(report.updatedAt).getTime();
}

export function canClientSeeReportWithRules(report, allReportsById, {
  isReportUnavailable,
  hasActiveClientRejection,
  previousRdosSignedForServiceReport
}) {
  if (isReportUnavailable(report)) return false;
  if (!report || !report.project?.clientCnpj) return false;
  if (report.reportType === ReportType.RDO) {
    return report.status === ReportStatus.APPROVED || report.status === ReportStatus.SIGNED || hasActiveClientRejection(report);
  }
  if (report.specialConditions?.serviceOnly === true) {
    return report.status === ReportStatus.APPROVED || report.status === ReportStatus.SIGNED;
  }
  const parentId = report.specialConditions?.parentRdoId;
  if (!parentId) return false;
  const parent = allReportsById.get(parentId);
  if (!parent || parent.reportType !== ReportType.RDO || parent.projectId !== report.projectId || parent.deletedAt) return false;
  if (isManualClientReleaseActive(report) && (report.status === ReportStatus.APPROVED || report.status === ReportStatus.SIGNED)) return true;
  return parent.status === ReportStatus.SIGNED
    && previousRdosSignedForServiceReport(report, parent, allReportsById);
}

// A lista do gestor é paginada: o RDO vinculado pode não estar nela. Marca aqui os relatórios de
// serviço que o cliente já recebeu pela assinatura dos RDOs, sem liberação individual possível.
export async function markReportsReleasedBySignature(reports, client, { previousRdosSignedForServiceReport }) {
  const linked = reports.filter(report => report.reportType !== ReportType.RDO
    && (report.status === ReportStatus.APPROVED || report.status === ReportStatus.SIGNED)
    && report.specialConditions?.serviceOnly !== true
    && typeof report.specialConditions?.parentRdoId === 'string');
  if (!linked.length) return reports;
  const parentIds = [...new Set(linked.map(report => report.specialConditions.parentRdoId))];
  // Bastam os RDOs vinculados e os ainda não assinados: só estes seguram a liberação.
  const rdos = await client.report.findMany({
    where: {
      projectId: { in: [...new Set(linked.map(report => report.projectId))] },
      reportType: ReportType.RDO,
      deletedAt: null,
      OR: [{ id: { in: parentIds } }, { status: { not: ReportStatus.SIGNED } }]
    },
    select: { id: true, projectId: true, reportType: true, status: true, reportDate: true, sequenceNumber: true, createdAt: true }
  });
  const byId = new Map(rdos.map(rdo => [rdo.id, rdo]));
  const released = new Set(linked.filter(report => {
    const parent = byId.get(report.specialConditions.parentRdoId);
    return parent?.status === ReportStatus.SIGNED && parent.projectId === report.projectId
      && previousRdosSignedForServiceReport(report, parent, byId);
  }));
  return reports.map(report => released.has(report) ? { ...report, releasedBySignature: true } : report);
}

function releasedServiceReportPayload(report) {
  return {
    id: report.id,
    projectId: report.projectId,
    reportType: report.reportType,
    sequenceNumber: report.sequenceNumber ?? null,
    reportDate: report.reportDate,
    project: {
      id: report.project?.id || report.projectId,
      code: report.project?.code || '',
      name: report.project?.name || ''
    }
  };
}

export async function releasedServiceReportsForSignedRdo(rdo, client, {
  projectReportsForClientVisibility,
  compareProjectReportOrder,
  canClientSeeReport
}) {
  if (!rdo || rdo.reportType !== ReportType.RDO || rdo.status !== ReportStatus.SIGNED) return [];
  const projectReports = await projectReportsForClientVisibility(rdo.projectId, client);
  const byId = new Map(projectReports.map(item => [item.id, item]));
  return projectReports
    .filter(report => {
      if (report.reportType === ReportType.RDO) return false;
      const parentId = report.specialConditions?.parentRdoId;
      if (!parentId) return false;
      const parent = byId.get(parentId);
      const signedRdoReleasedThisReport = parentId === rdo.id || compareProjectReportOrder(rdo, parent || report) < 0;
      return signedRdoReleasedThisReport && canClientSeeReport(report, byId);
    })
    .map(releasedServiceReportPayload);
}
