import { useLayoutEffect, useRef, useState } from 'react';

import type { AllocationReviewKind, ReviewProject } from '../../../api/allocationReview';
import { Alert, Button, Select } from '../../../components/ui/ds';

interface Props {
  count: number;
  daysWithPointCount: number;
  projects: ReviewProject[];
  saving: boolean;
  onApply: (kind: AllocationReviewKind, projectIds: string[]) => void;
  onClear: () => void;
}

// Barra de ações para os dias selecionados (Shift/Ctrl + clique no desktop, modo de seleção no celular).
export function AllocationReviewBulkBar({ count, daysWithPointCount, projects, saving, onApply, onClear }: Props) {
  const [projectId, setProjectId] = useState('');
  const barRef = useRef<HTMLDivElement>(null);
  const open = count > 0;
  // A barra é fixa no rodapé: enquanto aberta, a conferência reserva a altura dela no fim da
  // página, para que qualquer linha possa rolar para cima da barra e continuar clicável.
  useLayoutEffect(() => {
    const bar = barRef.current;
    const board = bar?.closest<HTMLElement>('[data-allocation-review]');
    if (!open || !bar || !board) return;
    const update = () => board.style.setProperty('--allocation-review-bulk-space', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    board.dataset.bulkOpen = '';
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(bar);
    return () => {
      observer?.disconnect();
      board.style.removeProperty('--allocation-review-bulk-space');
      delete board.dataset.bulkOpen;
    };
  }, [open]);
  if (!open) return null;
  return (
    <div ref={barRef} className="allocation-review-bulk" role="region" aria-label="Ações para os dias selecionados">
      <span className="allocation-review-bulk__count">{count} dia{count > 1 ? 's' : ''} selecionado{count > 1 ? 's' : ''}</span>
      <div className="allocation-review-bulk__actions">
        <Button size="sm" variant="secondary" disabled={saving} onClick={() => onApply('SEDE', [])}>Sede</Button>
        <Button size="sm" variant="secondary" disabled={saving} onClick={() => onApply('FOLGA', [])}>Folga</Button>
        <Button size="sm" variant="secondary" disabled={saving} onClick={() => onApply('FALTA', [])}>Falta</Button>
        <Button size="sm" variant="secondary" disabled={saving} onClick={() => onApply('FERIAS', [])}>Férias</Button>
        <Select
          size="sm"
          aria-label="Definir projeto para os dias selecionados"
          value={projectId}
          disabled={saving}
          onChange={event => {
            const value = event.target.value;
            setProjectId('');
            if (value) onApply('PROJECT', [value]);
          }}
        >
          <option value="">Projeto…</option>
          {projects.filter(project => project.isActive).map(project => (
            <option key={project.id} value={project.id}>{project.code} · {project.clientName || project.name}</option>
          ))}
        </Select>
        <Button size="sm" variant="ghost" disabled={saving} onClick={onClear}>Limpar seleção</Button>
      </div>
      {daysWithPointCount ? <Alert tone="warning" className="allocation-review-bulk__warning">
        Ao marcar Falta, revise: há ponto batido em {daysWithPointCount} dia{daysWithPointCount > 1 ? 's' : ''} da seleção.
      </Alert> : null}
    </div>
  );
}
