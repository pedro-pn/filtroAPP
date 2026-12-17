import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createClientReportReview,
  createReport,
  createServiceOnlyReports,
  deleteReport as deleteReportApi,
  closePendingReportService,
  deleteReportService,
  fetchReportCounts,
  getReportAudit,
  getReport,
  listReports,
  listReportsPage,
  replaceManualReportPdf,
  setServiceReportClientRelease,
  uploadPhysicalSignedReport,
  requestReportSignature,
  regenerateReport,
  updateManualReportData,
  updateReport,
  updateReportSequence,
  updateReportStatus,
  uploadManualReport,
  type ManualReportPdfReplacePayload,
  type ManualReportOperationalData,
  type ManualReportUploadPayload,
  type PaginatedReports,
  type ReportCountQuery,
  type ReportFilters,
  type ReportPagination,
  type ReportPageFilters
} from '../api/reports';
import { useAuth } from '../auth/AuthContext';
import type { ReportPayload, ReportStatus, ReportSummary, ServiceOnlyReportPayload } from '../types/domain';
import { matchesSearch, reportSearchParts } from '../utils/search';
import { queryKeys } from './queryKeys';
import { regenerateSelectedReports } from '../utils/reportRegeneration';
import { useDebouncedValue } from './useDebouncedValue';
import { loadedReportGroups, refreshAccumulatedReportPages } from '../utils/accumulatedReportRefresh';

interface LoadMoreReportGroupOptions {
  projectId: string;
  reportType: string;
  loadedCount: number;
  pageSize?: number;
  sortDirection?: 'asc' | 'desc';
}

interface EnsureReportGroupOptions extends Omit<LoadMoreReportGroupOptions, 'loadedCount'> {
  force?: boolean;
}

interface ReportPageQueryOptions {
  refetchInterval?: number | false;
}

interface ReportGroupTotalEntry {
  reportType: string;
  total: number;
}

interface AccumulatedReportsSnapshot {
  version: 2;
  savedAt: number;
  page: number;
  items: ReportSummary[];
  groupLoadedCounts: Record<string, number>;
  groupTotals: Record<string, number>;
}

const ACCUMULATED_REPORTS_STORAGE_VERSION = 2;
const ACCUMULATED_REPORTS_STORAGE_TTL_MS = 30 * 60 * 1000;
const accumulatedReportsSnapshots = new Map<string, AccumulatedReportsSnapshot>();
const ACOMPANHAMENTO_REPORT_QUERY_KEYS = [
  ['ponto-colaboradores'],
  ['project-cards'],
  ['commercial-dashboard'],
  ['project-detail'],
  ['project-progress']
] as const;

// Hooks montados de useAccumulatedReportsPage assinam aqui para re-sincronizar seus
// itens quando uma mutação altera o snapshot (ex.: aprovar um relatório direto da lista,
// sem abrir o card). Sem isso, o storage muda mas o estado React vivo fica defasado.
const accumulatedReportsListeners = new Set<() => void>();

function notifyAccumulatedReportsListeners() {
  accumulatedReportsListeners.forEach(listener => {
    try {
      listener();
    } catch {
      // Um listener com falha não deve impedir os demais de sincronizar.
    }
  });
}

function accumulatedReportsStorageKey(filtersKey: string, userId?: string | null) {
  return `accumulated-reports:${userId || 'anonymous'}:${encodeURIComponent(filtersKey)}`;
}

function readAccumulatedReportsSnapshot(storageKey: string): AccumulatedReportsSnapshot | null {
  const memorySnapshot = accumulatedReportsSnapshots.get(storageKey);
  if (memorySnapshot && Date.now() - memorySnapshot.savedAt <= ACCUMULATED_REPORTS_STORAGE_TTL_MS) {
    return memorySnapshot;
  }
  if (memorySnapshot) {
    accumulatedReportsSnapshots.delete(storageKey);
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AccumulatedReportsSnapshot>;
    if (
      parsed.version !== ACCUMULATED_REPORTS_STORAGE_VERSION
      || !Array.isArray(parsed.items)
      || typeof parsed.page !== 'number'
      || Date.now() - Number(parsed.savedAt || 0) > ACCUMULATED_REPORTS_STORAGE_TTL_MS
    ) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    const snapshot: AccumulatedReportsSnapshot = {
      version: ACCUMULATED_REPORTS_STORAGE_VERSION,
      savedAt: Number(parsed.savedAt),
      page: Math.max(1, Math.floor(parsed.page)),
      items: parsed.items,
      groupLoadedCounts: parsed.groupLoadedCounts && typeof parsed.groupLoadedCounts === 'object' ? parsed.groupLoadedCounts : {},
      groupTotals: parsed.groupTotals && typeof parsed.groupTotals === 'object' ? parsed.groupTotals : {}
    };
    accumulatedReportsSnapshots.set(storageKey, snapshot);
    return snapshot;
  } catch {
    return null;
  }
}

