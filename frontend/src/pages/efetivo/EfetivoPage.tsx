import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';

import { listPlanningJobRoles } from '../../api/efetivoPlanning';
import { getAllocationReviewPendingCount } from '../../api/allocationReview';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Card, Field, Select, Skeleton } from '../../components/ui/ds';
import { DateInput } from '../../components/ui/DateInput';
import { PageHeader } from '../../layout/PageHeader';
import { usePersistentSearch } from '../../hooks/usePersistentSearch';
import { addDateOnlyDays, parseDateOnly, todayDateOnly } from '../../utils/calendarGrid';
import { groupJobRoles } from '../../utils/jobRoleDisplay';
import { parsePlanningSection, setPlanningSectionParams, type EfetivoPlanningSection } from '../../utils/planningNavigation';
import { PROJECT_KANBAN_STAGES, type ProjectKanbanStage } from '../../utils/projectWorkflow';
import { parseGroupMode, parseShowFilter, parseViewMode, parseWeekStart, parseYearMonth } from './components/allocationReviewParams';
import { EfetivoAppShell, type EfetivoSectionDefinition } from './EfetivoAppShell';
import { EfetivoPlanningNovelty } from './EfetivoPlanningNovelty';
import { EfetivoSectionNavigation } from './EfetivoSectionNavigation';
import { EfetivoTutorial } from './EfetivoTutorial';
import { ProjectWorkflowNovelty } from './ProjectWorkflowNovelty';
import { canReviewAllocation, canSimulateTransport, canViewEfetivoModule } from '../../utils/allocationReviewAccess';
import { shouldShowTransportSimulationNovelty } from '../../utils/transportSimulationNovelty';
import './efetivo.css';
import './EfetivoPage.ds.css';
import './EfetivoDialogs.css';
import './EfetivoProductivityAdmin.ds.css';
import './EfetivoGuide.ds.css';

const AbsencesBoard = lazy(() => import('./components/AbsencesBoard').then(module => ({ default: module.AbsencesBoard })));
const AdministrationBoard = lazy(() => import('./components/AdministrationBoard').then(module => ({ default: module.AdministrationBoard })));
const AllocationReviewBoard = lazy(() => import('./components/AllocationReviewBoard').then(module => ({ default: module.AllocationReviewBoard })));
const AllocationReviewMonthView = lazy(() => import('./components/AllocationReviewMonthView').then(module => ({ default: module.AllocationReviewMonthView })));
const WorkSitesSection = lazy(() => import('./components/WorkSitesSection').then(module => ({ default: module.WorkSitesSection })));
// Tutoriais da Conferência: só carregam quando a seção está aberta para quem confere.
const AllocationReviewNovelty = lazy(() => import('./AllocationReviewNovelty').then(module => ({ default: module.AllocationReviewNovelty })));
const AllocationReviewVisitNovelty = lazy(() => import('./AllocationReviewVisitNovelty').then(module => ({ default: module.AllocationReviewVisitNovelty })));
const AllocationReviewLocationNovelty = lazy(() => import('./AllocationReviewLocationNovelty').then(module => ({ default: module.AllocationReviewLocationNovelty })));
const TransportSimulationBoard = lazy(() => import('./components/TransportSimulationBoard').then(module => ({ default: module.TransportSimulationBoard })));
const TransportSimulationNovelty = lazy(() => import('./TransportSimulationNovelty').then(module => ({ default: module.TransportSimulationNovelty })));
const AvailabilityBoard = lazy(() => import('./components/AvailabilityBoard').then(module => ({ default: module.AvailabilityBoard })));
const TeamBoard = lazy(() => import('./components/TeamBoard').then(module => ({ default: module.TeamBoard })));
const CollaboratorsBoard = lazy(() => import('./components/CollaboratorsBoard').then(module => ({ default: module.CollaboratorsBoard })));
const OperationalCalendar = lazy(() => import('./components/OperationalCalendar').then(module => ({ default: module.OperationalCalendar })));
const OverviewBoard = lazy(() => import('./components/OverviewBoard').then(module => ({ default: module.OverviewBoard })));
const ProductivityBoard = lazy(() => import('./components/ProductivityBoard').then(module => ({ default: module.ProductivityBoard })));
const ProjectWorkflowBoard = lazy(() => import('./components/ProjectWorkflowBoard').then(module => ({ default: module.ProjectWorkflowBoard })));

