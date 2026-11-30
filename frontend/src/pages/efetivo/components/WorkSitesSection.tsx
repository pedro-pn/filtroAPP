import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import {
  getWorkSites,
  prepareWorkSites,
  updateWorkSite,
  WORK_SITES_QUERY_KEY,
  type WorkSiteAction,
  type WorkSiteProjectRow,
  type WorkSiteView
} from '../../../api/workSites';
import { Alert, Badge, Button, Card, EmptyState, SearchInput, Skeleton, Switch } from '../../../components/ui/ds';
import { useToast } from '../../../components/ui/ToastContext';
import { useConfirmDialog } from '../../../components/ui/useConfirmDialog';
import { useUsefulQueryContent } from '../../../observability/useUsefulContent';
import { AllocationReviewViewToggle } from './AllocationReviewShared';
import { mapUrl } from './allocationReviewPresentation';
import type { ReviewViewMode } from './allocationReviewPresentation';
import { WorkSiteFormModal, type WorkSiteFormTarget } from './WorkSiteFormModal';
import { WorkSiteReconciliationModal } from './WorkSiteReconciliationModal';
import {
  confidenceLabel,
  formatCoordinates,
  formatRadius,
  observationText,
  originLabel,
  RECONCILIATION_TITLES,
  PRECISION_LABELS,
  STATUS_LABELS
} from './workSitesPresentation';
// Cabeçalho, notas e opções da conferência: a visão Locais não carrega a grade semanal.
import './AllocationReviewBoard.css';
import './WorkSitesSection.css';

/*
 * Locais das obras (feature 043, US3): onde fica cada obra e a Sede, para comparar com a
 * localização das batidas. Sugestões vêm do orçamento do Precifica e do cadastro; quem confirma,
 * ajusta, acrescenta ou remove é o responsável pela conferência (D3).
 */

function normalize(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').trim();
}

