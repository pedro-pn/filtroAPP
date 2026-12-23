import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';

import { AppIcon } from '../icons/AppIcon';
import type { ReportSummary } from '../../types/domain';
import { groupByProject } from '../../utils/groupByProject';
import { compareReportTypes, sortProjectGroups, sortReportsInGroup, type ProjectSortDirection } from '../../utils/projectSort';
import { ProjectSortButton } from '../../utils/ProjectSortButton';
import { Alert, Badge, Button, Card, Skeleton } from '../ui/ds';
import { DS_ICONS } from '../ui/ds/icons';
import { InfiniteScrollSentinel } from '../ui/InfiniteScrollSentinel';
import { ManagerReportTypeSortButton } from './manager/ManagerReportTypeSortButton';
import { ReportTypeBadge } from './ReportTypeBadge';
import { ReportSummaryCard } from './ReportSummaryCard';

export interface GroupedReportCollectionContext {
  reports: ReportSummary[];
  projectId: string;
  projectLabel: string;
  reportType: string;
  sortDirection: ProjectSortDirection;
  onSortChange: () => void;
}

interface GroupedReportListProps {
  reports: ReportSummary[];
  archived?: boolean;
  appearance?: 'legacy' | 'design-system';
  renderReport?: (report: ReportSummary) => React.ReactNode;
  renderReportCollection?: (
    context: GroupedReportCollectionContext
  ) => ReactNode;
  renderTypeActions?: (reports: ReportSummary[]) => React.ReactNode;
  /** Ações do projeto (ex.: "Data Book"), exibidas ao lado do cabeçalho do grupo. */
  renderProjectActions?: (project: { id: string; code: string; name: string }) => React.ReactNode;
  onLoadMoreType?: (params: {
    projectId: string;
    reportType: string;
    loadedCount: number;
    pageSize?: number;
    sortDirection?: ProjectSortDirection;
  }) => Promise<boolean | void> | boolean | void;
  onEnsureTypePage?: (params: {
    projectId: string;
    reportType: string;
    pageSize?: number;
    sortDirection?: ProjectSortDirection;
  }) => Promise<void> | void;
  isTypePageReady?: (projectId: string, reportType: string, pageSize?: number, sortDirection?: ProjectSortDirection) => boolean;
  getTypeLoadedCount?: (projectId: string, reportType: string, pageSize?: number, sortDirection?: ProjectSortDirection) => number;
  hasMoreType?: (projectId: string, reportType: string, loadedCount: number) => boolean;
  isTypeLoading?: (projectId: string, reportType: string) => boolean;
  isTypePageErrored?: (projectId: string, reportType: string) => boolean;
  getTypeTotal?: (projectId: string, reportType: string) => number | undefined;
  getProjectTypeTotals?: (projectId: string) => Array<{ reportType: string; total: number }>;
  sortDirection?: ProjectSortDirection;
  /** Termo da busca: o projeto cujo código é o termo vem primeiro. */
  searchTerm?: string;
  showTypeSort?: boolean;
  storageKey?: string;
  initialVisiblePerType?: number;
  loadMoreStep?: number;
  defaultTypeCollapsed?: boolean;
}

interface GroupedReportListStorage {
  closedProjects: string[];
  closedTypes: string[];
  visibleByType: Record<string, number>;
  typeSortDirections: Record<string, ProjectSortDirection>;
}

const groupedReportListSnapshots = new Map<string, GroupedReportListStorage>();

function disclosureIdPart(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-');
}

function sanitizeStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

function sanitizeVisibleByType(value: unknown) {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0)
      .map(([key, count]) => [key, Math.floor(count)])
  );
}

function sanitizeTypeSortDirections(value: unknown) {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, ProjectSortDirection] => entry[1] === 'asc' || entry[1] === 'desc')
  );
}

/**
 * Sentinela invisível que dispara `onVisible` (carregar a 1ª página do tipo) só quando
 * a seção se aproxima da viewport — evita a rajada de requisições para todos os tipos de
 * todos os projetos de uma vez. Carrega uma única vez; remonte (via key) para recarregar
 * após troca de ordenação. Sem IntersectionObserver, carrega imediatamente (fallback).
 */
function LazyTypeEnsure({ onVisible, rootMargin = '400px' }: { onVisible: () => void; rootMargin?: string }) {
  const onVisibleRef = useRef(onVisible);
  onVisibleRef.current = onVisible;
  const observerRef = useRef<IntersectionObserver | null>(null);

  const setRef = useCallback((node: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      onVisibleRef.current();
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer.disconnect();
          onVisibleRef.current();
        }
      },
      { rootMargin }
    );
    observerRef.current = observer;
    observer.observe(node);
  }, [rootMargin]);

  return <div ref={setRef} aria-hidden="true" className="report-type-lazy-sentinel" />;
}

