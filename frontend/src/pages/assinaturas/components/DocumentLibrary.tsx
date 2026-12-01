import { useEffect, useRef, useState } from 'react';
import { ListChecks } from 'lucide-react';

import type { SignatureBulkAction, SignatureBulkActionResult, SignatureDocumentCard, SignatureDocumentList } from '../../../api/assinaturas';
import { AppIcon } from '../../../components/icons/AppIcon';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { InfiniteScrollSentinel } from '../../../components/ui/InfiniteScrollSentinel';
import { DateInput } from '../../../components/ui/DateInput';
import { Alert, Button, EmptyState, Field, FilterBar, MetricCard, SearchInput, Select, Skeleton } from '../../../components/ui/ds';
import { DS_ICONS } from '../../../components/ui/ds/icons';
import { PageHeader } from '../../../layout/PageHeader';
import { DocumentBulkActions } from './DocumentBulkActions';
import { DocumentCard } from './DocumentCard';
import {
  bulkDeleteNeedsTypedConfirmation,
  bulkDocumentCount,
  bulkDocumentIds,
  bulkSelectionAfterResult,
  bulkSelectionKey,
  bulkUnselectableReason,
  focusWasLost
} from '../utils/bulkSelection';
import { signatureDocumentStatusLabels } from '../utils/documentStatus';

const BULK_DELETE_CONFIRMATION = 'EXCLUIR';

const bulkDialogCopy: Record<SignatureBulkAction, { title: (count: number) => string; description: string; confirm: string }> = {
  arquivar: {
    title: count => `Arquivar ${count} documento${count === 1 ? '' : 's'}?`,
    description: 'Os documentos sairão da lista principal, mas status, links e arquivos permanecerão inalterados.',
    confirm: 'Arquivar'
  },
  restaurar: {
    title: count => `Restaurar ${count} documento${count === 1 ? '' : 's'}?`,
    description: 'Os documentos voltarão para a lista de ativos.',
    confirm: 'Restaurar'
  },
  excluir: {
    title: count => `Excluir ${count} documento${count === 1 ? '' : 's'}?`,
    description: 'Links ativos serão invalidados imediatamente. Os arquivos serão preservados durante o prazo de retenção.',
    confirm: 'Excluir'
  }
};

function selectionSummary(cards: SignatureDocumentCard[]) {
  const titles = cards.slice(0, 3).map(card => card.title);
  const rest = cards.length - titles.length;
  return rest > 0 ? `${titles.join(', ')} e mais ${rest}` : titles.join(', ');
}

interface DocumentLibraryProps {
  data?: SignatureDocumentList;
  loading: boolean;
  error: boolean;
  loadingMore: boolean;
  loadMoreError: boolean;
  archived: boolean;
  query: string;
  status: string;
  dateFrom?: string;
  dateTo?: string;
  newSignatures?: SignatureDocumentCard[];
  onQueryChange: (value: string) => void;
  onStatusChange: (value: string) => void;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  onArchiveChange: (value: boolean) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onLoadMore: () => void;
  onNew: () => void;
  onOpen: (document: SignatureDocumentCard) => void;
  /** Sem esta função a biblioteca não oferece seleção em lote. */
  onBulkAction?: (action: SignatureBulkAction, documentIds: string[]) => Promise<SignatureBulkActionResult | null>;
  bulkPending?: boolean;
}

