import type { SignatureBulkAction, SignatureBulkActionResult, SignatureDocumentCard } from '../../../api/assinaturas';

// Um card da biblioteca é um documento avulso ou um lote inteiro; selecionar o lote
// aplica a ação a todos os PDFs dele que aparecem nesta lista (ativos ou arquivados).
export function bulkSelectionKey(card: SignatureDocumentCard) {
  return `${card.batchDocuments ? 'lote' : 'doc'}:${card.id}`;
}

export function bulkDocumentIds(card: SignatureDocumentCard) {
  return card.batchDocuments ? card.batchDocuments.map(document => document.id) : [card.id];
}

export function bulkDocumentCount(cards: SignatureDocumentCard[]) {
  return cards.reduce((sum, card) => sum + bulkDocumentIds(card).length, 0);
}

export function bulkUnselectableReason(card: SignatureDocumentCard) {
  if (card.permissions?.isOwner === false) return 'Compartilhado com você: só o proprietário arquiva ou exclui.';
  const documents = card.batchDocuments || [card];
  if (documents.some(document => document.status === 'FINALIZANDO')) return 'Aguarde a finalização do PDF.';
  return '';
}

export function bulkDeleteNeedsTypedConfirmation(cards: SignatureDocumentCard[]) {
  return cards.some(card => (card.batchDocuments || [card]).some(document => document.status === 'CONCLUIDO'));
}

const pastParticiple: Record<SignatureBulkAction, [string, string]> = {
  arquivar: ['arquivado', 'arquivados'],
  restaurar: ['restaurado', 'restaurados'],
  excluir: ['excluído', 'excluídos']
};

function documentsLabel(count: number) {
  return `${count} documento${count === 1 ? '' : 's'}`;
}

export function bulkActionResultMessage(result: SignatureBulkActionResult): { tone: 'success' | 'error'; message: string } {
  const [singular, plural] = pastParticiple[result.action];
  const done = result.succeeded.length;
  const failed = result.failed.length;
  if (!failed) return { tone: 'success', message: `${documentsLabel(done)} ${done === 1 ? singular : plural}.` };
  const reasons = [...new Set(result.failed.map(item => item.error))].slice(0, 2).join(' ');
  const total = done + failed;
  const prefix = done ? `${done} de ${total} documentos ${done === 1 ? `foi ${singular}` : `foram ${plural}`}.` : `Nenhum documento foi ${singular}.`;
  return { tone: 'error', message: `${prefix} ${documentsLabel(failed)} não ${failed === 1 ? 'pôde' : 'puderam'} ser ${failed === 1 ? singular : plural}: ${reasons}` };
}

// Mantém selecionados só os cards com algum documento que falhou, para o usuário tentar de novo.
export function bulkSelectionAfterResult(cards: SignatureDocumentCard[], result: SignatureBulkActionResult) {
  const failed = new Set(result.failed.map(item => item.id));
  return new Set(cards.filter(card => bulkDocumentIds(card).some(id => failed.has(id))).map(bulkSelectionKey));
}

// Verdadeiro quando o elemento focado foi removido da tela (o foco voltou para o body).
export function focusWasLost() {
  if (typeof document === 'undefined') return false;
  return !document.activeElement || document.activeElement === document.body;
}
