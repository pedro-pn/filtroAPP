import { useId, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';

import {
  getMissionGroupCostEntries,
  getProjectCostEntries,
  type ManualProjectCost,
  type ProjectOmieCostEntry,
  type ProjectStockCostEntry
} from '../../api/acompanhamentoComercial';
import { Modal } from '../ui/Modal';
import {
  Alert, Badge, Button, DataTable, EmptyState, Pagination, SearchInput, Skeleton, sortTableRows,
  type DataTableColumn, type DataTableSort, type MobileListItemContent
} from '../ui/ds';
import { acompanhamentoRefreshQueryOptions } from './acompanhamentoRefresh';
import { brl, fmtDate } from './projectDetailModel';
import './ProjectCostEntriesDialog.css';

type Source = 'omie' | 'stock' | 'manual';
type OmieView = 'suppliers' | 'titles';

interface SupplierSummary {
  key: string;
  name: string;
  legalName: string | null;
  cnpj: string | null;
  count: number;
  categories: string[];
  total: number;
}

const PAGE_SIZE = 50;

const STOCK_REASON_LABEL: Record<ProjectStockCostEntry['reason'], string> = {
  USO_EM_PROJETO: 'Saída para o projeto',
  DEVOLUCAO_OBRA: 'Devolução da obra',
  ESTORNO: 'Estorno'
};

const SOURCE_TEXT: Record<Source, { label: string; unit: [string, string]; search: string; placeholder: string }> = {
  omie: { label: 'Compras Omie', unit: ['título', 'títulos'], search: 'Buscar fornecedor, CNPJ, categoria ou documento', placeholder: 'Fornecedor, CNPJ, categoria ou NF' },
  stock: { label: 'Estoque', unit: ['movimento', 'movimentos'], search: 'Buscar item, código ou fornecedor', placeholder: 'Item, código ou fornecedor' },
  manual: { label: 'Custos manuais', unit: ['lançamento', 'lançamentos'], search: 'Buscar descrição ou observação', placeholder: 'Descrição ou observação' }
};

function normalize(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
}

function matchesTerm(term: string, values: Array<string | null | undefined>) {
  return !term || values.some(value => value && normalize(value).includes(term));
}

function formatCnpj(value: string | null) {
  if (!value || value.length !== 14) return value;
  return value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

function formatQuantity(value: number, unit: string | null) {
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ''}`;
}

function countLabel(value: number, [singular, plural]: [string, string]) {
  return `${value.toLocaleString('pt-BR')} ${value === 1 ? singular : plural}`;
}

function titleDocument(entry: ProjectOmieCostEntry) {
  const parts = [
    entry.fiscalDocument ? `NF ${entry.fiscalDocument}` : null,
    entry.document && entry.document !== entry.fiscalDocument ? `Doc. ${entry.document}` : null,
    entry.installment ? `Parcela ${entry.installment}` : null
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

const supplierKey = (entry: ProjectOmieCostEntry) => entry.supplierCode ?? `sem-codigo:${entry.supplierName}`;

/** Agrupa os títulos por fornecedor, com as categorias da maior para a menor. */
function summarizeSuppliers(entries: ProjectOmieCostEntry[]): SupplierSummary[] {
  const bySupplier = new Map<string, SupplierSummary & { categoryTotals: Map<string, number> }>();
  for (const entry of entries) {
    const key = supplierKey(entry);
    const current = bySupplier.get(key) ?? {
      key, name: entry.supplierName, legalName: entry.supplierLegalName, cnpj: entry.supplierCnpj,
      count: 0, categories: [], total: 0, categoryTotals: new Map<string, number>()
    };
    current.count += 1;
    current.total += entry.amount;
    current.categoryTotals.set(entry.category, (current.categoryTotals.get(entry.category) ?? 0) + entry.amount);
    bySupplier.set(key, current);
  }
  return [...bySupplier.values()].map(({ categoryTotals, ...supplier }) => ({
    ...supplier,
    total: Math.round(supplier.total * 100) / 100,
    categories: [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]).map(([category]) => category)
  })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'));
}

function missionColumn<T extends { projectCode?: string | null }>(isGroup: boolean): DataTableColumn<T>[] {
  return isGroup ? [{ key: 'mission', header: 'Missão', sortValue: row => row.projectCode ?? '', render: row => row.projectCode ?? '—' }] : [];
}

function missionMetadata(isGroup: boolean, projectCode: string | null | undefined) {
  return isGroup ? [{ label: 'Missão', value: projectCode ?? '—' }] : [];
}

const moneyCell = (value: number) => <strong className="acp-cost-entries__money">{brl(value)}</strong>;

/** Tabela ordenada antes de paginar, para a ordem valer em todas as páginas. */
function PagedTable<T>({ rows, columns, getRowId, ariaLabel, initialSort, emptyTitle, mobile, rowActions, resetKey }: {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  ariaLabel: string;
  initialSort: DataTableSort;
  emptyTitle: string;
  mobile: (row: T) => MobileListItemContent;
  rowActions?: (row: T) => ReactNode;
  /** Muda com a busca: volta para a primeira página sem perder a ordenação. */
  resetKey: string;
}) {
  const [sort, setSort] = useState<DataTableSort>(initialSort);
  const [pageState, setPageState] = useState({ key: resetKey, page: 1 });
  const setPage = (page: number) => setPageState({ key: resetKey, page });
  const page = pageState.key === resetKey ? pageState.page : 1;
  const sorted = useMemo(() => sortTableRows(rows, columns, sort), [rows, columns, sort]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(sorted.length / PAGE_SIZE)));
  return <DataTable<T>
    rows={sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)}
    columns={columns}
    getRowId={getRowId}
    ariaLabel={ariaLabel}
    density="compact"
    mobileBreakpoint="md"
    sort={sort}
    onSortChange={next => { setSort(next); setPage(1); }}
    rowActions={rowActions}
    emptyState={<EmptyState title={emptyTitle} />}
    mobile={{ renderItem: row => mobile(row) }}
    pagination={sorted.length > PAGE_SIZE ? <Pagination page={safePage} total={sorted.length} pageSize={PAGE_SIZE}
      onPageChange={setPage} label={`Páginas: ${ariaLabel}`} /> : undefined}
  />;
}

export default function ProjectCostEntriesDialog({ open, onClose, projectId, groupId, divisionKey, missionLabel }: {
  open: boolean;
  onClose: () => void;
  projectId?: string;
  groupId?: string;
  divisionKey: string;
  missionLabel: string;
}) {
  const descriptionId = useId();
  const searchId = useId();
  const isGroup = Boolean(groupId);
  const [source, setSource] = useState<Source>('omie');
  const [omieView, setOmieView] = useState<OmieView>('suppliers');
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['project-cost-entries', groupId ? 'group' : 'project', groupId || projectId, divisionKey],
    queryFn: () => groupId ? getMissionGroupCostEntries(groupId) : getProjectCostEntries(projectId!, divisionKey),
    enabled: open && Boolean(groupId || projectId),
    ...acompanhamentoRefreshQueryOptions
  });
  const data = query.data;
  const term = normalize(search.trim());

  const filtered = useMemo(() => {
    const titles = (data?.omie.entries ?? []).filter(entry => matchesTerm(term, [
      entry.supplierName, entry.supplierLegalName, entry.supplierCnpj, entry.supplierCode, entry.category,
      entry.document, entry.fiscalDocument, entry.projectCode
    ]));
    return {
      titles,
      suppliers: summarizeSuppliers(titles),
      stock: (data?.stock.entries ?? []).filter(entry => matchesTerm(term, [
        entry.itemName, entry.itemCode, entry.category, entry.supplier, entry.nfNumber, entry.projectCode, STOCK_REASON_LABEL[entry.reason]
      ])),
      manual: (data?.manual.entries ?? []).filter(entry => matchesTerm(term, [
        entry.description, entry.note, entry.createdBy?.name, entry.projectCode
      ]))
    };
  }, [data, term]);
  const totals = useMemo(() => ({
    suppliers: new Set((data?.omie.entries ?? []).map(supplierKey)).size,
    unnamedSuppliers: new Set((data?.omie.entries ?? []).filter(entry => !entry.supplierNamed && entry.supplierCode).map(supplierKey)).size
  }), [data]);

  const supplierColumns = useMemo<DataTableColumn<SupplierSummary>[]>(() => [
    { key: 'supplier', header: 'Fornecedor', rowHeader: true, sortValue: row => row.name, render: row => <span className="acp-cost-entries__stack">
      <strong>{row.name}</strong>
      {row.legalName || row.cnpj ? <small>{[row.legalName, formatCnpj(row.cnpj)].filter(Boolean).join(' · ')}</small> : null}
    </span> },
    { key: 'categories', header: 'Categorias', sortable: false, render: row => <span className="acp-cost-entries__muted">{row.categories.join(', ')}</span> },
    { key: 'count', header: 'Títulos', align: 'right', numeric: true, sortValue: row => row.count, render: row => row.count.toLocaleString('pt-BR') },
    { key: 'total', header: 'Total', align: 'right', numeric: true, sortValue: row => row.total, render: row => moneyCell(row.total) }
  ], []);

  const titleColumns = useMemo<DataTableColumn<ProjectOmieCostEntry>[]>(() => [
    ...missionColumn<ProjectOmieCostEntry>(isGroup),
    { key: 'issueDate', header: 'Emissão', sortValue: row => row.issueDate ?? row.dueDate ?? '', render: row => fmtDate(row.issueDate) },
    { key: 'supplier', header: 'Fornecedor', rowHeader: true, sortValue: row => row.supplierName, render: row => <span className="acp-cost-entries__stack">
      <strong>{row.supplierName}</strong>{row.supplierCnpj ? <small>{formatCnpj(row.supplierCnpj)}</small> : null}
    </span> },
    { key: 'category', header: 'Categoria', render: row => row.category },
    { key: 'document', header: 'Documento', sortValue: row => row.fiscalDocument ?? row.document ?? '', render: row => titleDocument(row) },
    { key: 'dueDate', header: 'Vencimento', sortValue: row => row.dueDate ?? '', render: row => fmtDate(row.dueDate) },
    { key: 'status', header: 'Situação', sortValue: row => row.paid ? 1 : 0, render: row => <Badge tone={row.paid ? 'success' : 'warning'}>{row.paid ? 'Pago' : 'A pagar'}</Badge> },
    { key: 'amount', header: 'Valor', align: 'right', numeric: true, sortValue: row => row.amount, render: row => moneyCell(row.amount) }
  ], [isGroup]);

  const stockColumns = useMemo<DataTableColumn<ProjectStockCostEntry>[]>(() => [
    ...missionColumn<ProjectStockCostEntry>(isGroup),
    { key: 'date', header: 'Data', sortValue: row => row.date ?? '', render: row => fmtDate(row.date) },
    { key: 'item', header: 'Item', rowHeader: true, sortValue: row => row.itemName ?? '', render: row => <span className="acp-cost-entries__stack">
      <strong>{row.itemName ?? 'Item sem nome'}</strong><small>{[row.itemCode, row.category].filter(Boolean).join(' · ')}</small>
    </span> },
    { key: 'reason', header: 'Movimento', sortValue: row => STOCK_REASON_LABEL[row.reason], render: row => STOCK_REASON_LABEL[row.reason] },
    { key: 'quantity', header: 'Quantidade', align: 'right', numeric: true, sortValue: row => row.quantity, render: row => formatQuantity(row.quantity, row.unitLabel) },
    { key: 'unitCost', header: 'Custo unitário', align: 'right', numeric: true, sortValue: row => row.unitCost, render: row => brl(row.unitCost) },
    { key: 'supplier', header: 'Fornecedor do lote', sortValue: row => row.supplier ?? '', render: row => row.supplier || row.nfNumber
      ? <span className="acp-cost-entries__stack"><span>{row.supplier ?? '—'}</span>{row.nfNumber ? <small>NF {row.nfNumber}</small> : null}</span> : '—' },
    { key: 'amount', header: 'Valor', align: 'right', numeric: true, sortValue: row => row.amount, render: row => moneyCell(row.amount) }
  ], [isGroup]);

  const manualColumns = useMemo<DataTableColumn<ManualProjectCost>[]>(() => [
    ...missionColumn<ManualProjectCost>(isGroup),
    { key: 'date', header: 'Data', sortValue: row => row.costDate ?? row.createdAt ?? '', render: row => fmtDate(row.costDate ?? row.createdAt) },
    { key: 'description', header: 'Descrição', rowHeader: true, sortValue: row => row.description, render: row => <span className="acp-cost-entries__stack">
      <strong>{row.description}</strong>{row.note ? <small>{row.note}</small> : null}
    </span> },
    { key: 'author', header: 'Lançado por', sortValue: row => row.createdBy?.name ?? '', render: row => row.createdBy?.name ?? '—' },
    { key: 'amount', header: 'Valor', align: 'right', numeric: true, sortValue: row => row.amount, render: row => moneyCell(row.amount) }
  ], [isGroup]);

  const selectSource = (next: Source) => { setSource(next); setSearch(''); };
  const sourceSummary = data ? {
    omie: { total: data.omie.total, count: data.omie.entries.length },
    stock: { total: data.stock.total, count: data.stock.entries.length },
    manual: { total: data.manual.total, count: data.manual.entries.length }
  } : null;
  const shown = source === 'omie' ? (omieView === 'suppliers' ? filtered.suppliers.length : filtered.titles.length) : filtered[source].length;
  const available = source === 'omie' ? (omieView === 'suppliers' ? totals.suppliers : sourceSummary?.omie.count ?? 0) : sourceSummary?.[source].count ?? 0;

  return <Modal
    open={open}
    onClose={onClose}
    appearance="design-system"
    title="Custos detalhados"
    size="lg"
    panelClassName="acp-cost-entries-modal"
    ariaDescribedBy={descriptionId}
    footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}
  >
    <div className="acp-cost-entries" data-acp-cost-entries>
      <p id={descriptionId} className="acp-cost-entries__context">
        {missionLabel} · Cada custo importado que entra no consumo de gastos. A mão de obra vem do ponto e é detalhada por colaborador na aba Equipe.
      </p>
      {query.isLoading ? <Skeleton variant="text" lines={8} label="Carregando custos detalhados" />
        : query.isError || !data || !sourceSummary ? <Alert tone="danger" title="Não foi possível carregar os custos detalhados"
          action={<Button size="sm" variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>Tentar novamente</Button>} />
        : <>
          <div className="acp-cost-entries__sources" role="group" aria-label="Origem do custo">
            {(Object.keys(SOURCE_TEXT) as Source[]).map(key => <button key={key} type="button" className="acp-cost-entries__source"
              aria-pressed={source === key} data-acp-cost-source={key} onClick={() => selectSource(key)}>
              <span>{SOURCE_TEXT[key].label}</span>
              <strong>{brl(sourceSummary[key].total)}</strong>
              <small>{countLabel(sourceSummary[key].count, SOURCE_TEXT[key].unit)}</small>
            </button>)}
            <div className="acp-cost-entries__total"><span>Total importado</span><strong>{brl(data.total)}</strong></div>
          </div>

          <div className="acp-cost-entries__toolbar">
            <SearchInput id={searchId} value={search} onChange={setSearch} size="sm"
              label={SOURCE_TEXT[source].search} placeholder={SOURCE_TEXT[source].placeholder}
              resultCount={term ? { shown, total: available } : undefined} />
            {source === 'omie' ? <div className="acp-cost-entries__views" role="group" aria-label="Visão das compras do Omie">
              <Button size="sm" variant={omieView === 'suppliers' ? 'primary' : 'secondary'} aria-pressed={omieView === 'suppliers'}
                onClick={() => setOmieView('suppliers')}>Por fornecedor</Button>
              <Button size="sm" variant={omieView === 'titles' ? 'primary' : 'secondary'} aria-pressed={omieView === 'titles'}
                onClick={() => setOmieView('titles')}>Por título</Button>
            </div> : null}
          </div>

          {source === 'omie' ? <>
            <p className="acp-cost-entries__note">
              Pago {brl(data.omie.paid)} · A pagar {brl(data.omie.pending)}
              {totals.unnamedSuppliers ? ` · ${countLabel(totals.unnamedSuppliers, ['fornecedor ainda sem nome sincronizado do Omie', 'fornecedores ainda sem nome sincronizado do Omie'])}` : ''}
            </p>
            {omieView === 'suppliers'
              ? <PagedTable<SupplierSummary> key="suppliers" resetKey={term} rows={filtered.suppliers} columns={supplierColumns} getRowId={row => row.key}
                ariaLabel="Fornecedores das compras do Omie" initialSort={{ key: 'total', direction: 'desc' }}
                emptyTitle={term ? 'Nenhum fornecedor encontrado' : 'Nenhuma compra do Omie neste projeto'}
                rowActions={row => <Button size="sm" variant="ghost" aria-label={`Ver títulos de ${row.name}`}
                  onClick={() => { setSearch(row.name); setOmieView('titles'); }}>Ver títulos</Button>}
                mobile={row => ({ title: row.name, value: brl(row.total), subtitle: formatCnpj(row.cnpj) ?? undefined,
                  metadata: [{ label: 'Títulos', value: row.count.toLocaleString('pt-BR') }, { label: 'Categorias', value: row.categories.join(', ') }] })} />
              : <PagedTable<ProjectOmieCostEntry> key="titles" resetKey={term} rows={filtered.titles} columns={titleColumns} getRowId={row => row.id}
                ariaLabel="Títulos de compras do Omie" initialSort={{ key: 'issueDate', direction: 'desc' }}
                emptyTitle={term ? 'Nenhum título encontrado' : 'Nenhuma compra do Omie neste projeto'}
                mobile={row => ({ title: row.supplierName, value: brl(row.amount), subtitle: row.category, metadata: [
                  ...missionMetadata(isGroup, row.projectCode),
                  { label: 'Emissão', value: fmtDate(row.issueDate) },
                  { label: 'Vencimento', value: fmtDate(row.dueDate) },
                  { label: 'Documento', value: titleDocument(row) },
                  { label: 'Situação', value: row.paid ? 'Pago' : 'A pagar' }
                ] })} />}
          </> : source === 'stock' ? <>
            {data.stock.entries.some(entry => entry.amount < 0)
              ? <p className="acp-cost-entries__note">Devoluções da obra entram com valor negativo e abatem o custo.</p> : null}
            <PagedTable<ProjectStockCostEntry> key="stock" resetKey={term} rows={filtered.stock} columns={stockColumns} getRowId={row => row.id}
              ariaLabel="Movimentos de estoque do projeto" initialSort={{ key: 'date', direction: 'desc' }}
              emptyTitle={term ? 'Nenhum movimento encontrado' : 'Nenhum químico ou filtro do estoque neste projeto'}
              mobile={row => ({ title: row.itemName ?? 'Item sem nome', value: brl(row.amount), subtitle: STOCK_REASON_LABEL[row.reason], metadata: [
                ...missionMetadata(isGroup, row.projectCode),
                { label: 'Data', value: fmtDate(row.date) },
                { label: 'Quantidade', value: formatQuantity(row.quantity, row.unitLabel) },
                { label: 'Custo unitário', value: brl(row.unitCost) },
                { label: 'Fornecedor do lote', value: [row.supplier, row.nfNumber ? `NF ${row.nfNumber}` : null].filter(Boolean).join(' · ') || '—' }
              ] })} />
          </> : <PagedTable<ManualProjectCost> key="manual" resetKey={term} rows={filtered.manual} columns={manualColumns} getRowId={row => row.id}
            ariaLabel="Custos manuais do projeto" initialSort={{ key: 'date', direction: 'desc' }}
            emptyTitle={term ? 'Nenhum custo manual encontrado' : 'Nenhum custo manual lançado'}
            mobile={row => ({ title: row.description, value: brl(row.amount), subtitle: row.note ?? undefined, metadata: [
              ...missionMetadata(isGroup, row.projectCode),
              { label: 'Data', value: fmtDate(row.costDate ?? row.createdAt) },
              { label: 'Lançado por', value: row.createdBy?.name ?? '—' }
            ] })} />}
        </>}
    </div>
  </Modal>;
}