const SECTIONS: readonly EfetivoSectionDefinition[] = [
  { id: 'visao-geral', label: 'Visão geral', description: 'Capacidade, alocação e alertas do dia.' },
  { id: 'calendario', label: 'Calendário', description: 'Agenda operacional por dia, semana ou mês.' },
  { id: 'colaboradores', label: 'Colaboradores', description: 'Pessoas, funções, férias e afastamentos.' },
  { id: 'disponibilidade', label: 'Disponibilidade', description: 'Situação diária e necessidade de equipe no período.' },
  { id: 'quadro-equipes', label: 'Quadro de equipes', description: 'Rascunho visual de quem vai para cada obra.' },
  { id: 'evolucao', label: 'Evolução', description: 'Acompanhamento das etapas de cada missão.' },
  { id: 'produtividade', label: 'Produtividade', description: 'Indicadores realizados e evolução mensal.' },
  { id: 'conferencia', label: 'Conferência', description: 'Conferência semanal da alocação dos colaboradores.' },
  // Depois da Conferência: quem só confere alocação continua abrindo direto nela.
  { id: 'transporte', label: 'Simulador de transporte', description: 'Ônibus ou avião: compare a passagem somada às horas da equipe em viagem.' },
  { id: 'administracao', label: 'Administração', description: 'Regras, feriados e atividade do módulo.' }
];

function safeDate(value: string | null) {
  try { return value ? parseDateOnly(value).toISOString().slice(0, 10) : todayDateOnly(); } catch { return todayDateOnly(); }
}