export function DocumentLibrary({ data, loading, error, loadingMore, loadMoreError, archived, query, status, dateFrom = '', dateTo = '', newSignatures = [], onQueryChange, onStatusChange, onDateFromChange, onDateToChange, onArchiveChange, onClearFilters, onRetry, onLoadMore, onNew, onOpen, onBulkAction, bulkPending = false }: DocumentLibraryProps) {
  const [selecting, setSelecting] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingAction, setPendingAction] = useState<SignatureBulkAction | null>(null);
  // Trocar entre ativos e arquivados encerra a seleção: as ações disponíveis mudam.
  const [selectionScope, setSelectionScope] = useState(archived);
  if (selectionScope !== archived) {
    setSelectionScope(archived);
    setSelecting(false);
    setSelectedKeys(new Set());
    setPendingAction(null);
  }
  const items = data?.items || [];
  const selectableCards = items.filter(card => !bulkUnselectableReason(card));
  // Só conta o que está visível: filtros e itens removidos saem da seleção sem estado extra.
  const selectedCards = selectableCards.filter(card => selectedKeys.has(bulkSelectionKey(card)));
  const selectedDocumentCount = bulkDocumentCount(selectedCards);
  const selectionEnabled = Boolean(onBulkAction) && !loading && !error && items.length > 0;
  const selectionActive = selecting && selectionEnabled;
  const selectButtonRef = useRef<HTMLButtonElement>(null);
  const wasSelecting = useRef(selectionActive);
  // Ao sair do modo de seleção as ações somem; o foco volta para o botão "Selecionar".
  useEffect(() => {
    if (wasSelecting.current && !selectionActive && focusWasLost()) selectButtonRef.current?.focus();
    wasSelecting.current = selectionActive;
  }, [selectionActive]);
  function toggleSelection(card: SignatureDocumentCard) {
    const key = bulkSelectionKey(card);
    setSelectedKeys(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  function exitSelection() {
    setSelecting(false);
    setSelectedKeys(new Set());
    setPendingAction(null);
  }
  async function confirmBulkAction() {
    if (!pendingAction || !onBulkAction || !selectedCards.length) return;
    const cards = selectedCards;
    const result = await onBulkAction(pendingAction, cards.flatMap(bulkDocumentIds));
    setPendingAction(null);
    if (!result) return;
    const remaining = bulkSelectionAfterResult(cards, result);
    setSelectedKeys(remaining);
    if (!remaining.size) setSelecting(false);
  }
  const renderCard = (document: SignatureDocumentCard) => (
    <DocumentCard
      key={document.id}
      document={document}
      onOpen={() => onOpen(document)}
      selection={selectionActive ? {
        selected: selectedKeys.has(bulkSelectionKey(document)),
        unavailableReason: bulkUnselectableReason(document),
        onToggle: () => toggleSelection(document)
      } : undefined}
    />
  );
  const dialogCopy = pendingAction ? bulkDialogCopy[pendingAction] : null;
  const typedDeleteConfirmation = pendingAction === 'excluir' && bulkDeleteNeedsTypedConfirmation(selectedCards);
  const documents = items.flatMap(item => item.batchDocuments || [item]);
  const filtered = Boolean(query || status || dateFrom || dateTo);
  const highlighted = archived ? [] : newSignatures;
  const highlightedIds = new Set(highlighted.map(document => document.id));
  const remaining = items.filter(document => !highlightedIds.has(document.id));
  const inProgress = remaining.filter(document => document.status !== 'CONCLUIDO');
  const recentlySigned = remaining.filter(document => document.status === 'CONCLUIDO')
    .sort((a, b) => (b.completedAt || b.createdAt).localeCompare(a.completedAt || a.createdAt));
  const formatDate = (value: string) => value.split('-').reverse().join('/');
  const selectedStatusLabel = Object.entries(signatureDocumentStatusLabels).find(([value]) => value === status)?.[1] || status;
  const selectionControl = selectionActive ? (
    <DocumentBulkActions
      archived={archived}
      documentCount={selectedDocumentCount}
      selectedCards={selectedCards.length}
      selectableCards={selectableCards.length}
      pending={bulkPending}
      onAction={setPendingAction}
      onSelectAll={() => setSelectedKeys(new Set(selectableCards.map(bulkSelectionKey)))}
      onClearSelection={() => setSelectedKeys(new Set())}
      onExit={exitSelection}
    />
  ) : selectionEnabled ? (
    <Button ref={selectButtonRef} size="sm" variant="secondary" disabled={!selectableCards.length}
      title={selectableCards.length ? undefined : 'Nenhum documento desta lista pode ser arquivado ou excluído por você.'}
      iconLeft={<AppIcon icon={ListChecks} size="sm" />} onClick={() => setSelecting(true)}>
      Selecionar
    </Button>
  ) : null;
  return (
    <section className="fv-ds assinaturas-library" aria-label="Biblioteca de documentos">
      <PageHeader
        title="Documentos"
        titleAside={selectionControl}
        description="Prepare e acompanhe suas solicitações de assinatura."
        actions={<span data-signature-new-document><Button variant="primary" iconLeft={<AppIcon icon={DS_ICONS.plus} size="sm" />} onClick={onNew}>Novo documento</Button></span>}
      />
      <div className="assinaturas-library__tabs" role="group" aria-label="Lista de documentos">
        <Button variant={archived ? 'secondary' : 'primary'} aria-pressed={!archived} onClick={() => onArchiveChange(false)} iconLeft={<AppIcon icon={DS_ICONS.fileText} size="sm" />}>Ativos</Button>
        <Button variant={archived ? 'primary' : 'secondary'} aria-pressed={archived} onClick={() => onArchiveChange(true)} iconLeft={<AppIcon icon={DS_ICONS.archive} size="sm" />}>Arquivados</Button>
      </div>
      <FilterBar
        className="assinaturas-library__filters"
        label="Busca, status e data dos documentos"
        resultsId="signature-document-results"
        search={<SearchInput value={query} onChange={onQueryChange} label="Buscar documentos" placeholder="Buscar por colaborador, e-mail, título ou arquivo" />}
        actions={
          <>
          <Field id="signature-status-filter" label="Status" optionalText={null}>
            <Select value={status} onChange={event => onStatusChange(event.target.value)}>
              <option value="">Todos</option>
              {Object.entries(signatureDocumentStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field id="signature-date-from-filter" label="Criado a partir de" optionalText={null}>
            <span className="fv-control-shell fv-control-shell--md">
              <DateInput id="signature-date-from-filter-control" className="fv-input" value={dateFrom} max={dateTo || undefined} onCommit={onDateFromChange} />
            </span>
          </Field>
          <Field id="signature-date-to-filter" label="Criado até" optionalText={null}>
            <span className="fv-control-shell fv-control-shell--md">
              <DateInput id="signature-date-to-filter-control" className="fv-input" value={dateTo} min={dateFrom || undefined} onCommit={onDateToChange} />
            </span>
          </Field>
          </>
        }
        activeFilters={[
          ...(query ? [{ id: 'query', label: `Busca: ${query}`, onRemove: () => onQueryChange('') }] : []),
          ...(status ? [{ id: 'status', label: `Status: ${selectedStatusLabel}`, onRemove: () => onStatusChange('') }] : []),
          ...(dateFrom ? [{ id: 'dateFrom', label: `Criado a partir de: ${formatDate(dateFrom)}`, onRemove: () => onDateFromChange('') }] : []),
          ...(dateTo ? [{ id: 'dateTo', label: `Criado até: ${formatDate(dateTo)}`, onRemove: () => onDateToChange('') }] : [])
        ]}
        clearPlacement="chips"
        onClear={filtered ? onClearFilters : undefined}
      />
      {!loading && !error && data ? (
        <section className="assinaturas-library__metrics" aria-label="Resumo dos documentos exibidos">
          <MetricCard label="Nesta lista" value={documents.length} description={data.nextCursor ? 'Recorte carregado' : archived ? 'Documentos arquivados' : 'Documentos ativos'} />
          <MetricCard label="Aguardando" value={documents.filter(item => item.status === 'AGUARDANDO_ASSINATURAS').length} description="Assinaturas pendentes" tone="warning" />
          <MetricCard label="Concluídos" value={documents.filter(item => item.status === 'CONCLUIDO').length} description="PDF final disponível" tone="success" />
        </section>
      ) : null}
      <div id="signature-document-results" aria-busy={loading || undefined}>
        {loading ? (
          <div className="signature-document-list"><Skeleton variant="card" label="Carregando documentos..." /></div>
        ) : error ? (
          <EmptyState variant="error" title="Não foi possível carregar os documentos." action={{ label: 'Tentar novamente', onClick: onRetry }} />
        ) : items.length ? (
          <div className="assinaturas-library__sections">
            {inProgress.length ? (
              <section aria-label={archived ? 'Documentos arquivados' : 'Documentos em andamento'}>
                <h2>{archived ? 'Documentos arquivados' : 'Documentos em andamento'}</h2>
                <div className="signature-document-list">{inProgress.map(renderCard)}</div>
              </section>
            ) : null}
            {highlighted.length ? (
              <section className="assinaturas-library__new-signatures" aria-label="Novas assinaturas">
                <h2>Novas assinaturas</h2>
                <p>Documentos com assinaturas que você ainda não abriu.</p>
                <div className="signature-document-list">{highlighted.map(renderCard)}</div>
              </section>
            ) : null}
            {recentlySigned.length ? (
              <section aria-label="Assinados recentemente">
                <h2>Assinados recentemente</h2>
                <div className="signature-document-list">{recentlySigned.map(renderCard)}</div>
              </section>
            ) : null}
          </div>
        ) : (
          <EmptyState
            variant={filtered ? 'search' : archived ? 'default' : 'create'}
            title={filtered ? 'Nenhum documento encontrado.' : archived ? 'Nenhum documento arquivado.' : 'Nenhum documento ainda.'}
            description={filtered ? 'Ajuste a busca, o status ou as datas para encontrar o documento.' : archived ? 'Os documentos arquivados aparecerão aqui.' : 'Envie um PDF para iniciar a coleta de assinaturas.'}
            action={filtered ? { label: 'Limpar filtros', onClick: onClearFilters } : archived ? undefined : { label: 'Novo documento', onClick: onNew }}
          />
        )}
      </div>
      {!loading && !error && data?.nextCursor ? (
        <div className="assinaturas-library__load-more">
          <InfiniteScrollSentinel className="assinaturas-library__sentinel" hasMore={!loadMoreError} isLoading={loadingMore} onLoadMore={onLoadMore} />
          {loadMoreError ? (
            <Alert tone="danger" action={{ label: 'Tentar novamente', onClick: onLoadMore }}>
              Não foi possível carregar mais documentos.
            </Alert>
          ) : (
            <>
              <p role="status" aria-live="polite">{loadingMore ? 'Carregando mais documentos...' : 'Há mais documentos nesta lista. Role para carregar ou use o botão abaixo.'}</p>
              <Button variant="secondary" loading={loadingMore} disabled={loadingMore} aria-controls="signature-document-results" onClick={onLoadMore}>Carregar mais documentos</Button>
            </>
          )}
        </div>
      ) : null}
      <ConfirmDialog
        appearance="design-system"
        open={Boolean(dialogCopy && selectedCards.length)}
        danger={pendingAction === 'excluir'}
        title={dialogCopy ? dialogCopy.title(selectedDocumentCount) : ''}
        description={dialogCopy?.description}
        highlight={selectedCards.length ? selectionSummary(selectedCards) : undefined}
        confirmLabel={bulkPending ? 'Processando...' : dialogCopy?.confirm || 'Confirmar'}
        confirmDisabled={bulkPending}
        confirmationText={typedDeleteConfirmation ? BULK_DELETE_CONFIRMATION : undefined}
        confirmationLabel={typedDeleteConfirmation ? `Há documentos concluídos na seleção. Digite ${BULK_DELETE_CONFIRMATION} para confirmar` : undefined}
        onConfirm={() => void confirmBulkAction()}
        onCancel={() => { if (!bulkPending) setPendingAction(null); }}
      />
    </section>
  );
}
