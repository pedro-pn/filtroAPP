import { ReportType } from '@prisma/client';
import { z } from 'zod';

import { isServiceFinalized } from '../acompanhamento/avanco.js';
import { isReportSignatureLocked } from './mutability.js';

// Encerrar a pendência tira da lista "em andamento" um serviço que não será continuado quando o
// RDO em que ele foi lançado já está assinado. O RDO não muda, o serviço não é finalizado e nada
// entra no avanço. Com o RDO ainda editável, o caminho é excluir o serviço.

export const MAX_SERVICE_CLOSURE_REASON = 500;

export const serviceClosureBodySchema = z.object({
  reason: z.string().trim()
    .min(1, 'Informe o motivo do encerramento.')
    .max(MAX_SERVICE_CLOSURE_REASON, `O motivo pode ter até ${MAX_SERVICE_CLOSURE_REASON} caracteres.`)
});

export const serviceClosureSchema = z.looseObject({
  reportServiceId: z.string(),
  reason: z.string(),
  closedAt: z.union([z.string(), z.date()]),
  closedBy: z.object({ id: z.string(), name: z.string() }).nullable()
}).describe('Encerramento da pendência de um serviço');

const serviceClosureSelect = {
  reportServiceId: true,
  reason: true,
  closedAt: true,
  closedBy: { select: { id: true, name: true } }
};

// Motivo e autor são controle interno: a consulta do cliente nem chega a buscá-los.
export function withServiceClosureSelect(select) {
  return {
    ...select,
    services: { select: { ...select.services.select, closure: { select: serviceClosureSelect } } }
  };
}

export async function attachServiceClosures(client, report) {
  if (report.reportType !== ReportType.RDO || !isReportSignatureLocked(report) || !report.services?.length) return report;
  const closures = await client.reportServiceClosure.findMany({
    where: { reportServiceId: { in: report.services.map(service => service.id) } },
    select: serviceClosureSelect
  });
  if (!closures.length) return report;
  const byService = new Map(closures.map(closure => [closure.reportServiceId, closure]));
  return {
    ...report,
    services: report.services.map(service => ({ ...service, closure: byService.get(service.id) || null }))
  };
}

function closureError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export async function closePendingService(client, { report, serviceId, reason, userId }) {
  const service = report.services.find(item => item.id === serviceId);
  if (!service) throw closureError(404, 'Serviço não encontrado.');
  if (report.reportType !== ReportType.RDO) {
    throw closureError(409, 'Só serviços lançados em RDO têm pendência para encerrar.');
  }
  if (isServiceFinalized(service)) throw closureError(409, 'Este serviço já foi finalizado.');
  if (!isReportSignatureLocked(report)) {
    throw closureError(409, `O RDO ${report.sequenceNumber || '---'} ainda pode ser alterado. Exclua o serviço em vez de encerrar a pendência.`);
  }
  // Dois cliques ou dois administradores ao mesmo tempo: vale o primeiro registro.
  const { count } = await client.reportServiceClosure.createMany({
    data: [{ reportServiceId: serviceId, reason, closedByUserId: userId }],
    skipDuplicates: true
  });
  if (!count) throw closureError(409, 'A pendência deste serviço já foi encerrada.');
  return client.reportServiceClosure.findUniqueOrThrow({
    where: { reportServiceId: serviceId },
    select: serviceClosureSelect
  });
}