export function GroupedReportList({
  reports,
  archived,
  appearance = 'legacy',
  renderReport,
  renderReportCollection,
  renderTypeActions,
  renderProjectActions,
  onLoadMoreType,
  onEnsureTypePage,
  isTypePageReady,
  getTypeLoadedCount,
  hasMoreType,
  isTypeLoading,
  isTypePageErrored,
  getTypeTotal,
  getProjectTypeTotals,
  sortDirection = 'asc',
  searchTerm,
  showTypeSort = false,
  storageKey,
  initialVisiblePerType = 10,
  loadMoreStep = 10,
  defaultTypeCollapsed = false
}: GroupedReportListProps) {
  const designSystem = appearance === 'design-system';
  const disclosureIdPrefix = disclosureIdPart(useId());
  const [closedProjects, setClosedProjects] = useState<string[]>([]);
  const [closedTypes, setClosedTypes] = useState<string[]>([]);
  const [visibleByType, setVisibleByType] = useState<Record<string, number>>({});
  const [typeSortDirections, setTypeSortDirections] = useState<Record<string, ProjectSortDirection>>({});
  const [storageLoaded, setStorageLoaded] = useState(!storageKey);

  const groups = useMemo(() => sortProjectGroups(groupByProject(reports), sortDirection, searchTerm), [reports, sortDirection, searchTerm]);
  useEffect(() => {
    if (!storageKey) {
      setStorageLoaded(true);
      return;
    }
    setStorageLoaded(false);
    try {
      const memorySnapshot = groupedReportListSnapshots.get(storageKey);
      const parsed = memorySnapshot || JSON.parse(localStorage.getItem(storageKey) || '{}') as Partial<GroupedReportListStorage>;
      const snapshot = {
        closedProjects: sanitizeStringArray(parsed.closedProjects),
        closedTypes: sanitizeStringArray(parsed.closedTypes),
        visibleByType: sanitizeVisibleByType(parsed.visibleByType),
        typeSortDirections: sanitizeTypeSortDirections(parsed.typeSortDirections)
      };
      groupedReportListSnapshots.set(storageKey, snapshot);
      setClosedProjects(snapshot.closedProjects);
      setClosedTypes(snapshot.closedTypes);
      setVisibleByType(snapshot.visibleByType);
      setTypeSortDirections(snapshot.typeSortDirections);
    } catch {
      setClosedProjects([]);
      setClosedTypes([]);
      setVisibleByType({});
      setTypeSortDirections({});
    } finally {
      setStorageLoaded(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || !storageLoaded) return;
    const snapshot = { closedProjects, closedTypes, visibleByType, typeSortDirections };
    groupedReportListSnapshots.set(storageKey, snapshot);
    try {
      localStorage.setItem(storageKey, JSON.stringify(snapshot));
    } catch {
      // localStorage can be unavailable in private or restricted contexts.
    }
  }, [closedProjects, closedTypes, storageKey, storageLoaded, typeSortDirections, visibleByType]);

  function toggleType(id: string) {
    setClosedTypes(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }

  function toggleProject(id: string) {
    setClosedProjects(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }

  function toggleTypeSort(id: string) {
    setTypeSortDirections(current => ({ ...current, [id]: (current[id] || 'asc') === 'asc' ? 'desc' : 'asc' }));
  }

  function visibleLimitForType(typeKey: string) {
    return visibleByType[typeKey] || initialVisiblePerType;
  }

  function loadMoreType(typeKey: string, total: number) {
    setVisibleByType(current => ({
      ...current,
      [typeKey]: Math.min(total, (current[typeKey] || initialVisiblePerType) + loadMoreStep)
    }));
  }

  async function handleLoadMoreType(
    projectId: string,
    reportType: string,
    typeKey: string,
    loadedCount: number,
    hasLoadedItemsToReveal: boolean,
    sortDirection: ProjectSortDirection
  ) {
    if (!hasLoadedItemsToReveal && onLoadMoreType) {
      const loaded = await onLoadMoreType({ projectId, reportType, loadedCount, pageSize: loadMoreStep, sortDirection });
      if (loaded === false) return;
    }
    setVisibleByType(current => ({
      ...current,
      [typeKey]: (current[typeKey] || initialVisiblePerType) + loadMoreStep
    }));
  }

  return (
    <>
      {groups.map(group => {
        const typeGroups = group.reports.reduce<Record<string, ReportSummary[]>>((acc, report) => {
          if (!acc[report.reportType]) acc[report.reportType] = [];
          acc[report.reportType].push(report);
          return acc;
        }, {});
        getProjectTypeTotals?.(group.projectId).forEach(typeTotal => {
          if (!typeGroups[typeTotal.reportType]) typeGroups[typeTotal.reportType] = [];
        });

        const projectLabel = group.projectCode
          ? `${group.projectCode} - ${group.projectName}`
          : group.projectName;
        const projectClosed = closedProjects.includes(group.projectId);
        const projectPanelId = `${disclosureIdPrefix}-project-${disclosureIdPart(group.projectId)}`;

        const projectContent = (
          <>
            <button
              type="button"
              className="project-group-toggle"
              aria-expanded={!projectClosed}
              aria-controls={projectPanelId}
              onClick={() => toggleProject(group.projectId)}
            >
              <span className="sec">
                {projectLabel}
                {archived ? (
                  designSystem ? (
                    <Badge tone="neutral">Arquivado</Badge>
                  ) : (
                    <span className="badge badge-rev" style={{ textTransform: 'none', marginLeft: 6 }}>
                      Arquivado
                    </span>
                  )
                ) : null}
              </span>
              <span className="group-chevron" aria-hidden="true">
                {designSystem ? (
                  <AppIcon icon={DS_ICONS.chevronDown} size="sm" />
                ) : projectClosed ? (
                  '▸'
                ) : (
                  '▾'
                )}
              </span>
            </button>
            {renderProjectActions ? <div className="project-group-actions">{renderProjectActions({ id: group.projectId, code: group.projectCode || '', name: group.projectName })}</div> : null}

            <div
              id={projectPanelId}
              hidden={projectClosed}
              style={
                projectClosed
                  ? undefined
                  : designSystem
                    ? { display: 'contents' }
                    : { paddingTop: 'var(--space-3)' }
              }
            >
            {!projectClosed ? Object.entries(typeGroups).sort(([a], [b]) => compareReportTypes(a, b)).map(([reportType, typeReports]) => {
              const typeKey = `${group.projectId}-${reportType}`;
              const typeClosed = defaultTypeCollapsed ? !closedTypes.includes(typeKey) : closedTypes.includes(typeKey);
              const typePanelId = `${disclosureIdPrefix}-type-${disclosureIdPart(typeKey)}`;
              const typeSortDirection = typeSortDirections[typeKey] || 'asc';
              const sortedReports = sortReportsInGroup(typeReports, typeSortDirection);
              const visibleLimit = visibleLimitForType(typeKey);
              const totalReports = getTypeTotal?.(group.projectId, reportType) ?? typeReports.length;
              const typeErrored = isTypePageErrored?.(group.projectId, reportType) ?? false;
              const orderedLoadedCount = onEnsureTypePage
                ? Math.min(
                    getTypeLoadedCount?.(group.projectId, reportType, initialVisiblePerType, typeSortDirection) ?? 0,
                    totalReports
                  )
                : sortedReports.length;
              const needsOrderedPage = !!onEnsureTypePage
                && totalReports > 0
                && !typeErrored
                && !(isTypePageReady?.(group.projectId, reportType, initialVisiblePerType, typeSortDirection) ?? false);
              const orderedReports = sortedReports.slice(0, orderedLoadedCount);
              const visibleReports = needsOrderedPage ? [] : orderedReports.slice(0, visibleLimit);
              const hasLoadedItemsToReveal = !needsOrderedPage && visibleReports.length < orderedReports.length;
              const hasRemoteItemsToLoad = !hasLoadedItemsToReveal
                && (onEnsureTypePage
                  ? orderedLoadedCount < totalReports
                  : (hasMoreType?.(group.projectId, reportType, sortedReports.length) ?? false));
              const typeLoading = isTypeLoading?.(group.projectId, reportType) ?? false;
              const typeHeaderContent = (
                <>
                  {designSystem ? (
                    <ReportTypeBadge
                      className="rdo-manager-report-type-badge"
                      reportType={reportType}
                    />
                  ) : (
                    <span className={`rtype-badge rtype-${reportType}`}>
                      {reportType}
                    </span>
                  )}
                  <span className="rtype-count">
                    {defaultTypeCollapsed && typeClosed ? totalReports : `${visibleReports.length} de ${totalReports}`} relatório
                    {totalReports !== 1 ? 's' : ''}
                  </span>
                  {showTypeSort && !designSystem ? (
                    <span onClick={(e) => e.stopPropagation()}>
                      <ProjectSortButton
                        direction={typeSortDirection}
                        onToggle={() => toggleTypeSort(typeKey)}
                      />
                    </span>
                  ) : null}
                  <span className="rtype-chevron" aria-hidden="true">
                    {designSystem ? (
                      <AppIcon icon={DS_ICONS.chevronDown} size="sm" />
                    ) : typeClosed ? (
                      '▸'
                    ) : (
                      '▾'
                    )}
                  </span>
                </>
              );

              return (
                <div className="report-type-group" key={typeKey}>
                  {designSystem ? (
                    <div className="rdo-manager-report-type-row">
                      <button
                        type="button"
                        className="report-type-header"
                        onClick={() => toggleType(typeKey)}
                        aria-expanded={!typeClosed}
                        aria-controls={typePanelId}
                      >
                        {typeHeaderContent}
                      </button>
                      {showTypeSort ? (
                        <ManagerReportTypeSortButton
                          reportType={reportType}
                          direction={typeSortDirection}
                          onToggle={() => toggleTypeSort(typeKey)}
                        />
                      ) : null}
                    </div>
                  ) : (
                    <div
                      className="report-type-header"
                      onClick={() => toggleType(typeKey)}
                      role="button"
                      tabIndex={0}
                      aria-expanded={!typeClosed}
                      aria-controls={typePanelId}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleType(typeKey); } }}
                    >
                      {typeHeaderContent}
                    </div>
                  )}
                  <div
                    id={typePanelId}
                    hidden={typeClosed}
                    style={{ display: typeClosed ? undefined : 'contents' }}
                  >
                  {!typeClosed ? (
                    <>
                      {renderTypeActions && visibleReports.length ? renderTypeActions(visibleReports) : null}
                      {needsOrderedPage ? (
                        <>
                          <LazyTypeEnsure
                            key={`${typeKey}-${typeSortDirection}`}
                            onVisible={() => {
                              void onEnsureTypePage?.({
                                projectId: group.projectId,
                                reportType,
                                pageSize: initialVisiblePerType,
                                sortDirection: typeSortDirection
                              });
                            }}
                          />
                          <Skeleton variant="text" lines={2} decorative />
                        </>
                      ) : null}
                      {typeErrored ? (
                        designSystem ? (
                          <Alert
                            tone="danger"
                            title="Não foi possível carregar os relatórios desta aba."
                          />
                        ) : (
                          <div className="placeholder-copy">Não foi possível carregar os relatórios desta aba.</div>
                        )
                      ) : null}
                      {visibleReports.length ? (
                        <div className="report-type-list">
                          {renderReportCollection
                            ? renderReportCollection({
                                reports: visibleReports,
                                projectId: group.projectId,
                                projectLabel,
                                reportType,
                                sortDirection: typeSortDirection,
                                onSortChange: () =>
                                  toggleTypeSort(typeKey)
                              })
                            : visibleReports.map((report) =>
                                renderReport ? (
                                  renderReport(report)
                                ) : (
                                  <ReportSummaryCard
                                    key={report.id}
                                    report={report}
                                  />
                                )
                              )}
                        </div>
                      ) : null}
                      {hasLoadedItemsToReveal || hasRemoteItemsToLoad ? (
                        <div className="admin-create-toolbar report-type-load-more">
                          <InfiniteScrollSentinel
                            hasMore={(hasLoadedItemsToReveal || hasRemoteItemsToLoad) && !typeErrored}
                            isLoading={typeLoading}
                            onLoadMore={() => {
                              if (hasLoadedItemsToReveal) {
                                loadMoreType(typeKey, sortedReports.length);
                                return;
                              }
                              void handleLoadMoreType(group.projectId, reportType, typeKey, sortedReports.length, hasLoadedItemsToReveal, typeSortDirection);
                            }}
                          />
                          {designSystem ? (
                            <Button
                              variant="secondary"
                              loading={typeLoading}
                              disabled={typeLoading}
                              onClick={() => {
                                if (hasLoadedItemsToReveal) {
                                  loadMoreType(typeKey, sortedReports.length);
                                  return;
                                }
                                void handleLoadMoreType(
                                  group.projectId,
                                  reportType,
                                  typeKey,
                                  sortedReports.length,
                                  hasLoadedItemsToReveal,
                                  typeSortDirection
                                );
                              }}
                            >
                              {typeErrored
                                ? 'Tentar novamente'
                                : 'Carregar mais'}
                            </Button>
                          ) : (
                            <button
                              className="mini-btn"
                              type="button"
                              disabled={typeLoading}
                              onClick={() => {
                                if (hasLoadedItemsToReveal) {
                                  loadMoreType(typeKey, sortedReports.length);
                                  return;
                                }
                                void handleLoadMoreType(group.projectId, reportType, typeKey, sortedReports.length, hasLoadedItemsToReveal, typeSortDirection);
                              }}
                            >
                              {typeLoading ? 'Carregando...' : typeErrored ? 'Tentar novamente' : 'Carregar mais'}
                            </button>
                          )}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                  </div>
                </div>
              );
            }) : null}
            </div>
          </>
        );

        return designSystem ? (
          <Card
            className="rdo-manager-project-card"
            padding="sm"
            key={group.projectId}
          >
            <div className="card report-project-group rdo-manager-project-group">
              {projectContent}
            </div>
          </Card>
        ) : (
          <div className="card report-project-group" key={group.projectId}>
            {projectContent}
          </div>
        );
      })}
    </>
  );
}