function writeAccumulatedReportsSnapshot(storageKey: string, snapshot: Omit<AccumulatedReportsSnapshot, 'version' | 'savedAt'>) {
  const nextSnapshot: AccumulatedReportsSnapshot = {
    version: ACCUMULATED_REPORTS_STORAGE_VERSION,
    savedAt: Date.now(),
    ...snapshot
  };
  accumulatedReportsSnapshots.set(storageKey, nextSnapshot);
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(nextSnapshot));
  } catch {
    // Ignore storage quota/private mode failures; the in-memory accumulated state still works.
  }
}

function clearAccumulatedReportsSnapshots(userId?: string | null) {
  const prefix = `accumulated-reports:${userId || 'anonymous'}:`;
  Array.from(accumulatedReportsSnapshots.keys())
    .filter(key => key.startsWith(prefix))
    .forEach(key => accumulatedReportsSnapshots.delete(key));
  if (typeof window !== 'undefined') {
    try {
      Object.keys(window.sessionStorage)
        .filter(key => key.startsWith(prefix))
        .forEach(key => window.sessionStorage.removeItem(key));
    } catch {
      // If storage is unavailable, there is nothing to clear.
    }
  }
  notifyAccumulatedReportsListeners();
}

function accumulatedReportsSnapshotKeys(userId?: string | null) {
  const prefix = `accumulated-reports:${userId || 'anonymous'}:`;
  const keys = new Set(Array.from(accumulatedReportsSnapshots.keys()).filter(key => key.startsWith(prefix)));
  if (typeof window !== 'undefined') {
    try {
      Object.keys(window.sessionStorage)
        .filter(key => key.startsWith(prefix))
        .forEach(key => keys.add(key));
    } catch {
      // If storage cannot be inspected, use the in-memory snapshots only.
    }
  }
  return Array.from(keys);
}

function filtersFromAccumulatedReportsStorageKey(storageKey: string, userId?: string | null): Omit<ReportPageFilters, 'page'> | null {
  const prefix = `accumulated-reports:${userId || 'anonymous'}:`;
  if (!storageKey.startsWith(prefix)) return null;
  try {
    return JSON.parse(decodeURIComponent(storageKey.slice(prefix.length))) as Omit<ReportPageFilters, 'page'>;
  } catch {
    return null;
  }
}

function reportMatchesSearch(report: ReportSummary, term?: string) {
  return matchesSearch(reportSearchParts(report), term || '');
}

function hasActiveClientRejection(report: ReportSummary) {
  const special = report.specialConditions || {};
  return Boolean(special.__clientRejectedAt && !special.__clientRejectionResolvedAt);
}

function reportMatchesAccumulatedReportsFilters(
  report: ReportSummary,
  filters: Omit<ReportPageFilters, 'page'>,
  userId?: string | null
) {
  if (report.deletedAt) return false;
  if (filters.status && report.status !== filters.status) return false;
  if (filters.statuses?.length && !filters.statuses.includes(report.status)) return false;
  if (filters.reviewQueue && !(['PENDING', 'RETURNED'].includes(report.status) || (report.status !== 'SIGNED' && hasActiveClientRejection(report)))) return false;
  if (filters.projectActive !== undefined && report.project?.isActive !== filters.projectActive) return false;
  if (filters.projectId && report.projectId !== filters.projectId) return false;
  if (filters.reportDateFrom && report.reportDate.slice(0, 10) < filters.reportDateFrom) return false;
  if (filters.reportType && report.reportType !== filters.reportType) return false;
  if (filters.createdByUserId && report.createdByUserId !== filters.createdByUserId) return false;
  if (filters.createdBy && report.createdByUserId !== filters.createdBy) return false;
  if (filters.mine && report.createdByUserId !== userId) return false;
  if (!reportMatchesSearch(report, filters.search)) return false;
  return true;
}

