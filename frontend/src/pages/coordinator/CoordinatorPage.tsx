import { BrandLoading } from '../../components/brand/BrandLoading';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { downloadReportPdf } from '../../api/reports';
import type { SurveyQuestion, SurveyResponses } from '../../api/surveys';

import { useAuth } from '../../auth/AuthContext';
import { navigationStateFromLocation } from '../../auth/moduleNavigation';
import { rdoPath, rdoReportDetailPath } from '../../auth/rolePath';
import { DdsThemeManager } from '../../components/reports/DdsThemeManager';
import { GroupedReportList } from '../../components/reports/GroupedReportList';
import { ReportPdfBatchActions, ReportSelectionCheckbox } from '../../components/reports/ReportPdfBatchActions';
import { ReportSummaryCard } from '../../components/reports/ReportSummaryCard';
import { ManagerReportListing } from '../../components/reports/manager/ManagerReportListing';
import { AppIcon } from '../../components/icons/AppIcon';
import { Button, Card, SearchInput, StatusPill, type SemanticTone } from '../../components/ui/ds';
import { DS_ICONS } from '../../components/ui/ds/icons';
import { ReportListSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/ToastContext';
import { useDraftMutations, useDrafts } from '../../hooks/useDrafts';
import { useProjects } from '../../hooks/useProjects';
import { useAccumulatedReportsPage, useReportCounts } from '../../hooks/useReports';
import { usePersistentSearch } from '../../hooks/usePersistentSearch';
import { useUrlParamState } from '../../hooks/useUrlParamState';
import { useInfiniteScrollSentinel } from '../../hooks/useInfiniteScrollSentinel';
import { currentPageScrollState, saveCurrentPageScroll } from '../../hooks/usePageScrollRestoration';
import { InfiniteScrollSentinel } from '../../components/ui/InfiniteScrollSentinel';
import { useSurveys } from '../../hooks/useSurveys';
import { SurveyDashboardOverlay } from '../../components/surveys/SurveyDashboard';
import { MonthlyAllocationDashboardOverlay, StatsDashboardOverlay, StatsOverview } from '../../components/stats/StatsDashboard';
import { PageHeader } from '../../layout/PageHeader';
import { useRdoStore } from '../../store/rdoStore';
import type { Project, ReportDraft, ReportSummary, SatisfactionSurveySummary } from '../../types/domain';
import { downloadBlob } from '../../utils/download';
import { compareReportTypes, sortProjects, sortReportsInGroup, type ProjectSortDirection } from '../../utils/projectSort';
import { ProjectSortButton } from '../../utils/ProjectSortButton';
import { reportDownloadFileName } from '../../utils/reportFileName';
import { reportDraftDateLabel, reportDraftServiceCount, reportDraftToRdoState, SITE_RDO_DRAFT_FORM_PATH } from '../../utils/reportDraft';
import { matchesSearch, projectSearchParts, reportSearchParts } from '../../utils/search';
import { RdoAppShell } from '../RdoAppShell';
import { RdoSectionNavigation } from '../gestor/RdoSectionNavigation';
import { RDO_COORDINATOR_SECTIONS } from '../gestor/rdoSectionNavigationModel';
import { coordinatorPendingCountQuery, coordinatorPendingReportFilters } from './pendingReportFilters';
import { ProjectDatabookButton } from '../../components/databook/ProjectDatabookButton';

type CoordinatorTab = 'pending' | 'approved' | 'archived' | 'nps' | 'estatisticas' | 'dds';
const COORDINATOR_TABS: CoordinatorTab[] = ['pending', 'approved', 'archived', 'nps', 'estatisticas', 'dds'];
const COORDINATOR_SECTIONS = RDO_COORDINATOR_SECTIONS;
const REPORT_PAGE_SIZE = 50;
const REPORT_TYPE_PAGE_SIZE = 10;

const TEXT = {
  archived: 'Arquivados',
  approved: 'Aprovados',
  coordinatorPanel: 'Painel do coordenador',
  downloadError: 'Não foi possível baixar o relatório.',
  loading: 'Carregando relatórios...',
  noArchived: 'Nenhum relatório arquivado.',
  noApproved: 'Nenhum relatório aprovado.',
  noPending: 'Nenhum relatório pendente.',
  pending: 'Pendentes',
  reports: 'Relatórios'
};

function parseCoordinatorTab(value: string | null): CoordinatorTab {
  return COORDINATOR_TABS.includes(value as CoordinatorTab) ? value as CoordinatorTab : 'pending';
}

type SurveyBadgeMeta = {
  label: string;
  status: string;
  tone: SemanticTone;
};

function surveyBadge(survey?: SatisfactionSurveySummary | null): SurveyBadgeMeta {
  if (!survey) return { label: 'Pesquisa não enviada', status: 'not-sent', tone: 'neutral' };
  if (survey.respondedAt) return { label: 'Pesquisa respondida', status: 'answered', tone: 'success' };
  if (new Date(survey.expiresAt).getTime() <= Date.now()) return { label: 'Pesquisa expirada', status: 'expired', tone: 'danger' };
  if (survey.reminderOptOutAt) return { label: 'Lembretes cancelados', status: 'reminders-disabled', tone: 'neutral' };
  return { label: 'Pesquisa enviada', status: 'sent', tone: 'warning' };
}

function formatSurveyDate(value?: string | null) {
  if (!value) return 'sem data';
  return new Date(value).toLocaleDateString('pt-BR');
}

function surveyHistoryBadges(project: Project) {
  const surveys = project.surveys || [];
  if (!surveys.length) return [surveyBadge(null)];
  return surveys.map((survey, index) => {
    const badge = surveyBadge(survey);
    const date = formatSurveyDate(survey.respondedAt || survey.sentAt || survey.createdAt);
    return {
      ...badge,
      label: surveys.length > 1 ? `${badge.label} #${surveys.length - index} - ${date}` : `${badge.label} - ${date}`
    };
  });
}

function surveyIsExpired(survey?: SatisfactionSurveySummary | null) {
  return !!survey && !survey.respondedAt && new Date(survey.expiresAt).getTime() <= Date.now();
}

function surveyStatusLabel(survey: SatisfactionSurveySummary) {
  if (survey.respondedAt) return { label: 'Respondida', status: 'answered', tone: 'success' as const };
  if (surveyIsExpired(survey)) return { label: 'Expirada', status: 'expired', tone: 'danger' as const };
  return { label: 'Pendente', status: 'pending', tone: 'warning' as const };
}

function surveyResponseValue(value: unknown, fallback = 'Não respondido') {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value);
}

