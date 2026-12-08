// Documentação dos colaboradores exigida por um projeto (itens de conformidade publicados pelo Conecta RH).
// O projeto guarda só o tipo (código do catálogo do Conecta, ex.: NR-35, ASO, CBSP); a situação de cada
// pessoa continua vindo da integração e é recalculada para a data consultada.

export const COLLABORATOR_DOCUMENT_CATEGORIES = Object.freeze(['DOCUMENT', 'EXAM', 'TRAINING', 'CERTIFICATE']);

export const COLLABORATOR_DOCUMENT_CATEGORY_LABELS = Object.freeze({
  DOCUMENT: 'Documento',
  EXAM: 'Exame',
  TRAINING: 'Treinamento',
  CERTIFICATE: 'Certificado'
});

export const MAX_COLLABORATOR_DOCUMENT_REQUIREMENTS = 60;

// Mesma chave para "nr-35", "NR-35" e "NR-35 " — o Conecta publica o código do catálogo, mas a
// comparação não deve depender de caixa nem de espaços.
export function normalizeDocumentTypeCode(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
}

function isCategory(value) {
  return COLLABORATOR_DOCUMENT_CATEGORIES.includes(value);
}

// null = o planejamento ainda não informou; [] = informado sem nenhum documento.
export function normalizeCollaboratorDocumentRequirements(value) {
  if (!Array.isArray(value)) return null;
  const seen = new Set();
  const result = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const typeCode = normalizeDocumentTypeCode(raw.typeCode);
    if (!typeCode || seen.has(typeCode)) continue;
    seen.add(typeCode);
    const title = String(raw.title ?? '').trim() || typeCode;
    result.push({ typeCode, title, category: isCategory(raw.category) ? raw.category : null });
    if (result.length >= MAX_COLLABORATOR_DOCUMENT_REQUIREMENTS) break;
  }
  return result;
}
