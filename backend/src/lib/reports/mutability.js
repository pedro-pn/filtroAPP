import { ReportStatus } from '@prisma/client';

import { hasActiveSignedInternalSignature } from '../internal-report-signatures.js';

// Relatório assinado (ou com a primeira assinatura já recebida) não muda mais, nem para o gestor.
export function isReportSignatureLocked(report) {
  return report?.status === ReportStatus.SIGNED || hasActiveSignedInternalSignature(report);
}

// O erro diz qual relatório está travado: a ação pode partir da tela de outro RDO (excluir um
// serviço em andamento, por exemplo) e o travado não é necessariamente o que está aberto.
export function assertReportMutable(report) {
  if (!isReportSignatureLocked(report)) return;
  const subject = report.reportType && report.sequenceNumber
    ? `O ${report.reportType} ${report.sequenceNumber}`
    : 'O relatório';
  const state = report.status === ReportStatus.SIGNED ? 'já está assinado' : 'já recebeu assinatura';
  const error = new Error(`${subject} ${state} e não pode mais ser alterado.`);
  error.statusCode = 409;
  throw error;
}
