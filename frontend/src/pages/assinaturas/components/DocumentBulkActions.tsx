import { useEffect, useRef } from 'react';

import type { SignatureBulkAction } from '../../../api/assinaturas';
import { AppIcon } from '../../../components/icons/AppIcon';
import { Button } from '../../../components/ui/ds';
import { DS_ICONS } from '../../../components/ui/ds/icons';
import { focusWasLost } from '../utils/bulkSelection';

interface DocumentBulkActionsProps {
  archived: boolean;
  /** Documentos afetados (um lote conta todos os PDFs dele). */
  documentCount: number;
  selectedCards: number;
  selectableCards: number;
  pending: boolean;
  onAction: (action: SignatureBulkAction) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onExit: () => void;
}

// Ações do modo de seleção, exibidas ao lado do subtítulo da lista no lugar do botão "Selecionar".
export function DocumentBulkActions({ archived, documentCount, selectedCards, selectableCards, pending, onAction, onSelectAll, onClearSelection, onExit }: DocumentBulkActionsProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  // O botão "Selecionar" some ao abrir o modo; o foco passa para a primeira ação em vez de cair no body.
  useEffect(() => {
    if (focusWasLost()) groupRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, []);
  const empty = documentCount === 0;
  const allSelected = selectableCards > 0 && selectedCards === selectableCards;
  return (
    <div ref={groupRef} className="assinaturas-bulk" role="group" aria-label="Ações para os documentos selecionados">
      <span className="assinaturas-bulk__count" role="status" aria-live="polite">
        {empty ? 'Selecione os documentos' : `${documentCount} documento${documentCount === 1 ? '' : 's'} selecionado${documentCount === 1 ? '' : 's'}`}
      </span>
      <Button size="sm" variant="ghost" disabled={pending || !selectableCards} onClick={allSelected ? onClearSelection : onSelectAll}>
        {allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
      </Button>
      {archived
        ? <Button size="sm" variant="secondary" disabled={pending || empty} iconLeft={<AppIcon icon={DS_ICONS.restore} size="sm" />} onClick={() => onAction('restaurar')}>Restaurar</Button>
        : <Button size="sm" variant="secondary" disabled={pending || empty} iconLeft={<AppIcon icon={DS_ICONS.archive} size="sm" />} onClick={() => onAction('arquivar')}>Arquivar</Button>}
      <Button size="sm" variant="danger" disabled={pending || empty} iconLeft={<AppIcon icon={DS_ICONS.trash} size="sm" />} onClick={() => onAction('excluir')}>Excluir</Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={onExit}>Cancelar</Button>
    </div>
  );
}
