import { normalizeDocumentTypeCode } from '../../../../shared/modules/collaborator-documents.js';
import { complianceStatusAt } from './schema.js';

// Situação de um documento exigido para o período consultado, da melhor para a pior. Com mais de um item
// do mesmo tipo (renovação, revogado + novo), vale o melhor.
export const DOCUMENT_SITUATIONS = ['VALID', 'EXPIRES_DURING', 'PENDING', 'UNKNOWN', 'EXPIRED', 'REVOKED', 'MISSING'];
const rank = situation => DOCUMENT_SITUATIONS.indexOf(situation);

export function documentSituation(items, typeCode, date, endDate = date) {
  const code = normalizeDocumentTypeCode(typeCode);
  let best = 'MISSING';
  for (const data of items) {
    if (normalizeDocumentTypeCode(data?.typeCode) !== code) continue;
    const status = complianceStatusAt(data, date);
    // O vencimento é inclusivo: válido no último dia, vencido a partir do dia seguinte.
    const situation = status === 'VALID' && endDate > date && complianceStatusAt(data, endDate) === 'EXPIRED' ? 'EXPIRES_DURING' : status;
    if (rank(situation) < rank(best)) best = situation;
  }
  return best;
}

// Apto = todos os documentos exigidos válidos na mobilização e sem vencer até o fim do período.
// Sem exigência cadastrada, não há o que conferir: `fit` fica nulo, não verdadeiro.
export function evaluateCollaboratorDocuments(items, requirements, date, endDate = date) {
  if (!requirements.length) return { fit: null, unmet: [] };
  const unmet = [];
  for (const requirement of requirements) {
    const situation = documentSituation(items, requirement.typeCode, date, endDate);
    if (situation !== 'VALID') unmet.push({ typeCode: requirement.typeCode, title: requirement.title, situation });
  }
  return { fit: unmet.length === 0, unmet };
}
