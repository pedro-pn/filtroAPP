import { Check } from 'lucide-react';

import type { SignatureDocumentCard } from '../../../api/assinaturas';
import { AppIcon } from '../../../components/icons/AppIcon';
import { Badge, Card, StatusPill } from '../../../components/ui/ds';
import { DS_ICONS } from '../../../components/ui/ds/icons';
import { formatSignatureDateTime } from '../utils/datetime';
import { signatureDocumentStatusLabels } from '../utils/documentStatus';

export interface DocumentCardSelection {
  selected: boolean;
  /** Vazio quando o card pode ser selecionado; caso contrário, o motivo exibido no card. */
  unavailableReason: string;
  onToggle: () => void;
}

// Fora do modo de seleção o card inteiro é um botão que abre o documento. No modo de seleção
// ele vira uma caixa de seleção (role="checkbox"), sem controles aninhados.
export function DocumentCard({ document, onOpen, selection }: { document: SignatureDocumentCard; onOpen: () => void; selection?: DocumentCardSelection }) {
  const kind = document.batchDocuments ? 'lote' : 'documento';
  const selectable = selection && !selection.unavailableReason;
  const interaction = !selection
    ? { onClick: onOpen, 'aria-label': `${document.batchDocuments ? 'Abrir lote' : 'Abrir documento'} ${document.title}` }
    : selectable
      ? { onClick: selection.onToggle, role: 'checkbox', 'aria-checked': selection.selected, 'aria-label': `Selecionar ${kind} ${document.title}` }
      : {};
  const className = ['assinaturas-document', selection && 'assinaturas-document--selecting', selection?.selected && 'fv-card--selected', selection?.unavailableReason && 'assinaturas-document--unavailable']
    .filter(Boolean).join(' ');
  return (
    <Card className={className} padding="md" data-signature-document={document.id} data-signature-share-document={document.permissions?.isOwner === false ? undefined : document.id} {...interaction}>
      <div className="assinaturas-document__identity">
        {selectable ? <span className="assinaturas-document__check" data-checked={selection.selected || undefined} aria-hidden="true">
          {selection.selected ? <AppIcon icon={Check} size="sm" /> : null}
        </span> : null}
        <span className="assinaturas-document__icon" aria-hidden="true"><AppIcon icon={DS_ICONS.fileText} size="md" /></span>
        <div>
          <h2>{document.title}</h2>
          <p className="assinaturas-document__file" title={document.originalFileName}>{document.originalFileName}</p>
        </div>
      </div>
      <div className="assinaturas-document__info">
        <div className="assinaturas-document__meta">
          <span>{document.pageCount} página(s)</span>
          <span>{document.progressLabel}</span>
        </div>
        {document.signerCount > 0 ? <progress className="assinaturas-document__progress" max={document.signerCount} value={document.signedCount} aria-label={`Progresso das assinaturas de ${document.title}`} /> : null}
        <div className="assinaturas-document__date">
          {document.completedAt ? `Concluído em ${formatSignatureDateTime(document.completedAt)}` : `Criado em ${formatSignatureDateTime(document.createdAt)}`}
        </div>
      </div>
      <div className="assinaturas-document__actions">
        {document.permissions?.isOwner === false ? <Badge tone="info">Compartilhado · {document.permissions.access === 'EDIT' ? 'Pode editar' : 'Apenas visualizar'}</Badge> : null}
        <StatusPill status={signatureDocumentStatusLabels[document.status]} dot={false} />
        {selection ? null : <span aria-hidden="true"><AppIcon icon={DS_ICONS.next} size="sm" /></span>}
      </div>
      {document.batchDocuments ? <div className="assinaturas-batch-documents" aria-label="Documentos do lote">
        {document.batchDocuments.map(child => <div className="assinaturas-batch-document" key={child.id}>
          <span><strong>{child.title}</strong><small>{child.originalFileName} · {child.progressLabel}</small></span>
          <StatusPill status={signatureDocumentStatusLabels[child.status]} dot={false} />
        </div>)}
      </div> : null}
      {document.hasExpiredInvites ? <div className="assinaturas-document__warning"><Badge tone="danger">Há links expirados</Badge></div> : null}
      {selection?.unavailableReason ? <p className="assinaturas-document__unavailable">{selection.unavailableReason}</p> : null}
    </Card>
  );
}