function adjustGroupTotal(totals: Record<string, number>, key: string, delta: number) {
  if (totals[key] === undefined) return;
  totals[key] = Math.max(0, totals[key] + delta);
}

function updateAccumulatedReportsSnapshots(report: ReportSummary, userId?: string | null) {
  accumulatedReportsSnapshotKeys(userId).forEach(storageKey => {
    const snapshot = readAccumulatedReportsSnapshot(storageKey);
    const filters = filtersFromAccumulatedReportsStorageKey(storageKey, userId);
    if (!snapshot || !filters) return;
    const existing = snapshot.items.find(item => item.id === report.id);
    if (!existing) return;

    const groupTotals = { ...snapshot.groupTotals };
    const oldGroupKey = `${existing.projectId}-${existing.reportType}`;
    const nextGroupKey = `${report.projectId}-${report.reportType}`;
    const keepReport = reportMatchesAccumulatedReportsFilters(report, filters, userId);
    const items = keepReport
      ? snapshot.items.map(item => item.id === report.id ? report : item)
      : snapshot.items.filter(item => item.id !== report.id);

    if (!keepReport) {
      adjustGroupTotal(groupTotals, oldGroupKey, -1);
    } else if (oldGroupKey !== nextGroupKey) {
      adjustGroupTotal(groupTotals, oldGroupKey, -1);
      adjustGroupTotal(groupTotals, nextGroupKey, 1);
    }

    writeAccumulatedReportsSnapshot(storageKey, {
      page: snapshot.page,
      items,
      groupLoadedCounts: snapshot.groupLoadedCounts,
      groupTotals
    });
  });
  notifyAccumulatedReportsListeners();
}

export function useReports(filters?: ReportFilters) {
  const { user } = useAuth();
  return useQuery({
    queryKey: queryKeys.reports(filters, user?.id),
    queryFn: ({ signal }) => listReports(filters, signal),
    placeholderData: undefined
  });
}

export function useReportsPage(filters: ReportPageFilters, enabled = true, options: ReportPageQueryOptions = {}) {
  const { user } = useAuth();
  return useQuery({
    queryKey: queryKeys.reportPage(filters, user?.id),
    queryFn: ({ signal }) => listReportsPage(filters, signal),
    placeholderData: undefined,
    enabled,
    ...options
  });
}

// P7 — busca vários totais de badges em uma única requisição. A queryKey vive sob `['reports', ...]`,
// então as mutações que já chamam `invalidateQueries(['reports'])` revalidam os contadores de graça.
export function useReportCounts(queries: ReportCountQuery[], enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: queryKeys.reportCounts(queries, user?.id),
    queryFn: () => fetchReportCounts(queries),
    enabled
  });
}

// O endpoint limita cada lote a oito filtros. Superfícies que precisam de uma
// contagem por entidade dividem a carga sem alterar a ordem dos resultados.
export function useBatchedReportCounts(queries: ReportCountQuery[], enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...queryKeys.reportCounts(queries, user?.id), 'batched'],
    queryFn: async () => {
      const batches = Array.from(
        { length: Math.ceil(queries.length / 8) },
        (_, index) => queries.slice(index * 8, index * 8 + 8)
      );
      const totals = await Promise.all(batches.map(batch => fetchReportCounts(batch)));
      return totals.flat();
    },
    enabled: enabled && queries.length > 0
  });
}

export function hasMoreReportProjects(
  pagination: ReportPagination | undefined,
  loadedProjectCount: number,
  projectTotal?: number
) {
  if (!pagination || pagination.page >= pagination.totalPages) return false;
  if (projectTotal === undefined) return true;
  return loadedProjectCount < projectTotal;
}

export function isFirstReportPageAlreadyCovered(
  currentItems: Pick<ReportSummary, 'id'>[],
  pageItems: Pick<ReportSummary, 'id'>[],
  page: number
) {
  return page <= 1
    && pageItems.length > 0
    && currentItems.length > pageItems.length
    && pageItems.every(report => currentItems.some(current => current.id === report.id));
}

export function mergeCoveredFirstReportPage<T extends { id: string }>(
  currentItems: T[],
  pageItems: T[],
  page: number
) {
  if (!isFirstReportPageAlreadyCovered(currentItems, pageItems, page)) return null;
  return mergeReportItemsById(currentItems, pageItems);
}