function SiteItem({ site, busy, onAction, onEdit }: {
  site: WorkSiteView;
  busy: boolean;
  onAction: (site: WorkSiteView, action: WorkSiteAction) => void;
  onEdit: (site: WorkSiteView) => void;
}) {
  const url = mapUrl(site.latitude, site.longitude);
  const confidence = site.origin !== 'MANUAL' ? confidenceLabel(site.geocodeConfidence) : null;
  return (
    <li className={`work-site-item is-${site.status.toLowerCase()}`}>
      <div className="work-site-item__main">
        <strong className="work-site-item__label">{site.label}</strong>
        <span className="work-site-item__badges">
          <Badge tone={site.status === 'CONFIRMED' ? 'success' : site.status === 'SUGGESTED' ? 'warning' : 'neutral'}>{STATUS_LABELS[site.status]}</Badge>
          <Badge tone="neutral">{originLabel(site)}</Badge>
          {site.precision === 'REGION' ? <Badge tone="info">{PRECISION_LABELS.REGION}</Badge> : null}
        </span>
        {site.referenceAddress ? <span className="work-site-item__address">{site.referenceAddress}</span> : null}
        <span className="work-site-item__meta">
          <span>Raio {formatRadius(site.radiusM)}</span>
          <span className="work-site-item__coords">{formatCoordinates(site.latitude, site.longitude)}</span>
          {url ? <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Ver no mapa: ${site.label}`}>ver no mapa</a> : null}
        </span>
        {confidence ? <span className="work-site-item__note">Google: {confidence}</span> : null}
        {site.decidedBy?.name && site.status !== 'SUGGESTED' ? (
          <span className="work-site-item__note">{site.status === 'DISMISSED' ? 'Removido' : 'Confirmado'} por {site.decidedBy.name}</span>
        ) : null}
      </div>
      <div className="work-site-item__actions">
        {site.status === 'SUGGESTED' ? <Button size="sm" variant="primary" disabled={busy} onClick={() => onAction(site, 'CONFIRM')}>Confirmar</Button> : null}
        {site.status !== 'DISMISSED' ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => onEdit(site)}>Ajustar</Button> : null}
        {site.status !== 'DISMISSED' ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction(site, 'DISMISS')}>Remover</Button> : null}
        {site.status === 'DISMISSED' ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAction(site, 'RESTORE')}>Restaurar</Button> : null}
      </div>
    </li>
  );
}

function ProjectRow({ row, busy, onAction, onEdit, onAdd, onReconcile }: {
  row: WorkSiteProjectRow;
  busy: boolean;
  onAction: (site: WorkSiteView, action: WorkSiteAction) => void;
  onEdit: (site: WorkSiteView) => void;
  onAdd: (row: WorkSiteProjectRow) => void;
  onReconcile: (row: WorkSiteProjectRow) => void;
}) {
  const active = row.sites.filter(site => site.status !== 'DISMISSED');
  const reconciliation = row.openReconciliation;
  return (
    <article className="work-site-project" data-work-site-project={row.project.code}>
      <header className="work-site-project__header">
        <div className="work-site-project__title">
          <strong>{row.project.code} · {row.project.name}</strong>
          {row.project.clientName ? <span>{row.project.clientName}</span> : null}
        </div>
        <span className="work-site-project__badges">
          {!active.length ? <Badge tone="warning">Sem local</Badge> : null}
          {row.project.offshore ? <Badge tone="info">Offshore</Badge> : null}
          {reconciliation ? (
            <Badge tone={reconciliation.kind === 'REFINE_REGION' ? 'info' : 'warning'}>
              {reconciliation.kind === 'REFINE_REGION' ? 'Refinar local' : 'Conciliação pendente'}
            </Badge>
          ) : null}
        </span>
        {reconciliation ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => onReconcile(row)}
            aria-label={`${RECONCILIATION_TITLES[reconciliation.kind]}: resolver ${row.project.code}`}>
            Resolver
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAdd(row)}>Acrescentar local</Button>
      </header>
      {row.observations.length ? (
        <ul className="work-site-observations" aria-label={`Local observado pelo GPS em ${row.project.code}`}>
          {row.observations.map(observation => (
            <li key={observation.id}>{observationText(observation, row.sites)}</li>
          ))}
        </ul>
      ) : null}
      {row.sites.length ? (
        <ul className="work-site-list" aria-label={`Locais de ${row.project.code}`}>
          {row.sites.map(site => <SiteItem key={site.id} site={site} busy={busy} onAction={onAction} onEdit={onEdit} />)}
        </ul>
      ) : null}
    </article>
  );
}

export function WorkSitesSection({ onViewChange, pendingOnly = false, onPendingOnlyChange }: {
  onViewChange: (view: ReviewViewMode) => void;
  pendingOnly?: boolean;
  onPendingOnlyChange?: (pendingOnly: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { confirm, confirmDialog } = useConfirmDialog('design-system');
  const [search, setSearch] = useState('');
  const [showRemoved, setShowRemoved] = useState(false);
  const [formTarget, setFormTarget] = useState<WorkSiteFormTarget | null>(null);
  const [reconcileProjectId, setReconcileProjectId] = useState<string | null>(null);
  const status = showRemoved ? 'ALL' : 'ACTIVE';
  const query = useQuery({ queryKey: [WORK_SITES_QUERY_KEY, status, pendingOnly], queryFn: () => getWorkSites({ status, pendingOnly }) });
  useUsefulQueryContent('efetivo:conferencia', 'WorkSitesSection', [query]);

  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: [WORK_SITES_QUERY_KEY] }),
    queryClient.invalidateQueries({ queryKey: ['allocation-review-week'] })
  ]);
  const act = useMutation({
    mutationFn: ({ site, action }: { site: WorkSiteView; action: WorkSiteAction }) => updateWorkSite(site.id, { action }),
    onSuccess: invalidate,
    onError: (error: Error) => toast(error.message || 'Não foi possível alterar o local.', 'error')
  });
  const prepare = useMutation({
    mutationFn: prepareWorkSites,
    onSuccess: async result => {
      await invalidate();
      toast(result.created ? `${result.created} sugestão(ões) nova(s) de local.` : 'Nenhuma sugestão nova de local.', result.warnings.length ? 'info' : 'success');
    },
    onError: (error: Error) => toast(error.message || 'Não foi possível atualizar as sugestões.', 'error')
  });
  const busy = act.isPending || prepare.isPending;

  async function onAction(site: WorkSiteView, action: WorkSiteAction) {
    if (action === 'DISMISS') {
      const ok = await confirm({
        title: `Remover "${site.label}"?`,
        description: 'O local deixa de ser usado para avaliar as batidas. Ele não volta sozinho nas próximas sugestões; dá para restaurar em "Mostrar removidos".',
        confirmLabel: 'Remover local',
        danger: true
      });
      if (!ok) return;
    }
    act.mutate({ site, action });
  }

  const rows = useMemo(() => {
    const term = normalize(search);
    return (query.data?.projects || []).filter(row => !term
      || normalize(`${row.project.code} ${row.project.name} ${row.project.clientName || ''}`).includes(term));
  }, [query.data, search]);
  const data = query.data;

  return (
    <div className="efetivo-board allocation-review work-sites" data-work-sites>
      <div className="allocation-review-header">
        <AllocationReviewViewToggle view="locais" onChange={onViewChange} />
        <div className="allocation-review-header__actions">
          <Button size="sm" variant="secondary" loading={prepare.isPending} disabled={busy} onClick={() => prepare.mutate()}>Atualizar sugestões</Button>
        </div>
      </div>
      <p className="allocation-review-note">
        Onde fica cada obra e a Sede, para comparar com a localização das batidas. As sugestões vêm do orçamento do Precifica e do cadastro do projeto; confirme ou ajuste.
        {data?.lastPreparedAt ? ` Última atualização: ${new Date(data.lastPreparedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}
      </p>

      {query.isLoading ? <Skeleton variant="card" /> : null}
      {query.isError ? <EmptyState variant="error" title="Não foi possível carregar os locais." action={{ label: 'Tentar novamente', onClick: () => void query.refetch() }} /> : null}

      {data ? (
        <>
          {data.preparationWarnings.length ? (
            <Alert tone="warning" title="Avisos da última atualização">
              <ul className="work-sites__warnings">
                {data.preparationWarnings.slice(0, 5).map((item, index) => <li key={`${item.projectId}-${index}`}>{item.message}</li>)}
              </ul>
              {data.preparationWarnings.length > 5 ? <p>E mais {data.preparationWarnings.length - 5} aviso(s).</p> : null}
            </Alert>
          ) : null}

          <div className="work-sites__summary" aria-label="Resumo dos locais">
            <Badge tone="warning">{data.counts.suggested} sugerido(s)</Badge>
            <Badge tone="success">{data.counts.confirmed} confirmado(s)</Badge>
            <Badge tone="neutral">{data.counts.projectsWithoutSite} obra(s) sem local</Badge>
            {data.counts.reconciliationsOpen ? <Badge tone="warning">{data.counts.reconciliationsOpen} conciliação(ões) pendente(s)</Badge> : null}
          </div>

          <Card padding="sm" className="work-sites__card">
            <header className="work-site-project__header">
              <div className="work-site-project__title"><strong>Sede</strong><span>Base da empresa</span></div>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setFormTarget({ kind: 'create', scope: 'SEDE', title: 'Local da Sede' })}>Acrescentar local</Button>
            </header>
            {data.sede.length ? (
              <ul className="work-site-list" aria-label="Locais da Sede">
                {data.sede.map(site => <SiteItem key={site.id} site={site} busy={busy} onAction={onAction} onEdit={item => setFormTarget({ kind: 'edit', site: item, title: `Ajustar ${item.label}` })} />)}
              </ul>
            ) : <p className="allocation-review-note">Sem local da Sede. Clique em "Atualizar sugestões" ou acrescente manualmente.</p>}
          </Card>

          <div className="work-sites__toolbar">
            <SearchInput label="Buscar obra" value={search} onChange={setSearch} placeholder="Código, nome ou cliente" />
            {onPendingOnlyChange ? <Switch label="Só pendentes" checked={pendingOnly} onChange={event => onPendingOnlyChange(event.target.checked)} /> : null}
            <Switch label="Mostrar removidos" checked={showRemoved} onChange={event => setShowRemoved(event.target.checked)} />
          </div>

          {rows.length ? (
            <div className="work-sites__projects">
              {rows.map(row => (
                <ProjectRow key={row.project.id} row={row} busy={busy} onAction={onAction}
                  onEdit={site => setFormTarget({ kind: 'edit', site, title: `Ajustar ${site.label}` })}
                  onAdd={item => setFormTarget({ kind: 'create', scope: 'PROJECT', projectId: item.project.id, title: `Novo local de ${item.project.code}` })}
                  onReconcile={item => setReconcileProjectId(item.project.id)} />
              ))}
            </div>
          ) : <EmptyState title={search ? 'Nenhuma obra encontrada.' : pendingOnly ? 'Nenhuma conciliação pendente.' : 'Nenhuma obra ativa.'} />}
        </>
      ) : null}

      <WorkSiteFormModal target={formTarget} onClose={() => setFormTarget(null)} />
      <WorkSiteReconciliationModal row={rows.find(row => row.project.id === reconcileProjectId) || null} onClose={() => setReconcileProjectId(null)} />
      {confirmDialog}
    </div>
  );
}