const legacyNpsResponseLabels: Record<string, string> = {
  nps: 'Probabilidade de recomendar a Filtrovali',
  serviceQuality: 'Qualidade dos serviços prestados',
  communication: 'Comunicação da equipe durante o projeto',
  deadlines: 'Cumprimento de prazos',
  documentation: 'Qualidade da documentação entregue',
  improvement: 'O que podemos melhorar?',
  highlight: 'Algo que gostaria de destacar?'
};

function npsResponseRows(responses?: SurveyResponses | null, questions: SurveyQuestion[] = []) {
  if (questions.length) {
    return questions.map(question => [question.label, surveyResponseValue(responses?.[question.id])]);
  }
  return Object.keys(responses || {}).map(key => [
    legacyNpsResponseLabels[key] || key,
    surveyResponseValue(responses?.[key])
  ]);
}

function npsProjectTitle(survey: SatisfactionSurveySummary & { project?: { code?: string; name?: string } | null }) {
  return [survey.project?.code, survey.project?.name].filter(Boolean).join(' - ') || 'Projeto não informado';
}

function npsProjectKey(survey: SatisfactionSurveySummary & { project?: { id?: string } | null }) {
  return survey.project?.id || survey.projectId || survey.id;
}

export function CoordinatorPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { hydrate, reset } = useRdoStore();
  const [tab, setTab] = useUrlParamState<CoordinatorTab>({
    param: 'tab',
    defaultValue: 'pending',
    parse: parseCoordinatorTab
  });
  // Busca persistida por aba: ao voltar (de outra aba ou do detalhe), restaura o termo da aba.
  const [search, setSearch] = usePersistentSearch(`coordinator-search:${user?.id || 'anonymous'}:${tab}`);
  const [projectSortDir, setProjectSortDir] = useState<ProjectSortDirection>('asc');
  const [npsSortDir, setNpsSortDir] = useState<ProjectSortDirection>('asc');
  const [openSurveyId, setOpenSurveyId] = useState<string | null>(null);
  const [npsDashboardOpen, setNpsDashboardOpen] = useState(false);
  const [statsDashboardOpen, setStatsDashboardOpen] = useState(false);
  const [allocationDashboardOpen, setAllocationDashboardOpen] = useState(false);
  const [closedArchivedProjectIds, setClosedArchivedProjectIds] = useState<string[]>([]);
  const [closedArchivedTypeKeys, setClosedArchivedTypeKeys] = useState<string[]>([]);
  const [archivedVisibleByType, setArchivedVisibleByType] = useState<Record<string, number>>({});
  const [archivedTypeSortDirections, setArchivedTypeSortDirections] = useState<Record<string, ProjectSortDirection>>({});
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const showToast = useToast();
  const pendingReportFilters = coordinatorPendingReportFilters(user, {
    search,
    projectSort: projectSortDir,
    pageSize: REPORT_PAGE_SIZE
  });
  const approvedReportFilters = {
    summary: true,
    statuses: ['APPROVED', 'SIGNED'],
    projectActive: true,
    search,
    projectSort: projectSortDir,
    pageSize: REPORT_PAGE_SIZE
  };
  const archivedReportFilters = {
    summary: true,
    statuses: ['APPROVED', 'SIGNED'],
    projectActive: false,
    search,
    projectSort: projectSortDir,
    pageSize: REPORT_PAGE_SIZE
  };
  const pendingReportsQuery = useAccumulatedReportsPage(pendingReportFilters, tab === 'pending');
  const approvedReportsQuery = useAccumulatedReportsPage(approvedReportFilters, tab === 'approved');
  const archivedReportsQuery = useAccumulatedReportsPage(archivedReportFilters, tab === 'archived');
  const reportsQuery = tab === 'pending'
    ? pendingReportsQuery
    : tab === 'archived'
      ? archivedReportsQuery
      : approvedReportsQuery;
  const loadMoreReportsRef = useInfiniteScrollSentinel({
    hasMore: reportsQuery.hasMore,
    isLoading: reportsQuery.isLoadingMore,
    onLoadMore: reportsQuery.loadMore
  });
  // P7 — total de pendentes do coordenador via endpoint único de contadores.
  const pendingCountQuery = useReportCounts([coordinatorPendingCountQuery(user)]);
  const archivedProjectsQuery = useProjects(false);
  const surveysQuery = useSurveys();
  const draftsQuery = useDrafts();
  const draftMutations = useDraftMutations();

  const visibleReports = reportsQuery.items;
  const reportPagination = reportsQuery.pagination;
  const pendingReportCount = tab === 'pending'
    ? reportPagination?.total ?? visibleReports.length
    : pendingCountQuery.data?.[0] ?? 0;
  const navigationSections = useMemo(() =>
    COORDINATOR_SECTIONS.map(section => {
      const params = new URLSearchParams();
      if (section.id !== 'pending') params.set('tab', section.id);
      const searchValue = params.toString();
      return {
        id: section.id,
        label: section.label,
        href: `${location.pathname}${searchValue ? `?${searchValue}` : ''}`,
        badge: section.id === 'pending' && pendingReportCount > 0 ? pendingReportCount : undefined,
        active: section.id === tab
      };
    }), [location.pathname, pendingReportCount, tab]);

  useEffect(() => {
    if (tab !== 'archived') return;
    const archivedProjects = (archivedProjectsQuery.data || []).filter(project => project.isActive === false);
    archivedProjects.forEach(project => {
      if (closedArchivedProjectIds.includes(project.id)) return;
      reportsQuery.projectTypeTotals(project.id).forEach(typeTotal => {
        const typeKey = `${project.id}-${typeTotal.reportType}`;
        if (closedArchivedTypeKeys.includes(typeKey)) return;
        void reportsQuery.ensureGroupPage({
          projectId: project.id,
          reportType: typeTotal.reportType,
          pageSize: REPORT_TYPE_PAGE_SIZE,
          sortDirection: archivedTypeSortDirections[typeKey] || 'asc'
        });
      });
    });
  }, [
    archivedProjectsQuery.data,
    archivedTypeSortDirections,
    closedArchivedProjectIds,
    closedArchivedTypeKeys,
    reportsQuery,
    tab
  ]);

  function handleNewReport() {
    reset();
    navigate(rdoPath('/relatorio/novo'));
  }

  function handleResumeDraft(draft: ReportDraft) {
    hydrate(reportDraftToRdoState(draft));
    navigate(rdoPath(SITE_RDO_DRAFT_FORM_PATH));
  }

  async function handleDownloadPdf(report: ReportSummary) {
    showToast('Gerando PDF...', 'info');
    try {
      const blob = await downloadReportPdf(report.id);
      downloadBlob(blob, reportDownloadFileName(report, 'pdf'));
      showToast('PDF gerado com sucesso.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : TEXT.downloadError, 'error');
    }
  }

  function handleOpenReport(report: ReportSummary) {
    saveCurrentPageScroll(location, user?.id || user?.username || 'anonymous');
    navigate(rdoReportDetailPath(user, report.id), {
      state: {
        ...(navigationStateFromLocation(location) || {}),
        ...currentPageScrollState()
      }
    });
  }

  function renderBatchReportActions(reports: ReportSummary[]) {
    return (
      <ReportPdfBatchActions
        appearance="design-system"
        reports={reports}
        selectedIds={selectedReportIds}
        onSelectionChange={setSelectedReportIds}
      />
    );
  }

  function renderSelectableReport(report: ReportSummary) {
    return (
      <ReportSummaryCard
        key={report.id}
        report={report}
        leadingControl={(
          <ReportSelectionCheckbox
            reportId={report.id}
            selectedIds={selectedReportIds}
            onSelectionChange={setSelectedReportIds}
          />
        )}
        actions={renderReportActions(report)}
      />
    );
  }

  function toggleArchivedProject(projectId: string) {
    setClosedArchivedProjectIds(current =>
      current.includes(projectId) ? current.filter(id => id !== projectId) : [...current, projectId]
    );
  }

  function toggleArchivedType(typeKey: string) {
    setClosedArchivedTypeKeys(current =>
      current.includes(typeKey) ? current.filter(id => id !== typeKey) : [...current, typeKey]
    );
  }

  function toggleArchivedTypeSort(typeKey: string) {
    setArchivedTypeSortDirections(current => ({
      ...current,
      [typeKey]: (current[typeKey] || 'asc') === 'asc' ? 'desc' : 'asc'
    }));
  }

  function visibleArchivedTypeLimit(typeKey: string) {
    return archivedVisibleByType[typeKey] || REPORT_TYPE_PAGE_SIZE;
  }

  function revealMoreArchivedType(typeKey: string, total: number) {
    setArchivedVisibleByType(current => ({
      ...current,
      [typeKey]: Math.min(total, (current[typeKey] || REPORT_TYPE_PAGE_SIZE) + REPORT_TYPE_PAGE_SIZE)
    }));
  }

  async function handleLoadMoreArchivedType(
    projectId: string,
    reportType: string,
    typeKey: string,
    loadedCount: number,
    hasLoadedItemsToReveal: boolean,
    sortDirection: ProjectSortDirection
  ) {
    if (!hasLoadedItemsToReveal) {
      const loaded = await reportsQuery.loadMoreGroup({
        projectId,
        reportType,
        loadedCount,
        pageSize: REPORT_TYPE_PAGE_SIZE,
        sortDirection
      });
      if (loaded === false) return;
    }
    setArchivedVisibleByType(current => ({
      ...current,
      [typeKey]: (current[typeKey] || REPORT_TYPE_PAGE_SIZE) + REPORT_TYPE_PAGE_SIZE
    }));
  }

  function renderReportActions(report: ReportSummary) {
    return (
      <Button variant="secondary" size="sm" type="button" onClick={() => void handleDownloadPdf(report)}>
        PDF
      </Button>
    );
  }

  function renderReportGroups() {
    return (
      <div className="rdo-manager-listing rdo-role-report-listing">
        <GroupedReportList
          reports={visibleReports}
          appearance="design-system"
          archived={tab === 'archived'}
          sortDirection={projectSortDir}
          searchTerm={search}
          showTypeSort
          storageKey={`coordinator-report-groups:${user?.id || user?.username || 'anonymous'}:${tab}`}
          renderTypeActions={tab === 'approved' ? renderBatchReportActions : undefined}
          renderProjectActions={tab === 'approved' ? project => <ProjectDatabookButton project={project} /> : undefined}
          onLoadMoreType={reportsQuery.loadMoreGroup}
          onEnsureTypePage={reportsQuery.ensureGroupPage}
          isTypePageReady={reportsQuery.isGroupPageReady}
          getTypeLoadedCount={reportsQuery.groupLoadedCount}
          hasMoreType={reportsQuery.hasMoreGroup}
          isTypeLoading={reportsQuery.isGroupLoading}
          isTypePageErrored={reportsQuery.isGroupError}
          getTypeTotal={reportsQuery.groupTotal}
          getProjectTypeTotals={reportsQuery.projectTypeTotals}
          renderReportCollection={({ reports: typeReports, projectLabel, reportType, sortDirection, onSortChange }) => (
            <ManagerReportListing
              reports={typeReports}
              selectedReportIds={selectedReportIds}
              onSelectionChange={setSelectedReportIds}
              onOpenReport={handleOpenReport}
              renderActions={renderReportActions}
              reportType={reportType}
              projectLabel={projectLabel}
              sortDirection={sortDirection}
              onSortChange={onSortChange}
              selectable={tab === 'approved'}
            />
          )}
          renderReport={report => tab === 'approved'
            ? renderSelectableReport(report)
            : <ReportSummaryCard key={report.id} report={report} actions={renderReportActions(report)} />}
        />
      </div>
    );
  }

  function renderArchivedReportTypeSections(reports: ReportSummary[], projectId: string) {
    const byType = reports.reduce<Record<string, ReportSummary[]>>((acc, report) => {
      if (!acc[report.reportType]) acc[report.reportType] = [];
      acc[report.reportType].push(report);
      return acc;
    }, {});
    reportsQuery.projectTypeTotals(projectId).forEach(typeTotal => {
      if (!byType[typeTotal.reportType]) byType[typeTotal.reportType] = [];
    });

    return Object.entries(byType)
      .sort(([a], [b]) => compareReportTypes(a, b))
      .map(([reportType, typeReports]) => {
        const typeKey = `${projectId}-${reportType}`;
        const typeClosed = closedArchivedTypeKeys.includes(typeKey);
        const typeSortDirection = archivedTypeSortDirections[typeKey] || 'asc';
        const sortedReports = sortReportsInGroup(typeReports, typeSortDirection);
        const visibleLimit = visibleArchivedTypeLimit(typeKey);
        const totalReports = reportsQuery.groupTotal(projectId, reportType) ?? typeReports.length;
        const typeErrored = reportsQuery.isGroupError(projectId, reportType);
        const orderedLoadedCount = Math.min(
          reportsQuery.groupLoadedCount(projectId, reportType, REPORT_TYPE_PAGE_SIZE, typeSortDirection),
          totalReports
        );
        const needsOrderedPage = totalReports > 0
          && !typeErrored
          && !reportsQuery.isGroupPageReady(projectId, reportType, REPORT_TYPE_PAGE_SIZE, typeSortDirection);
        const orderedReports = sortedReports.slice(0, orderedLoadedCount);
        const visibleReports = needsOrderedPage ? [] : orderedReports.slice(0, visibleLimit);
        const hasLoadedItemsToReveal = !needsOrderedPage && visibleReports.length < orderedReports.length;
        const hasRemoteItemsToLoad = !needsOrderedPage
          && !hasLoadedItemsToReveal
          && orderedLoadedCount < totalReports;
        const typeLoading = reportsQuery.isGroupLoading(projectId, reportType);

        return (
          <div className="report-type-group" key={typeKey}>
            <div
              className="report-type-header"
              onClick={() => toggleArchivedType(typeKey)}
              role="button"
              tabIndex={0}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  toggleArchivedType(typeKey);
                }
              }}
            >
              <span className={`rtype-badge rtype-${reportType}`}>{reportType}</span>
              <span className="rtype-count">
                {visibleReports.length} de {totalReports} relatório{totalReports !== 1 ? 's' : ''}
              </span>
              <span onClick={event => event.stopPropagation()}>
                <ProjectSortButton direction={typeSortDirection} onToggle={() => toggleArchivedTypeSort(typeKey)} />
              </span>
              <span className="rtype-chevron">{typeClosed ? '▸' : '▾'}</span>
            </div>
            {!typeClosed ? (
              <>
                {visibleReports.length ? renderBatchReportActions(visibleReports) : null}
                {visibleReports.length ? (
                  <div className="report-type-list">
                    {visibleReports.map(renderSelectableReport)}
                  </div>
                ) : null}
                {needsOrderedPage ? (
                  <div className="placeholder-copy"><BrandLoading label="Carregando relatórios" /></div>
                ) : null}
                {typeErrored ? (
                  <div className="placeholder-copy">Não foi possível carregar os relatórios desta aba.</div>
                ) : null}
                {hasLoadedItemsToReveal || hasRemoteItemsToLoad ? (
                  <div className="admin-create-toolbar report-type-load-more">
                    <InfiniteScrollSentinel
                      hasMore={(hasLoadedItemsToReveal || hasRemoteItemsToLoad) && !typeErrored}
                      isLoading={typeLoading}
                      onLoadMore={() => {
                        if (hasLoadedItemsToReveal) {
                          revealMoreArchivedType(typeKey, sortedReports.length);
                          return;
                        }
                        void handleLoadMoreArchivedType(projectId, reportType, typeKey, sortedReports.length, hasLoadedItemsToReveal, typeSortDirection);
                      }}
                    />
                    <button
                      className="mini-btn"
                      type="button"
                      disabled={typeLoading}
                      onClick={() => {
                        if (hasLoadedItemsToReveal) {
                          revealMoreArchivedType(typeKey, sortedReports.length);
                          return;
                        }
                        void handleLoadMoreArchivedType(projectId, reportType, typeKey, sortedReports.length, hasLoadedItemsToReveal, typeSortDirection);
                      }}
                    >
                      {typeLoading ? 'Carregando...' : typeErrored ? 'Tentar novamente' : 'Carregar mais'}
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        );
      });
  }

  function renderProjectCard(project: Project, projectReports: ReportSummary[]) {
    const projectClosed = closedArchivedProjectIds.includes(project.id);
    const surveyInfos = surveyHistoryBadges(project);

    return (
      <article className="card admin-card" key={project.id}>
        <div className="admin-card-head">
          <div>
            <div className="admin-card-title">
              {project.code} - {project.name}
              <StatusPill className="rdo-role-inline-status" status="archived" label="Arquivado" tone="info" dot={false} />
              {surveyInfos.map((surveyInfo, index) => (
                <StatusPill
                  className="rdo-role-inline-status"
                  status={surveyInfo.status}
                  label={surveyInfo.label}
                  tone={surveyInfo.tone}
                  dot={false}
                  key={`${project.id}-survey-${index}`}
                />
              ))}
            </div>
            <div className="admin-card-meta">
              <span>{project.clientName}</span>
              <span>{project.location}</span>
              <span>{projectReports.length} relatório{projectReports.length !== 1 ? 's' : ''}</span>
            </div>
          </div>
          <div className="admin-card-actions">
            <ProjectDatabookButton project={project} reportCount={projectReports.length || undefined} />
            <Button variant="secondary" size="sm" type="button" onClick={() => toggleArchivedProject(project.id)}>
              {projectClosed ? 'Ver relatórios' : 'Ocultar relatórios'}
            </Button>
          </div>
        </div>
        <div className="det-section" style={{ marginTop: 12 }}>
          <div className="det-row"><span className="det-label">Cliente</span><span className="det-val">{project.clientName}</span></div>
          <div className="det-row"><span className="det-label">Proposta</span><span className="det-val">{project.contractCode || '-'}</span></div>
          <div className="det-row"><span className="det-label">Local</span><span className="det-val">{project.location || '-'}</span></div>
          <div className="det-row"><span className="det-label">Líder</span><span className="det-val">{project.operator?.name || 'Não informado'}</span></div>
        </div>
        {!projectClosed ? (
          projectReports.length ? (
            <div className="admin-stack" style={{ marginTop: 14 }}>
              {renderArchivedReportTypeSections(projectReports, project.id)}
            </div>
          ) : (
            <div className="placeholder-copy" style={{ marginTop: 14 }}>
              Nenhum relatório aprovado neste projeto arquivado.
            </div>
          )
        ) : null}
      </article>
    );
  }

  function renderArchivedTab() {
    const archivedProjects = (archivedProjectsQuery.data || []).filter(project => project.isActive === false);

    if (archivedProjectsQuery.isLoading || reportsQuery.isLoadingInitial) {
      return <div className="page-card placeholder-copy"><BrandLoading label="Carregando projetos arquivados" /></div>;
    }

    const projectCards = sortProjects(archivedProjects, projectSortDir)
      .map(project => {
        const projectReports = visibleReports.filter(report => report.projectId === project.id);
        const projectMatches = matchesSearch(projectSearchParts(project), search);
        const filteredReports = projectMatches
          ? projectReports
          : projectReports.filter(report => matchesSearch(reportSearchParts(report), search));
        return {
          project,
          projectReports: filteredReports,
          visible: projectMatches || filteredReports.length > 0
        };
      })
      .filter(item => item.visible);

    return (
      <section className="page-card">
        <div className="admin-section-head">
          <div className="section-title">Projetos arquivados</div>
          <ProjectSortButton
            direction={projectSortDir}
            onToggle={() => setProjectSortDir(direction => direction === 'asc' ? 'desc' : 'asc')}
          />
        </div>
        {projectCards.length ? (
          <div className="admin-stack">
            {projectCards.map(({ project, projectReports }) => renderProjectCard(project, projectReports))}
          </div>
        ) : (
          <p className="placeholder-copy">
            {search.trim() ? 'Nenhum projeto arquivado encontrado.' : TEXT.noArchived}
          </p>
        )}
        {renderLoadMoreReports()}
      </section>
    );
  }

  function renderEstatisticasTab() {
    return (
      <>
        {statsDashboardOpen && <StatsDashboardOverlay appearance="design-system" onClose={() => setStatsDashboardOpen(false)} />}
        {allocationDashboardOpen && <MonthlyAllocationDashboardOverlay appearance="design-system" onClose={() => setAllocationDashboardOpen(false)} />}
        <div className="rdo-role-page-actions">
            <Button variant="secondary" size="sm" type="button" onClick={() => setAllocationDashboardOpen(true)}>
              Alocação mensal
            </Button>
            <Button variant="primary" size="sm" type="button" onClick={() => setStatsDashboardOpen(true)}>
              Dashboard detalhado
            </Button>
        </div>
        <StatsOverview appearance="design-system" />
      </>
    );
  }

  function renderLoadMoreReports() {
    const showButton = reportsQuery.hasMore || reportsQuery.isLoadingMore;
    return (
      <>
        <div ref={loadMoreReportsRef} aria-hidden="true" />
        {showButton ? (
          <div className="admin-create-toolbar rdo-role-load-more">
            <Button
              variant="secondary"
              size="sm"
              loading={reportsQuery.isLoadingMore}
              disabled={reportsQuery.isLoadingMore}
              onClick={reportsQuery.loadMore}
            >
              {reportsQuery.isLoadingMore ? 'Carregando...' : 'Carregar mais'}
            </Button>
          </div>
        ) : null}
      </>
    );
  }

  function renderTabContent() {
    if (tab === 'archived') return renderArchivedTab();
    if (tab === 'nps') return renderNpsTab();
    if (tab === 'estatisticas') return renderEstatisticasTab();
    if (tab === 'dds') return <DdsThemeManager appearance="design-system" />;

    if (reportsQuery.isLoadingInitial) return <ReportListSkeleton />;

    const drafts = (draftsQuery.data || []).filter(draft => draft.projectId || draft.payload?.projectId);
    const draftsBlock = tab === 'pending' && drafts.length ? (
      <Card className="rdo-role-drafts" title="Relatórios em andamento" padding="md">
        <div className="rdo-role-draft-list">
          {drafts.map(draft => {
            const serviceCount = reportDraftServiceCount(draft);
            return (
              <Card className="rdo-role-draft-card" padding="sm" key={draft.id}>
                <div className="rdo-role-draft-card__head">
                  <div className="rdo-role-draft-card__copy">
                    <div className="admin-card-title">{draft.title || 'Relatório em andamento'}</div>
                    <div className="rdo-role-draft-card__meta">
                      <span>{draft.project?.code || draft.projectId || 'Projeto'}</span>
                      <span>{reportDraftDateLabel(draft)}</span>
                      {serviceCount ? <span>{serviceCount} serviço(s)</span> : null}
                    </div>
                  </div>
                  <div className="rdo-role-draft-card__actions">
                    <Button variant="primary" size="sm" type="button" onClick={() => handleResumeDraft(draft)}>
                      Continuar
                    </Button>
                    <Button variant="danger" size="sm" type="button" onClick={() => draftMutations.removeDraft.mutate(draft.id)}>
                      Excluir
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </Card>
    ) : null;

    return (
      <>
        <div className="rdo-role-listing-toolbar">
          <ProjectSortButton
            direction={projectSortDir}
            onToggle={() => setProjectSortDir(direction => direction === 'asc' ? 'desc' : 'asc')}
          />
        </div>
        {draftsBlock}
        {!visibleReports.length ? (
          <Card className="placeholder-copy" padding="lg">
            {tab === 'pending' ? TEXT.noPending : TEXT.noApproved}
          </Card>
        ) : null}
        {renderReportGroups()}
        {renderLoadMoreReports()}
      </>
    );
  }

  function renderNpsTab() {
    const surveys = (surveysQuery.data || [])
      .filter(survey => {
        const status = surveyStatusLabel(survey).label.toLowerCase();
        const parts = [
          survey.project?.code,
          survey.project?.name,
          survey.project?.clientName,
          survey.emailTo,
          status
        ];
        return matchesSearch(parts, search);
      });
    const surveyGroups = Array.from(surveys.reduce((groups, survey) => {
      const key = npsProjectKey(survey);
      const current = groups.get(key);
      if (current) {
        current.surveys.push(survey);
      } else {
        groups.set(key, { key, title: npsProjectTitle(survey), clientName: survey.project?.clientName || '-', surveys: [survey] });
      }
      return groups;
    }, new Map<string, { key: string; title: string; clientName: string; surveys: typeof surveys }>()).values())
      .map(group => ({
        ...group,
        surveys: group.surveys.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime())
      }))
      .sort((a, b) => {
        const titleA = a.title;
        const titleB = b.title;
        return npsSortDir === 'asc'
          ? titleA.localeCompare(titleB, 'pt-BR', { numeric: true, sensitivity: 'base' })
          : titleB.localeCompare(titleA, 'pt-BR', { numeric: true, sensitivity: 'base' });
      });

    if (surveysQuery.isLoading) {
      return <div className="page-card placeholder-copy"><BrandLoading label="Carregando pesquisas" /></div>;
    }

    return (
      <>
      {npsDashboardOpen && <SurveyDashboardOverlay appearance="design-system" onClose={() => setNpsDashboardOpen(false)} />}
      <div className="rdo-role-page-actions">
          <Button variant="primary" size="sm" type="button" onClick={() => setNpsDashboardOpen(true)}>
            Dashboard NPS
          </Button>
      </div>
      <section className="nps-tab-content">
        <div className="nps-tab-heading">
          <div>
            <div className="section-title">NPS</div>
            <div className="admin-card-subtitle">Pesquisas pendentes, respondidas e expiradas.</div>
          </div>
          <ProjectSortButton
            direction={npsSortDir}
            onToggle={() => setNpsSortDir(direction => direction === 'asc' ? 'desc' : 'asc')}
          />
        </div>
        {surveyGroups.length ? (
          <div className="admin-stack">
            {surveyGroups.map(group => {
              return (
                <article className="card admin-card" key={group.key}>
                  <div className="admin-card-title">{group.title}</div>
                  <div className="admin-card-meta">
                    <span>{group.clientName}</span>
                    <span>{group.surveys.length} pesquisa{group.surveys.length !== 1 ? 's' : ''}</span>
                  </div>
                  <div className="admin-stack" style={{ marginTop: 12 }}>
                    {group.surveys.map((survey, index) => {
                      const status = surveyStatusLabel(survey);
                      const open = openSurveyId === survey.id;
                      return (
                        <div className="report-type-group" key={survey.id}>
                          <button
                            className="client-account-group-toggle"
                            type="button"
                            onClick={() => setOpenSurveyId(current => current === survey.id ? null : survey.id)}
                          >
                            <span className="rtype-chevron">{open ? '▾' : '▸'}</span>
                            <span>Pesquisa #{group.surveys.length - index}</span>
                          </button>
                          <div className="admin-card-meta">
                            <span>Enviada: {formatSurveyDate(survey.sentAt)}</span>
                            <span>Respondida: {survey.respondedAt ? formatSurveyDate(survey.respondedAt) : '-'}</span>
                            <span>Expira: {formatSurveyDate(survey.expiresAt)}</span>
                            <StatusPill status={status.status} label={status.label} tone={status.tone} dot={false} />
                          </div>
                          {open ? (
                            survey.respondedAt ? (
                              <div className="det-section" style={{ marginTop: 12 }}>
                                {npsResponseRows(survey.responses, survey.questions || []).map(([question, answer]) => (
                                  <div className="det-row" key={question}>
                                    <span className="det-label">{question}</span>
                                    <span className="det-val">{answer}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="placeholder-copy" style={{ marginTop: 12 }}>
                                {surveyIsExpired(survey)
                                  ? 'Pesquisa expirada sem resposta do cliente.'
                                  : 'Pesquisa enviada, aguardando resposta do cliente.'}
                              </p>
                            )
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="placeholder-copy">
            {search.trim() ? 'Nenhuma pesquisa encontrada.' : 'Nenhuma pesquisa NPS disponível.'}
          </p>
        )}
      </section>
      </>
    );
  }

  const sectionLabel = COORDINATOR_SECTIONS.find(section => section.id === tab)?.label || TEXT.pending;
  const sectionDescription = tab === 'pending'
    ? 'Acompanhe seus relatórios enviados e retome os que precisam de correção.'
    : tab === 'approved'
      ? 'Consulte os relatórios aprovados e assinados dos projetos ativos.'
      : tab === 'archived'
        ? 'Consulte projetos concluídos e o histórico de relatórios arquivados.'
        : tab === 'nps'
          ? 'Acompanhe pesquisas pendentes, respondidas e expiradas.'
          : tab === 'estatisticas'
            ? 'Visualize indicadores operacionais e a alocação mensal da equipe.'
            : 'Gerencie os temas disponíveis para o DDS dos relatórios.';
  const searchableTab = tab === 'pending' || tab === 'approved' || tab === 'archived' || tab === 'nps';

  return (
    <RdoAppShell
      title={TEXT.coordinatorPanel}
      sectionLabel={sectionLabel}
      subNavigation={navigationSections}
    >
      <RdoSectionNavigation
        current={tab}
        sections={COORDINATOR_SECTIONS}
        ariaLabel="Seções do coordenador"
        onNavigate={setTab}
      />
      <main className="fv-ds rdo-role-page rdo-coordinator-page">
        <PageHeader
          title={sectionLabel}
          description={sectionDescription}
          actions={tab === 'pending' ? (
            <Button
              variant="primary"
              iconLeft={<AppIcon icon={DS_ICONS.plus} size="sm" />}
              onClick={handleNewReport}
            >
              Criar relatório
            </Button>
          ) : undefined}
        />
        {searchableTab ? (
          <Card className="rdo-role-toolbar" padding="sm">
            <div className="rdo-role-toolbar__controls">
              <SearchInput
                aria-label={`Buscar em ${tab === 'pending' ? 'pendentes' : tab === 'archived' ? 'arquivados' : tab === 'nps' ? 'pesquisas NPS' : 'aprovados'}`}
                placeholder={`Buscar em ${tab === 'pending' ? 'pendentes' : tab === 'archived' ? 'arquivados' : tab === 'nps' ? 'pesquisas NPS' : 'aprovados'}`}
                value={search}
                loading={tab !== 'nps' && reportsQuery.isSearching}
                onChange={setSearch}
              />
            </div>
          </Card>
        ) : null}
        {renderTabContent()}
      </main>
    </RdoAppShell>
  );
}