export function mergeReportItemsById<T extends { id: string }>(
  currentItems: T[],
  pageItems: T[]
) {
  const pageItemsById = new Map(pageItems.map(report => [report.id, report]));
  const seen = new Set(currentItems.map(report => report.id));
  const next = currentItems.map(report => pageItemsById.get(report.id) || report);
  pageItems.forEach(report => {
    if (!seen.has(report.id)) {
      seen.add(report.id);
      next.push(report);
    }
  });
  return next;
}

export function useAccumulatedReportsPage(
  filters: Omit<ReportPageFilters, 'page'>,
  enabled = true,
  options: ReportPageQueryOptions = {}
) {
  const { user } = useAuth();
  const search = filters.search?.trim() || '';
  const debouncedSearch = useDebouncedValue(search, 200);
  const isDebouncing = search !== debouncedSearch;
  const filtersKey = useMemo(() => JSON.stringify(filters), [filters]);
  const storageUserId = user?.id || user?.username || null;
  const storageKey = useMemo(() => accumulatedReportsStorageKey(filtersKey, storageUserId), [filtersKey, storageUserId]);
  const initialSnapshot = useMemo(() => readAccumulatedReportsSnapshot(storageKey), [storageKey]);
  const [page, setPage] = useState(() => initialSnapshot?.page || 1);
  const [items, setItems] = useState<ReportSummary[]>(() => initialSnapshot?.items || []);
  const itemsRef = useRef<ReportSummary[]>(initialSnapshot?.items || []);
  const groupLoadedCountsRef = useRef<Record<string, number>>(initialSnapshot?.groupLoadedCounts || {});
  const [groupLoadingKeys, setGroupLoadingKeys] = useState<string[]>([]);
  const [groupErrorKeys, setGroupErrorKeys] = useState<string[]>([]);
  const [groupTotals, setGroupTotals] = useState<Record<string, number>>(() => initialSnapshot?.groupTotals || {});
  const [activeFiltersKey, setActiveFiltersKey] = useState(storageKey);
  const activeStorageKeyRef = useRef(storageKey);
  const skipNextSnapshotWriteRef = useRef(false);
  const isCurrentScope = activeFiltersKey === storageKey;
  const effectivePage = isCurrentScope ? page : initialSnapshot?.page || 1;
  const query = useQuery({
    queryKey: ['reports', 'accumulated', { ...filters, page: effectivePage }, { userId: user?.id || 'anonymous' }],
    queryFn: ({ signal }) => refreshAccumulatedReportPages(
      filters,
      effectivePage,
      () => loadedReportGroups(itemsRef.current, groupLoadedCountsRef.current),
      listReportsPage,
      signal
    ),
    enabled: enabled && !isDebouncing,
    ...options
  });
  const requestScope = useMemo(() => ({ storageKey, enabled, controllers: new Map<string, AbortController>(), active: false }), [storageKey, enabled]);
  useLayoutEffect(() => {
    requestScope.active = enabled;
    setGroupLoadingKeys([]);
    setGroupErrorKeys([]);
    return () => {
      requestScope.active = false;
      requestScope.controllers.forEach(controller => controller.abort());
      requestScope.controllers.clear();
    };
  }, [requestScope, enabled]);
  const visibleItems = useMemo(() => isCurrentScope ? items : initialSnapshot?.items || [], [isCurrentScope, items, initialSnapshot]);
  const pagination = query.data?.pagination;
  const loadedProjectCount = useMemo(
    () => new Set(visibleItems.map(report => report.projectId).filter(Boolean)).size,
    [visibleItems]
  );
  const projectTotal = query.data?.meta?.projectTotal;
  const hasMoreProjects = hasMoreReportProjects(pagination, loadedProjectCount, projectTotal);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (activeFiltersKey === storageKey) return;
    const snapshot = readAccumulatedReportsSnapshot(storageKey);
    activeStorageKeyRef.current = storageKey;
    skipNextSnapshotWriteRef.current = true;
    setActiveFiltersKey(storageKey);
    setPage(snapshot?.page || 1);
    itemsRef.current = snapshot?.items || [];
    groupLoadedCountsRef.current = snapshot?.groupLoadedCounts || {};
    setItems(snapshot?.items || []);
    setGroupTotals(snapshot?.groupTotals || {});
    setGroupLoadingKeys([]);
    setGroupErrorKeys([]);
  }, [activeFiltersKey, filtersKey, storageKey]);

  useEffect(() => {
    if (!enabled || isDebouncing || activeFiltersKey !== storageKey) return;
    if (skipNextSnapshotWriteRef.current) {
      skipNextSnapshotWriteRef.current = false;
      return;
    }
    writeAccumulatedReportsSnapshot(storageKey, {
      page,
      items,
      groupLoadedCounts: groupLoadedCountsRef.current,
      groupTotals
    });
  }, [activeFiltersKey, enabled, isDebouncing, groupTotals, items, page, storageKey]);

  // Re-sincroniza a lista visível quando uma mutação altera o snapshot (aprovar/devolver/
  // assinar/excluir direto da lista). O snapshot já foi atualizado pela mutação; aqui só
  // refletimos essa verdade no estado React deste hook montado.
  useEffect(() => {
    const syncFromSnapshot = () => {
      const snapshot = readAccumulatedReportsSnapshot(activeStorageKeyRef.current);
      // Ao invalidar o storage, mantém a janela visível até a consulta renová-la.
      if (!snapshot) return;
      const nextItems = snapshot?.items || [];
      itemsRef.current = nextItems;
      setItems(nextItems);
      setGroupTotals(snapshot?.groupTotals || {});
      if (snapshot) setPage(snapshot.page);
    };
    accumulatedReportsListeners.add(syncFromSnapshot);
    return () => {
      accumulatedReportsListeners.delete(syncFromSnapshot);
    };
  }, []);

  useEffect(() => {
    const data = query.data;
    if (!data || query.isPlaceholderData || !enabled || isDebouncing || activeFiltersKey !== storageKey) return;
    const groups = data.groups;
    if (groups) {
      setGroupTotals(() => {
        const next: Record<string, number> = {};
        groups.forEach(group => {
          next[`${group.projectId}-${group.reportType}`] = group.total;
        });
        return next;
      });
    }
    itemsRef.current = data.items;
    setItems(data.items);
    if (page > data.pagination.totalPages) setPage(Math.max(1, data.pagination.totalPages));
  }, [activeFiltersKey, enabled, isDebouncing, storageKey, page, query.data, query.isPlaceholderData]);

  function loadMore() {
    if (!isCurrentScope || isDebouncing || query.isFetching || !pagination || pagination.page >= pagination.totalPages) return;
    setPage(current => Math.min(pagination.totalPages, current + 1));
  }

  function groupKey(projectId: string, reportType: string) {
    return `${projectId}-${reportType}`;
  }

  function groupPageKey(projectId: string, reportType: string, pageSize: number, sortDirection?: 'asc' | 'desc') {
    return `${projectId}-${reportType}-${pageSize}-${sortDirection || 'asc'}`;
  }

  async function fetchGroupPage({
    projectId,
    reportType,
    page,
    pageSize,
    sortDirection
  }: {
    projectId: string;
    reportType: string;
    page: number;
    pageSize: number;
    sortDirection?: 'asc' | 'desc';
  }) {
    const loadingKey = groupKey(projectId, reportType);
    const pageKey = groupPageKey(projectId, reportType, pageSize, sortDirection);
    const requestKey = `${pageKey}-${page}`;
    if (!requestScope.active || !isCurrentScope || isDebouncing || requestScope.controllers.has(requestKey)) return null;
    const controller = new AbortController();
    requestScope.controllers.set(requestKey, controller);
    const isCurrentRequest = () => requestScope.active && !controller.signal.aborted;

    setGroupLoadingKeys(current => current.includes(loadingKey) ? current : [...current, loadingKey]);
    setGroupErrorKeys(current => current.filter(key => key !== loadingKey));
    try {
      const data = await listReportsPage({
        ...filters,
        projectId,
        reportType,
        reportSort: sortDirection || 'asc',
        page,
        pageSize
      }, controller.signal);
      if (!isCurrentRequest()) return null;
      groupLoadedCountsRef.current[pageKey] = Math.max(
        groupLoadedCountsRef.current[pageKey] || 0,
        Math.min(data.pagination.total, ((page - 1) * pageSize) + data.items.length)
      );
      setGroupTotals(current => {
        const next = { ...current, [loadingKey]: data.pagination.total };
        data.groups?.forEach(group => {
          next[groupKey(group.projectId, group.reportType)] = group.total;
        });
        return next;
      });
      setItems(current => {
        const next = mergeReportItemsById(current, data.items);
        itemsRef.current = next;
        return next;
      });
      return data;
    } catch {
      if (!isCurrentRequest()) return null;
      setGroupErrorKeys(current => current.includes(loadingKey) ? current : [...current, loadingKey]);
      return null;
    } finally {
      if (requestScope.controllers.get(requestKey) === controller) requestScope.controllers.delete(requestKey);
      if (isCurrentRequest()) {
        const groupStillLoading = Array.from(requestScope.controllers.keys()).some(key => key.startsWith(`${loadingKey}-`));
        if (!groupStillLoading) setGroupLoadingKeys(current => current.filter(key => key !== loadingKey));
      }
    }
  }

  async function ensureGroupPage({ projectId, reportType, pageSize, sortDirection, force }: EnsureReportGroupOptions) {
    const groupPageSize = pageSize || 10;
    const pageKey = groupPageKey(projectId, reportType, groupPageSize, sortDirection);
    const knownTotal = groupTotals[groupKey(projectId, reportType)];
    const expectedCount = knownTotal === undefined ? groupPageSize : Math.min(knownTotal, groupPageSize);
    if (!force && (groupLoadedCountsRef.current[pageKey] || 0) >= expectedCount) return;
    await fetchGroupPage({ projectId, reportType, page: 1, pageSize: groupPageSize, sortDirection });
  }

  async function loadMoreGroup({ projectId, reportType, pageSize, sortDirection }: LoadMoreReportGroupOptions) {
    const groupKey = `${projectId}-${reportType}`;
    const knownTotal = groupTotals[groupKey];

    const groupPageSize = pageSize || 10;
    const loadedWindow = groupLoadedCountsRef.current[groupPageKey(projectId, reportType, groupPageSize, sortDirection)] || 0;
    if (knownTotal !== undefined && loadedWindow >= knownTotal) return;

    const nextGroupPage = Math.floor(loadedWindow / groupPageSize) + 1;
    const data = await fetchGroupPage({ projectId, reportType, page: nextGroupPage, pageSize: groupPageSize, sortDirection });
    return !!data;
  }

  function hasMoreGroup(projectId: string, reportType: string, loadedCount: number) {
    const groupKey = `${projectId}-${reportType}`;
    const knownTotal = groupTotals[groupKey];
    if (knownTotal !== undefined) return loadedCount < knownTotal;
    return false;
  }

  function isGroupPageReady(projectId: string, reportType: string, pageSize = 10, sortDirection?: 'asc' | 'desc') {
    const knownTotal = groupTotals[groupKey(projectId, reportType)];
    const expectedCount = knownTotal === undefined ? pageSize : Math.min(knownTotal, pageSize);
    return (groupLoadedCountsRef.current[groupPageKey(projectId, reportType, pageSize, sortDirection)] || 0) >= expectedCount;
  }

  function groupLoadedCount(projectId: string, reportType: string, pageSize = 10, sortDirection?: 'asc' | 'desc') {
    return groupLoadedCountsRef.current[groupPageKey(projectId, reportType, pageSize, sortDirection)] || 0;
  }

  function isGroupLoading(projectId: string, reportType: string) {
    return groupLoadingKeys.includes(`${projectId}-${reportType}`);
  }

  function isGroupError(projectId: string, reportType: string) {
    return groupErrorKeys.includes(`${projectId}-${reportType}`);
  }

  function groupTotal(projectId: string, reportType: string) {
    return groupTotals[`${projectId}-${reportType}`];
  }

  function projectTypeTotals(projectId: string): ReportGroupTotalEntry[] {
    const prefix = `${projectId}-`;
    return Object.entries(groupTotals)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, total]) => ({ reportType: key.slice(prefix.length), total }))
      .sort((a, b) => a.reportType.localeCompare(b.reportType));
  }

  return {
    ...query,
    items: visibleItems,
    pagination,
    hasMore: isCurrentScope && !isDebouncing && hasMoreProjects,
    loadMore,
    loadMoreGroup,
    ensureGroupPage,
    hasMoreGroup,
    isGroupPageReady,
    groupLoadedCount,
    isGroupLoading,
    isGroupError,
    groupTotal,
    projectTypeTotals,
    isSearching: enabled && (isDebouncing || query.isFetching),
    isLoadingInitial: enabled && (isDebouncing || query.isLoading) && visibleItems.length === 0,
    isLoadingMore: query.isFetching && visibleItems.length > 0
  };
}

