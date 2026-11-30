import { useLayoutEffect, useRef } from 'react';

import type { SignatureBulkAction } from '../../../api/assinaturas';
import { AppIcon } from '../../../components/icons/AppIcon';
import { Button } from '../../../components/ui/ds';
import { DS_ICONS } from '../../../components/ui/ds/icons';

interface DocumentBulkBarProps {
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

// Barra fixa no rodapé enquanto o modo de seleção está ativo. A biblioteca reserva a altura
// dela no fim da página, para que o último card possa rolar para cima da barra.
export function DocumentBulkBar({ archived, documentCount, selectedCards, selectableCards, pending, onAction, onSelectAll, onClearSelection, onExit }: DocumentBulkBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = barRef.current;
    const library = bar?.closest<HTMLElement>('[data-signature-library]');
    if (!bar || !library) return;
    const update = () => library.style.setProperty('--assinaturas-bulk-space', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    library.dataset.bulkOpen = '';
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(bar);
    return () => {
      observer?.disconnect();
      library.style.removeProperty('--assinaturas-bulk-space');
      delete library.dataset.bulkOpen;
    };
  }, []);
  const empty = documentCount === 0;
  const allSelected = selectableCards > 0 && selectedCards === selectableCards;
  return (
    <div ref={barRef} className="assinaturas-bulk" role="region" aria-label="Ações para os documentos selecionados">
      <span className="assinaturas-bulk__count" role="status" aria-live="polite">
        {empty ? 'Toque nos documentos para selecionar' : `${documentCount} documento${documentCount === 1 ? '' : 's'} selecionado${documentCount === 1 ? '' : 's'}`}
      </span>
      <div className="assinaturas-bulk__actions">
        <Button size="sm" variant="ghost" disabled={pending || !selectableCards} onClick={allSelected ? onClearSelection : onSelectAll}>
          {allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
        </Button>
        {archived
          ? <Button size="sm" variant="secondary" disabled={pending || empty} iconLeft={<AppIcon icon={DS_ICONS.restore} size="sm" />} onClick={() => onAction('restaurar')}>Restaurar</Button>
          : <Button size="sm" variant="secondary" disabled={pending || empty} iconLeft={<AppIcon icon={DS_ICONS.archive} size="sm" />} onClick={() => onAction('arquivar')}>Arquivar</Button>}
        <Button size="sm" variant="danger" disabled={pending || empty} iconLeft={<AppIcon icon={DS_ICONS.trash} size="sm" />} onClick={() => onAction('excluir')}>Excluir</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={onExit}>Cancelar</Button>
      </div>
    </div>
  );
}
