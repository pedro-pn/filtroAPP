// Recusa de serviço por segurança no RDO: validação do servidor e snapshot dos nomes.
// A regra de negócio fica em shared/modules/rdo-safety-refusal.js (a mesma do formulário).
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import {
  SAFETY_REFUSAL_LIMITS,
  SAFETY_REFUSAL_SERVICE_LABELS,
  safetyRefusalCollaboratorIds,
  safetyRefusalIssue,
  safetyRefusalTeamIds
} from '../../../../shared/modules/rdo-safety-refusal.js';

// Só tipos e tetos de tamanho; as mensagens amigáveis vêm de safetyRefusalIssue.
const safetyRefusalItemSchema = z.object({
  id: z.string().max(100).optional().nullable(),
  serviceType: z.string().max(40),
  serviceName: z.string().max(1000).optional().nullable(),
  collaborators: z.array(z.object({
    id: z.string().max(100),
    name: z.string().max(300).optional().nullable()
  }).passthrough()).max(500).default([]),
  reason: z.string().max(20000).default('')
}).passthrough();

export const safetyRefusalSpecialConditionsShape = {
  safetyRefusal: z.boolean().optional(),
  safetyRefusals: z.array(safetyRefusalItemSchema).max(SAFETY_REFUSAL_LIMITS.items * 5).optional()
};

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// Só o RDO registra recusa. Relatório sem o bloco fica como está (relatórios antigos).
export async function normalizeSafetyRefusals(tx, specialConditions, { reportType, collaboratorIds }) {
  const next = { ...specialConditions };
  const hasBlock = Object.prototype.hasOwnProperty.call(next, 'safetyRefusal')
    || Object.prototype.hasOwnProperty.call(next, 'safetyRefusals');
  if (!hasBlock) return next;
  if (reportType !== 'RDO' || next.safetyRefusal !== true) {
    next.safetyRefusal = false;
    next.safetyRefusals = [];
    return next;
  }

  const items = Array.isArray(next.safetyRefusals) ? next.safetyRefusals : [];
  const issue = safetyRefusalIssue(items, { teamIds: safetyRefusalTeamIds(collaboratorIds, next) });
  if (issue) throw badRequest(issue.message);

  const ids = [...new Set(items.flatMap(safetyRefusalCollaboratorIds))];
  const found = await tx.collaborator.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const names = new Map(found.map(collaborator => [collaborator.id, collaborator.name]));
  const usedIds = new Set();
  next.safetyRefusals = items.map(item => {
    const payloadNames = new Map((item.collaborators || []).map(collaborator => [text(collaborator.id), text(collaborator.name)]));
    let id = text(item.id);
    if (!id || usedIds.has(id)) id = randomUUID();
    usedIds.add(id);
    return {
      id,
      serviceType: item.serviceType,
      serviceName: item.serviceType === 'outro' ? text(item.serviceName) : SAFETY_REFUSAL_SERVICE_LABELS[item.serviceType],
      collaborators: safetyRefusalCollaboratorIds(item).map(collaboratorId => ({
        id: collaboratorId,
        name: names.get(collaboratorId) || payloadNames.get(collaboratorId) || collaboratorId
      })),
      reason: text(item.reason)
    };
  });
  next.safetyRefusal = true;
  return next;
}