export function useReport(reportId: string, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['report', reportId],
    queryFn: () => getReport(reportId),
    enabled: enabled && !!reportId,
    refetchInterval: user?.role === 'CLIENT' ? 15_000 : false
  });
}

function isPaginatedReports(value: ReportSummary[] | PaginatedReports | undefined): value is PaginatedReports {
  return !!value && !Array.isArray(value) && Array.isArray(value.items) && !!value.pagination;
}

function updateReportCaches(
  queryClient: ReturnType<typeof useQueryClient>,
  report: ReportSummary
) {
  queryClient.setQueryData(['report', report.id], report);
  queryClient.setQueriesData<ReportSummary[] | PaginatedReports>({ queryKey: ['reports'] }, current => {
    const list = Array.isArray(current) ? current : isPaginatedReports(current) ? current.items : undefined;
    if (!list?.length) return current;
    let found = false;
    const nextItems = list.map(item => {
      if (item.id !== report.id) return item;
      found = true;
      return report;
    });
    if (!found) return current;
    if (Array.isArray(current)) return nextItems;
    if (!isPaginatedReports(current)) return current;
    return { ...current, items: nextItems };
  });
}

function removeReportFromCaches(
  queryClient: ReturnType<typeof useQueryClient>,
  reportId: string
) {
  queryClient.removeQueries({ queryKey: ['report', reportId] });
  queryClient.setQueriesData<ReportSummary[] | PaginatedReports>({ queryKey: ['reports'] }, current => {
    const list = Array.isArray(current) ? current : isPaginatedReports(current) ? current.items : undefined;
    if (!list?.length) return current;
    const nextItems = list.filter(report => report.id !== reportId);
    if (nextItems.length === list.length) return current;
    if (Array.isArray(current)) return nextItems;
    if (!isPaginatedReports(current)) return current;
    const total = Math.max(0, current.pagination.total - 1);
    return {
      ...current,
      items: nextItems,
      pagination: {
        ...current.pagination,
        total,
        totalPages: Math.max(1, Math.ceil(total / current.pagination.pageSize))
      }
    };
  });
}

