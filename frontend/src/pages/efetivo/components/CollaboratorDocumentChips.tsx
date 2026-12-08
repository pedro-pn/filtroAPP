import { useQuery } from '@tanstack/react-query';

import { getPlanningRhCompliance } from '../../../api/efetivoPlanning';
import { displayDateOnly } from '../../../utils/calendarGrid';
import { COLLABORATOR_DOCUMENT_CATEGORIES, type CollaboratorDocumentCategory } from '../../../../../shared/modules/collaborator-documents.js';
import './CollaboratorDocuments.css';

const STATUS_LABELS: Record<string, string> = { VALID: 'válido', EXPIRED: 'vencido', REVOKED: 'revogado', PENDING: 'pendente', UNKNOWN: 'validade desconhecida' };
const statusTone = (status: string) => status === 'VALID' ? 'valid' : ['EXPIRED', 'REVOKED'].includes(status) ? 'invalid' : 'warning';
const categoryRank = (category: string) => {
  const index = COLLABORATOR_DOCUMENT_CATEGORIES.indexOf(category as CollaboratorDocumentCategory);
  return index < 0 ? COLLABORATOR_DOCUMENT_CATEGORIES.length : index;
};

/** Resumo pequeno (só o código: NR-35, ASO, CNH…) da documentação do RH na data, para balões e cartões. */
export function CollaboratorDocumentChips({ collaboratorId, date }: { collaboratorId: string; date: string }) {
  const documents = useQuery({
    queryKey: ['efetivo-rh-document-chips', collaboratorId, date],
    queryFn: () => getPlanningRhCompliance(collaboratorId, date),
    staleTime: 5 * 60_000,
    retry: 1
  });
  const items = [...(documents.data || [])].sort((left, right) => categoryRank(left.category) - categoryRank(right.category) || left.typeCode.localeCompare(right.typeCode, 'pt-BR', { numeric: true }));
  return (
    <div className="efetivo-doc-chips">
      <span className="efetivo-doc-chips__title">Documentação · {displayDateOnly(date)}</span>
      {documents.isLoading ? <p>Consultando…</p>
        : documents.isError ? <p>Documentação indisponível.</p>
        : !items.length ? <p>Nenhum documento publicado pelo RH.</p>
        : <ul className="efetivo-doc-chips__list" aria-label="Documentação do RH">
          {items.map(item => (
            <li key={item.id} className={`efetivo-doc-chip is-${statusTone(item.status)}`} title={`${item.title}: ${STATUS_LABELS[item.status] || item.status}${item.hasNoExpiry ? ' · sem vencimento' : item.expiresOn ? ` · validade ${displayDateOnly(item.expiresOn)}` : ''}`}>
              {item.typeCode}<span className="fv-sr-only">{`: ${STATUS_LABELS[item.status] || item.status}`}</span>
            </li>
          ))}
        </ul>}
    </div>
  );
}