export function EfetivoPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tutorialTrigger = useRef<(() => void) | null>(null);
  const canView = canViewEfetivoModule(user);
  const canReview = canReviewAllocation(user);
  const canSimulate = canSimulateTransport(user);
  // Decidido uma vez por usuário: o guia marca a novidade como vista ao abrir e não pode ser desmontado no meio.
  const showTransportNovelty = useMemo(() => canSimulate && shouldShowTransportSimulationNovelty(user?.id || ''), [canSimulate, user?.id]);
  // Quem tem só o papel de conferência vê só a seção Conferência (o restante exige leitura do Efetivo).
  const reviewPending = useQuery({ queryKey: ['allocation-review-pending'], queryFn: getAllocationReviewPendingCount, enabled: canReview, staleTime: 60_000 });
  const workSiteReconciliationsOpen = reviewPending.data?.workSiteReconciliationsOpen || 0;
  const reviewBadge = (reviewPending.data?.openWeeks.length || 0) + workSiteReconciliationsOpen;
  const visibleSections = useMemo(() => SECTIONS
    .filter(item => (item.id === 'conferencia' ? canReview : item.id === 'transporte' ? canSimulate : canView))
    .map(item => (item.id === 'conferencia' && reviewBadge ? { ...item, badge: reviewBadge } : item)), [canReview, canSimulate, canView, reviewBadge]);
  const requestedSection = parsePlanningSection(searchParams.get('section'));
  const section: EfetivoPlanningSection = visibleSections.some(item => item.id === requestedSection)
    ? requestedSection
    : visibleSections[0]?.id || 'visao-geral';
  const date = safeDate(searchParams.get('date'));
  const endDate = safeDate(searchParams.get('final') || addDateOnlyDays(date, 29));
  const availabilityView = searchParams.get('disponibilidadeView') === 'calendar' ? 'calendar' : 'kanban';
  const jobRoleId = searchParams.get('funcao') || undefined;
  const userSearchKey = user?.id || user?.username || 'anonymous';
  const [search, setSearch] = usePersistentSearch(`efetivo-collaborators-search:${userSearchKey}`, searchParams.get('search') || '');
  const calendarView = (['day', 'week', 'month'].includes(searchParams.get('view') || '') ? searchParams.get('view') : 'month') as 'day' | 'week' | 'month';
  const selectedDay = safeDate(searchParams.get('dia') || date);
  const selectedWorkflowProjectId = searchParams.get('projeto') || undefined;
  const selectedCollaboratorId = searchParams.get('colaborador') || undefined;
  const selectedAbsenceId = searchParams.get('ausencia') || undefined;
  const workflowStage = (PROJECT_KANBAN_STAGES.includes(searchParams.get('faseProjeto') as ProjectKanbanStage) ? searchParams.get('faseProjeto') : 'HANDOVER') as ProjectKanbanStage;
  const [workflowSearch, setWorkflowSearch] = usePersistentSearch(`efetivo-workflow-search:${userSearchKey}`, searchParams.get('busca') || '');
  const parsedWorkflowPage = Number(searchParams.get('pagina') || 1);
  const workflowPage = Number.isInteger(parsedWorkflowPage) && parsedWorkflowPage > 0 ? parsedWorkflowPage : 1;
  const adminTab = (['regras', 'conferencia', 'feriados', 'notificacoes', 'atividade'].includes(searchParams.get('adminTab') || '') ? searchParams.get('adminTab') : 'regras') as 'regras' | 'conferencia' | 'feriados' | 'notificacoes' | 'atividade';
  const canManage = user?.accountType === 'ADMIN' || Boolean(user?.moduleRoles?.includes('efetivo:manager'));
  const needsPositionFilters = canView && ['visao-geral', 'calendario', 'colaboradores', 'disponibilidade', 'quadro-equipes'].includes(section);
  const roles = useQuery({ queryKey: ['efetivo-planning-job-roles'], queryFn: listPlanningJobRoles, enabled: needsPositionFilters });
  const currentSection = visibleSections.find(item => item.id === section) || visibleSections[0] || SECTIONS[0];
  const reviewWeek = parseWeekStart(searchParams.get('semana'));
  const reviewShow = parseShowFilter(searchParams.get('mostrar'));
  const reviewGroup = parseGroupMode(searchParams.get('agrupar'));
  const reviewView = parseViewMode(searchParams.get('visao'));
  const reviewMonth = parseYearMonth(searchParams.get('mes'), reviewWeek);
  const setReviewView = useCallback((view: 'semana' | 'mes' | 'locais') => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      if (view === 'mes') {
        next.set('visao', 'mes');
        if (!next.get('mes')) next.set('mes', reviewMonth);
      } else if (view === 'locais') {
        // Locais das obras (feature 043): visão própria, sem semana nem mês.
        next.set('visao', 'locais');
        next.delete('mes');
      } else {
        next.delete('locais');
        next.delete('visao');
        next.delete('mes');
      }
      return next;
    }, { replace: false });
  }, [reviewMonth, setSearchParams]);
  const openReviewWeek = useCallback((weekStart: string) => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      next.delete('visao');
      next.delete('mes');
      next.set('semana', weekStart);
      return next;
    }, { replace: false });
  }, [setSearchParams]);
  const absencePrefill = searchParams.get('cadastrarAusencia') === '1' && selectedCollaboratorId
    ? { type: searchParams.get('tipo') || '', startDate: searchParams.get('de') || '', endDate: searchParams.get('ate') || '' }
    : undefined;

  const updateParam = useCallback((key: string, value?: string, replace = true) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value); else next.delete(key);
    setSearchParams(next, { replace });
  }, [setSearchParams]);
  const setPositionDate = useCallback((value: string) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set('date', value); else next.delete('date');
    const final = next.get('final');
    if (section === 'disponibilidade' && value && final && (final < value || final > addDateOnlyDays(value, 370))) {
      next.set('final', addDateOnlyDays(value, 29));
    }
    setSearchParams(next, { replace: true });
  }, [section, setSearchParams]);
  const setSection = useCallback((nextSection: EfetivoPlanningSection) => {
    // O blur do calendário pode confirmar uma data imediatamente antes do clique.
    setSearchParams(setPlanningSectionParams(new URLSearchParams(window.location.search), nextSection), { replace: true });
  }, [setSearchParams]);
  // Links antigos com buscas na URL continuam abrindo o recorte correto. Depois
  // da leitura inicial, a busca fica no estado da sessão, como nos Relatórios.
  useEffect(() => {
    if (!searchParams.has('search') && !searchParams.has('busca')) return;
    if (searchParams.has('search')) setSearch(searchParams.get('search') || '');
    if (searchParams.has('busca')) setWorkflowSearch(searchParams.get('busca') || '');
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      next.delete('search');
      next.delete('busca');
      return next;
    }, { replace: true });
  }, [searchParams, setSearch, setSearchParams, setWorkflowSearch]);
  const handleWorkflowSearchChange = useCallback((value: string) => {
    setWorkflowSearch(value);
    if (workflowPage > 1) updateParam('pagina');
  }, [setWorkflowSearch, updateParam, workflowPage]);
  // Atalhos entre painéis: troca de seção sem recarregar a página, preservando o parâmetro alvo.
  const goToSection = useCallback((nextSection: EfetivoPlanningSection, params: Record<string, string> = {}) => {
    const next = setPlanningSectionParams(new URLSearchParams(window.location.search), nextSection);
    for (const [key, value] of Object.entries(params)) next.set(key, value);
    setSearchParams(next, { replace: false });
  }, [setSearchParams]);
  return (
    <EfetivoAppShell currentSection={section} sections={visibleSections}>
      <main className="fv-ds efetivo-page efetivo-page-v2">
        <PageHeader
          title={currentSection.label}
          description={currentSection.description}
          breadcrumb={[{ label: 'Efetivo Operacional' }, { label: currentSection.label }]}
          actions={canView ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => tutorialTrigger.current?.()}
            >
              Ver tutorial
            </Button>
          ) : undefined}
        />

        <EfetivoSectionNavigation
          current={section}
          sections={visibleSections}
          onNavigate={setSection}
        />

        <section className="efetivo-page-v2__content" data-efetivo-content>
            {needsPositionFilters ? (
              <Card
                className="efetivo-position-filters"
                padding="sm"
                elevation="none"
                data-efetivo-planning-filters
              >
                <Field id="efetivo-position-date" label="Data de posição" optionalText="">
                  <span className="fv-control-shell fv-control-shell--sm">
                    <DateInput id="efetivo-position-date-control" className="fv-input" value={date} onCommit={setPositionDate} />
                  </span>
                </Field>
                {section === 'disponibilidade' ? (
                  <Field id="efetivo-final-date" label="Data final" optionalText="">
                    <span className="fv-control-shell fv-control-shell--sm">
                      <DateInput id="efetivo-final-date-control" className="fv-input" value={endDate} min={date} max={addDateOnlyDays(date, 370)} onCommit={value => updateParam('final', value)} />
                    </span>
                  </Field>
                ) : null}
                <Field id="efetivo-role-filter" label="Função" optionalText="">
                  <Select
                    size="sm"
                    value={jobRoleId || ''}
                    onChange={event => updateParam('funcao', event.target.value || undefined)}
                  >
                    <option value="">Todas as funções</option>
                    {groupJobRoles((roles.data || []).filter(item => (item.isAvailableInWorkforce ?? (item.isOperational || item.hasOperationalCollaborators))))
                      .map(role => (
                        <option value={role.id} key={role.id}>{role.name}</option>
                      ))}
                  </Select>
                </Field>
                <p>
                  {section === 'disponibilidade'
                    ? 'Situação diária e necessidade de equipe conforme o planejamento dos projetos.'
                    : section === 'quadro-equipes'
                      ? 'Rascunho para organizar equipes. Nada é gravado nas missões.'
                    : 'Planejamento oficial por dias úteis. A produtividade realizada continua baseada no Ponto Mais.'}
                </p>
              </Card>
            ) : null}
            <Suspense fallback={<Card padding="sm"><Skeleton height={160} /></Card>}>
            {section === 'visao-geral' ? <OverviewBoard date={date} jobRoleId={jobRoleId} onNavigate={goToSection} /> : null}
            {section === 'calendario' ? <OperationalCalendar date={date} view={calendarView} jobRoleId={jobRoleId} selectedDay={selectedDay} dayOpen={Boolean(searchParams.get('dia'))} onDayClose={() => updateParam('dia')} onDateChange={value => updateParam('date', value)} onViewChange={value => updateParam('view', value === 'month' ? undefined : value)} onDaySelect={value => updateParam('dia', value)} /> : null}
            {section === 'colaboradores' ? <><CollaboratorsBoard date={date} jobRoleId={jobRoleId} search={search} canManage={canManage} selectedCollaboratorId={selectedCollaboratorId} onSearchChange={setSearch} onCollaboratorSelect={value => updateParam('colaborador', value)} absencePrefill={absencePrefill} onAbsencePrefillDone={() => setSearchParams(current => { const next = new URLSearchParams(current); for (const key of ['cadastrarAusencia', 'tipo', 'de', 'ate']) next.delete(key); return next; }, { replace: true })} /><AbsencesBoard canManage={canManage} selectedAbsenceId={selectedAbsenceId} /></> : null}
            {section === 'disponibilidade' ? <AvailabilityBoard date={date} endDate={endDate} jobRoleId={jobRoleId} view={availabilityView} onViewChange={value => updateParam('disponibilidadeView', value === 'kanban' ? undefined : value)} /> : null}
            {section === 'quadro-equipes' ? <TeamBoard date={date} jobRoleId={jobRoleId} userKey={userSearchKey} canManage={canManage} /> : null}
            {section === 'evolucao' ? <ProjectWorkflowBoard canManage={canManage} search={workflowSearch} page={workflowPage} mobileStage={workflowStage} selectedProjectId={selectedWorkflowProjectId} onSearchChange={handleWorkflowSearchChange} onPageChange={value => updateParam('pagina', value > 1 ? String(value) : undefined)} onMobileStageChange={value => updateParam('faseProjeto', value === 'HANDOVER' ? undefined : value)} onProjectSelect={value => updateParam('projeto', value, false)} /> : null}
            {section === 'produtividade' ? <ProductivityBoard canManage={canManage} /> : null}
            {section === 'transporte' ? <TransportSimulationBoard /> : null}
            {section === 'conferencia' && reviewView === 'mes' ? (
              <AllocationReviewMonthView
                yearMonth={reviewMonth}
                search={searchParams.get('q') || ''}
                show={reviewShow}
                onShowChange={value => updateParam('mostrar', value === 'all' ? undefined : value)}
                onMonthChange={value => updateParam('mes', value, false)}
                onViewChange={setReviewView}
                onOpenWeek={openReviewWeek}
              />
            ) : null}
            {section === 'conferencia' && reviewView !== 'locais' && workSiteReconciliationsOpen > 0 ? (
              <Alert tone="info" title={`Há ${workSiteReconciliationsOpen} conciliação(ões) de local pendente(s)`}>
                O local de alguma obra não bate com onde as batidas confirmadas se concentram.{' '}
                <Button size="sm" variant="secondary" onClick={() => setSearchParams(current => {
                  const next = new URLSearchParams(current);
                  next.set('visao', 'locais');
                  next.set('locais', 'pendentes');
                  next.delete('mes');
                  return next;
                }, { replace: false })}>Ver conciliações</Button>
              </Alert>
            ) : null}
            {section === 'conferencia' && reviewView === 'locais' ? (
              <WorkSitesSection
                onViewChange={setReviewView}
                pendingOnly={searchParams.get('locais') === 'pendentes'}
                onPendingOnlyChange={value => updateParam('locais', value ? 'pendentes' : undefined)}
              />
            ) : null}
            {section === 'conferencia' && reviewView === 'semana' ? (
              <AllocationReviewBoard
                weekStart={reviewWeek}
                show={reviewShow}
                group={reviewGroup}
                search={searchParams.get('q') || ''}
                onWeekChange={value => updateParam('semana', value, false)}
                onShowChange={value => updateParam('mostrar', value === 'all' ? undefined : value)}
                onGroupChange={value => updateParam('agrupar', value === 'name' ? undefined : value)}
                onSearchChange={value => updateParam('q', value || undefined)}
                onViewChange={setReviewView}
              />
            ) : null}
            {section === 'administracao' ? <AdministrationBoard canManage={canManage} tab={adminTab} onTabChange={value => updateParam('adminTab', value === 'regras' ? undefined : value)} /> : null}
            </Suspense>
        </section>
      </main>
      <EfetivoTutorial userKey={user?.id || ''} ready={Boolean(user) && canView} goToSection={setSection} triggerRef={tutorialTrigger} />
      <EfetivoPlanningNovelty userId={canView ? user?.id || '' : ''} />
      {canReview && section === 'conferencia' ? (
        <Suspense fallback={null}>
          <AllocationReviewNovelty userId={user?.id || ''} enabled />
          <AllocationReviewVisitNovelty userId={user?.id || ''} enabled={reviewView === 'semana'} />
          <AllocationReviewLocationNovelty userId={user?.id || ''} enabled={reviewView === 'semana'} />
        </Suspense>
      ) : null}
      {showTransportNovelty ? (
        <Suspense fallback={null}><TransportSimulationNovelty userId={user?.id || ''} goToSection={setSection} /></Suspense>
      ) : null}
      <ProjectWorkflowNovelty userId={user?.id || ''} enabled={section === 'evolucao'} />
    </EfetivoAppShell>
  );
}