function invalidateAcompanhamentoReportCaches(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ['projectStats'] });
  queryClient.invalidateQueries({ queryKey: ['mission-weekly-targets'] });
  ACOMPANHAMENTO_REPORT_QUERY_KEYS.forEach(queryKey => {
    queryClient.invalidateQueries({ queryKey });
  });
}

export function useReportAudit(reportId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.reportAudit(reportId),
    queryFn: () => getReportAudit(reportId),
    enabled: enabled && !!reportId
  });
}

export function useReportMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const reportStorageUserId = user?.id || user?.username || null;
  const clearAccumulatedReportsCache = () => clearAccumulatedReportsSnapshots(reportStorageUserId);
  const updateAccumulatedReportsCache = (report: ReportSummary) => updateAccumulatedReportsSnapshots(report, reportStorageUserId);
  const regenerateMutation = useMutation({
    mutationFn: ({ ids, onProgress }: { ids: string[]; onProgress?: (completed: number, total: number) => void }) =>
      regenerateSelectedReports(ids, regenerateReport, onProgress),
    onSuccess: result => {
      if (!result.savedIds.length) return;
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      result.savedIds.forEach(id => {
        queryClient.invalidateQueries({ queryKey: ['report', id] });
        queryClient.invalidateQueries({ queryKey: queryKeys.reportAudit(id) });
      });
    }
  });
  const createMutation = useMutation({
    mutationFn: (payload: ReportPayload) => createReport(payload),
    onSuccess: async report => {
      clearAccumulatedReportsCache();
      queryClient.setQueryData(['report', report.id], report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      invalidateAcompanhamentoReportCaches(queryClient);
      await queryClient.invalidateQueries({ queryKey: queryKeys.drafts(user?.id), refetchType: 'all' });
    }
  });

  const createServiceOnlyMutation = useMutation({
    mutationFn: (payload: ServiceOnlyReportPayload) => createServiceOnlyReports(payload),
    onSuccess: async reports => {
      clearAccumulatedReportsCache();
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      reports.forEach(report => queryClient.invalidateQueries({ queryKey: ['report', report.id] }));
      invalidateAcompanhamentoReportCaches(queryClient);
      await queryClient.invalidateQueries({ queryKey: queryKeys.drafts(user?.id), refetchType: 'all' });
    }
  });

  const uploadManualReportMutation = useMutation({
    mutationFn: (payload: ManualReportUploadPayload) => uploadManualReport(payload),
    onSuccess: report => {
      clearAccumulatedReportsCache();
      queryClient.setQueryData(['report', report.id], report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      invalidateAcompanhamentoReportCaches(queryClient);
    }
  });

  const replaceManualReportPdfMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ManualReportPdfReplacePayload }) =>
      replaceManualReportPdf(id, payload),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.reportAudit(report.id) });
    }
  });

  const clientReleaseMutation = useMutation({
    mutationFn: ({ id, release }: { id: string; release: boolean }) => setServiceReportClientRelease(id, release),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.reportAudit(report.id) });
    }
  });

  const physicalSignatureMutation = useMutation({
    mutationFn: ({ id, fileName, pdfDataUrl }: { id: string; fileName: string; pdfDataUrl: string }) =>
      uploadPhysicalSignedReport(id, { fileName, pdfDataUrl }),
    onSuccess: ({ report }) => {
      clearAccumulatedReportsCache();
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.reportAudit(report.id) });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      invalidateAcompanhamentoReportCaches(queryClient);
    }
  });

  const updateManualReportDataMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ManualReportOperationalData }) =>
      updateManualReportData(id, payload),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      invalidateAcompanhamentoReportCaches(queryClient);
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Omit<ReportPayload, 'createdByUserId' | 'status'> }) =>
      updateReport(id, payload),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
      invalidateAcompanhamentoReportCaches(queryClient);
    }
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { status: ReportStatus; reviewNotes?: string | null; acceptOvertime?: boolean } }) =>
      updateReportStatus(id, payload),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
    }
  });

  const updateSequenceMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { sequenceNumber: number } }) =>
      updateReportSequence(id, payload),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
    }
  });

  const requestSignatureMutation = useMutation({
    mutationFn: ({
      id,
      comment,
      signerName,
      signatureImageDataUrl,
      privacyNoticeAccepted,
      privacyNoticeVersion
    }: {
      id: string;
      comment?: string | null;
      signerName: string;
      signatureImageDataUrl: string;
      privacyNoticeAccepted: true;
      privacyNoticeVersion: string;
    }) =>
      requestReportSignature(id, { comment, signerName, signatureImageDataUrl, privacyNoticeAccepted, privacyNoticeVersion }),
    onSuccess: data => {
      updateAccumulatedReportsCache(data.report);
      updateReportCaches(queryClient, data.report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', data.report.id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.reportAudit(data.report.id) });
    }
  });

  const clientReviewMutation = useMutation({
    mutationFn: ({
      id,
      payload
    }: {
      id: string;
      payload: { action: 'APPROVED' | 'REJECTED'; comment?: string | null };
    }) => createClientReportReview(id, payload),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
    }
  });

  const deleteReport = useMutation({
    mutationFn: (id: string) => deleteReportApi(id),
    onSuccess: (_data, reportId) => {
      clearAccumulatedReportsCache();
      removeReportFromCaches(queryClient, reportId);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      invalidateAcompanhamentoReportCaches(queryClient);
    }
  });

  const deleteService = useMutation({
    mutationFn: ({ reportId, serviceId }: { reportId: string; serviceId: string }) =>
      deleteReportService(reportId, serviceId),
    onSuccess: report => {
      updateAccumulatedReportsCache(report);
      updateReportCaches(queryClient, report);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['report', report.id] });
      invalidateAcompanhamentoReportCaches(queryClient);
    }
  });

  // Segue pendente até a lista recarregar: o serviço some antes de o botão voltar a responder.
  const closePendingService = useMutation({
    mutationFn: ({ reportId, serviceId, reason }: { reportId: string; serviceId: string; reason: string }) =>
      closePendingReportService(reportId, serviceId, reason),
    onSuccess: (_closure, { reportId }) => Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reports'] }),
      queryClient.invalidateQueries({ queryKey: ['report', reportId] })
    ])
  });

  return {
    regenerateReports: regenerateMutation,
    createReport: createMutation,
    createServiceOnlyReports: createServiceOnlyMutation,
    uploadManualReport: uploadManualReportMutation,
    replaceManualReportPdf: replaceManualReportPdfMutation,
    clientRelease: clientReleaseMutation,
    uploadPhysicalSignature: physicalSignatureMutation,
    updateManualReportData: updateManualReportDataMutation,
    updateReport: updateMutation,
    updateStatus: updateStatusMutation,
    updateSequence: updateSequenceMutation,
    requestSignature: requestSignatureMutation,
    clientReview: clientReviewMutation,
    deleteReport,
    deleteService,
    closePendingService
  };
}
