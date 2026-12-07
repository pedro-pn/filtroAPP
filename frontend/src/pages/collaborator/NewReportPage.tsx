import { findProjectScopeOption, projectScopeOptions, projectWorkLocations } from '../../../../shared/modules/rdo-project-context.js';
import { cleaningChemicalSelectionLabel, hasRequiredCleaningChemicalProducts } from '../../../../shared/modules/rdo-material.js';
import { ReportServiceScopeField, ReportWorkLocationField } from '../../components/reports/ReportProjectFields';
import { ProjectSystemInput } from '../../components/projects/ProjectSystemInput';
import { Shell } from '../../layout/Shell';
import { TopBar } from '../../layout/TopBar';
import { handleHorizontalTabListKeyDown } from '../../utils/tabKeyboard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '../../auth/AuthContext';
import { accountPageStateFromPath } from '../../auth/moduleNavigation';
import { listDdsThemes } from '../../api/ddsThemes';
import { listReports } from '../../api/reports';
import { DraftSaveStatus, type DraftSaveStatusValue } from '../../components/reports/DraftSaveStatus';
import { NewReportSpecialConditions } from '../../components/reports/NewReportSpecialConditions';
import { useConfirmDialog } from '../../components/ui/useConfirmDialog';
import { RemoveIconButton } from '../../components/ui/RemoveIconButton';
import { HelpTip } from '../../components/ui/HelpTip';
import { PhotoCaptureNovelty } from '../../components/reports/PhotoCaptureNovelty';
import { RdoDdsNovelty } from '../../components/reports/RdoDdsNovelty';
import { ReportWorkforceNotices } from '../../components/reports/ReportWorkforceNotices';
import { ServiceCollaboratorsBlock, ServiceFields } from '../../components/reports/ServiceFields';
import { serviceTypeLabels } from '../../components/reports/serviceTypes';
import { AppIcon } from '../../components/icons/AppIcon';
import { RdoServicePromptModal, type RdoServicePromptMode } from '../../components/reports/RdoServicePromptModal';
import { UploadField } from '../../components/ui/UploadField';
import { ReportDateWarning } from '../../components/reports/ReportDateWarning';
import { reportDateDescribedBy } from '../../utils/reportDateWarning';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  ProgressSteps,
  Select,
  Switch,
  Textarea
} from '../../components/ui/ds';
import { DS_ICONS } from '../../components/ui/ds/icons';
import { clearStagedUploadDeletions, flushStagedUploadDeletions } from '../../components/ui/photoDeletionStaging';
import { useToast } from '../../components/ui/ToastContext';
import { useNewReportBootstrap } from '../../hooks/useBootstrap';
import { useDraftMutations, useDrafts } from '../../hooks/useDrafts';
import { useReportMutations } from '../../hooks/useReports';
import { useReportWorkforcePrefill } from '../../hooks/useReportWorkforcePrefill';
import { useStandbySuggestion } from '../../hooks/useStandbySuggestion';
import { internalStandbySpecialConditions } from '../../utils/internalStandby';
import { EMPTY_SAFETY_REFUSAL, safetyRefusalFormIssue, safetyRefusalSpecialConditions } from '../../utils/safetyRefusal';
import { AppShell } from '../../layout/AppShell';
import { createNavigationModel } from '../../layout/navigationModel';
import { PageHeader } from '../../layout/PageHeader';
import { useRdoStore } from '../../store/rdoStore';
import type { UploadedFile } from '../../api/uploads';
import type { ReportSummary } from '../../types/domain';
import type { PendingProjectService } from '../../utils/ongoingServices';
import { roleHomePath } from '../../auth/rolePath';
import { buildReportServicePayload, normalizeServiceType } from '../../utils/reportServicePayload';
import { buildContinuedServiceData, formServiceOngoingKeys, isPendingServiceFromLaterDay, pendingProjectServicesForDate, serviceEquipmentLabel } from '../../utils/ongoingServices';
import { requiresSystemType, systemTypeValue } from '../../utils/cleaningMeasurement';
import { isPressureHoseEquipment, isPressureHoseUnits, pressureHoseQuantity } from '../../utils/pressureHoseMeasurement';
import { dateInputValue, formatDateOnlyPtBr, todayDateOnly } from '../../utils/dateOnly';
import { canCreateServiceOnlyRdoReports, canReviewRdoReports } from '../../../../shared/modules/rdo-permissions.js';
import { sortProjects } from '../../utils/projectSort';
import { autosaveDraftTargetId, createDraftSaveQueue } from '../../utils/draftAutosave';
import { ApiClientError } from '../../api/client';
import { rdoWorkforceJustificationSchema } from '../../utils/rdoPlanningPrefill';
import { hubModulesForUser } from '../hubModules';
import { formatMinutes } from './newReportFormatting';
import './NewReportPage.css';
import { calculateReportOvertimeSummary, calculateWorkedMinutes, parseDurationToMinutes } from '../../utils/reportOvertime';
import { resolveAuthorizedReportSelection } from '../../auth/reportPermissions';
import { OperationalReportFormPage } from './OperationalReportFormPage';
import { AdequarAnotacaoButton } from '../../components/anotacoes/AdequarAnotacaoButton';

const TEXT = {
  addService: 'Adicionar serviço',
  atLeastOneCollaborator: 'Selecione ao menos um colaborador do turno diurno.',
  back: 'Voltar',
  dailyDescription: 'Descrição geral',
  departure: 'Saída',
  end: 'Fim',
  errorCreate: 'Não foi possível criar o relatório.',
  finalization: 'Finalização',
  header: 'Cabeçalho',
  invalidSession: 'Sessão inválida.',
  newReport: 'Novo relatório',
  nightTeam: 'Equipe noturna',
  noService: 'Nenhum serviço adicionado.',
  photos: 'Fotos de registro',
  projectTimeRequired: 'Preencha projeto, data e horários antes de enviar.',
  projectWithoutLeader: 'Este projeto não possui líder cadastrado. O relatório ficará sem assinatura do líder.',
  duplicateReportDate: 'Já existe um RDO deste projeto para esta data. Escolha outra data para continuar.',
  duplicateReportDateChecking: 'Verificando se já existe RDO para esta data...',
  remove: 'Remover',
  select: 'Selecione',
  service: 'Serviço',
  services: 'Serviços',
  start: 'Início',
  next: 'Próximo →',
  submit: 'Enviar relatório ✓',
  specialConditions: 'Condições especiais',
  identification: 'Identificação',
  schedules: 'Horários',
  serviceOnly: 'Somente serviço',
  serviceOnlyHint: 'Cria relatórios de serviço sem gerar um RDO de obra. Ao enviar, os relatórios são aprovados e liberados diretamente para o cliente.'
};

const serviceTypeModalOptions = [
  { type: 'limpeza', icon: DS_ICONS.serviceChemical, name: 'Limpeza química' },
  { type: 'pressao', icon: DS_ICONS.servicePressure, name: 'Teste de pressão' },
  { type: 'filtragem', icon: DS_ICONS.serviceFilter, name: 'Filtragem' },
  { type: 'flushing', icon: DS_ICONS.serviceFlushing, name: 'Flushing' },
  { type: 'mecanica', icon: DS_ICONS.serviceMechanical, name: 'Limpeza mecânica' },
  { type: 'inibicao', icon: DS_ICONS.serviceInhibition, name: 'Inibição' },
] as const;

const rdoSteps = [TEXT.header, TEXT.services, TEXT.finalization];
const serviceOnlySteps = [TEXT.header, TEXT.services];
const serviceOnlySupportedTypes = new Set(['limpeza', 'pressao', 'filtragem', 'flushing', 'mecanica']);
type ReportServiceSummary = NonNullable<ReportSummary['services']>[number];

function stringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item)) : [];
}

function sameStringSet(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const bSet = new Set(b);
  return a.every((item) => bSet.has(item));
}

export function NewReportPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const permissions = user?.reportEmissionPermissions || [];
  const selection = resolveAuthorizedReportSelection(permissions, searchParams.get('tipo'));

  if (!user) return null;
  if (selection && selection !== 'obra') {
    return <OperationalReportFormPage mode={selection} />;
  }
  if (selection === 'obra') return <SiteRdoFormPage />;

  return (
    <Shell>
      <TopBar title="Novo relatório" subtitle={user.name} showLogo />
      <main className="page-scroll operational-empty-state">
        <section className="page-card">
          <div className="section-title">Emissão não autorizada</div>
          <p className="placeholder-copy">
            Sua conta não possui a permissão necessária para este relatório.
          </p>
          <button className="secondary-button" type="button" onClick={() => navigate('/modulos')}>
            Voltar aos módulos
          </button>
        </section>
      </main>
    </Shell>
  );
}

function SiteRdoFormPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const bootstrapQuery = useNewReportBootstrap();
  const reportMutations = useReportMutations();
  const draftsQuery = useDrafts(bootstrapQuery.data?.drafts, bootstrapQuery.isError);
  const draftMutations = useDraftMutations();
  const createDraftAsync = draftMutations.createDraft.mutateAsync;
  const updateDraftAsync = draftMutations.updateDraft.mutateAsync;
  const draftSaveTimerRef = useRef<number | null>(null);
  const lastAutoSaveSignatureRef = useRef('');
  const isSubmittingRef = useRef(false);
  const draftEditorMountedRef = useRef(false);
  const [draftSaveQueue] = useState(createDraftSaveQueue);

  useEffect(() => {
    draftEditorMountedRef.current = true;
    draftSaveQueue.resume();
    return () => {
      draftEditorMountedRef.current = false;
      void draftSaveQueue.pause();
    };
  }, [draftSaveQueue]);

  const {
    serviceOnly,
    projectId,
    reportDate,
    workLocation,
    arrivalTime,
    departureTime,
    lunchBreak,
    collaboratorIds,
    nightCollaboratorIds,
    standby,
    noturno,
    standbyDuration,
    standbyMotivo,
    standbySuggestionReview,
    internalStandby,
    internalStandbyDuration,
    internalStandbyMotivo,
    safetyRefusal,
    noturnoStart,
    noturnoEnd,
    noturnoInterval,
    ddsDay,
    ddsDayStart,
    ddsDayEnd,
    ddsDayThemes,
    ddsNight,
    ddsNightStart,
    ddsNightEnd,
    ddsNightThemes,
    overtimeReason,
    workforceJustification,
    dailyDescription,
    generalUploads,
    services,
    setDraftId,
    setHeaderField,
    setCollaborators,
    setNightCollaborators,
    addDdsTheme,
    removeDdsTheme,
    setGeneralUploads,
    addService,
    updateService,
    removeService,
    reset
  } = useRdoStore();

  const showToast = useToast();
  const { confirm, confirmDialog } = useConfirmDialog();
  const [step, setStep] = useState(0);
  const [servicePrompt, setServicePrompt] = useState<{ mode: RdoServicePromptMode; prompted: boolean; nonce: number } | null>(null);
  // O seletor abre sozinho só na primeira entrada na etapa Serviços sem nenhum serviço; depois
  // disso fica a cargo do botão "Adicionar serviço" e da confirmação ao avançar sem serviço.
  const serviceAutoPromptDoneRef = useRef(false);
  const [noServiceAcknowledged, setNoServiceAcknowledged] = useState(false);
  const [invalidTarget, setInvalidTarget] = useState<string | null>(null);
  const [ddsNoveltyActive, setDdsNoveltyActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draftSaveStatus, setDraftSaveStatus] = useState<DraftSaveStatusValue>('idle');
  const canCreateServiceOnly = canCreateServiceOnlyRdoReports(user);
  const canCreateReportWithoutLeader = user?.role === 'MANAGER' || user?.role === 'COORDINATOR';
  const canReview = canReviewRdoReports(user);
  const effectiveServiceOnly = canCreateServiceOnly && serviceOnly;
  const standbyReview = useStandbySuggestion({
    input: { dailyDescription, services, arrivalTime, departureTime, lunchBreak, noturno, noturnoStart, noturnoEnd, noturnoInterval, standby, standbyDuration, standbyMotivo, internalStandby, internalStandbyDuration, internalStandbyMotivo, standbySuggestionReview },
    scope: `new:${projectId}:${reportDate}`,
    enabled: !effectiveServiceOnly,
    disabled: isSubmitting,
    reviewer: canReview,
    onApply: fields => useRdoStore.setState(fields)
  });
  const steps = effectiveServiceOnly ? serviceOnlySteps : rdoSteps;
  const navigationModules = useMemo(() => hubModulesForUser(user), [user]);
  const navigation = useMemo(
    () => createNavigationModel({ modules: navigationModules, pathname: location.pathname }),
    [location.pathname, navigationModules]
  );
  const profileInitials = user?.name
    ? user.name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0].toUpperCase())
        .join('')
    : 'U';

  const projects = useMemo(() => sortProjects((bootstrapQuery.data?.projects || []).filter(project => project.serviceCategory !== 'RENTAL'), 'asc'), [bootstrapQuery.data?.projects]);
  const collaborators = (bootstrapQuery.data?.collaborators || []).filter((item) => item.isActive);
  const ddsThemesQuery = useQuery({
    queryKey: ['dds-themes'],
    queryFn: () => listDdsThemes(),
    staleTime: 60_000
  });
  const ddsThemes = ddsThemesQuery.data || [];
  const units = bootstrapQuery.data?.units || [];
  const manometers = bootstrapQuery.data?.manometers || [];
  const serviceCollaboratorOptions = useMemo(() => {
    const ids = Array.from(new Set([...collaboratorIds, ...nightCollaboratorIds]));
    return ids
      .map((id) => {
        const collaborator = collaborators.find((item) => item.id === id);
        return collaborator ? { id: collaborator.id, name: collaborator.name } : null;
      })
      .filter((item): item is { id: string; name: string } => Boolean(item));
  }, [collaboratorIds, nightCollaboratorIds, collaborators]);
  const serviceCollaboratorOptionIds = useMemo(() => serviceCollaboratorOptions.map((item) => item.id), [serviceCollaboratorOptions]);
  const previousServiceCollaboratorOptionIdsRef = useRef<string[]>([]);

  const selectedProject = useMemo(() => (bootstrapQuery.data?.projects || []).find((project) => project.id === projectId) || null, [projectId, bootstrapQuery.data?.projects]);
  const unavailableProject = user?.role === 'COLLABORATOR' && bootstrapQuery.isSuccess && !selectedProject?.isActive;
  const scopeOptions = useMemo(() => projectScopeOptions(selectedProject), [selectedProject]);
  const workLocations = useMemo(() => projectWorkLocations(selectedProject), [selectedProject]);
  const effectiveWorkLocation = workLocations.length === 1 ? workLocations[0] : workLocations.includes(workLocation) ? workLocation : '';
  const selectedProjectHasLeader = Boolean(selectedProject?.operatorId || selectedProject?.operator);
  const showProjectWithoutLeaderWarning = canCreateReportWithoutLeader && Boolean(selectedProject) && !selectedProjectHasLeader;
  const serviceOptions = useMemo(() => {
    const allowed = effectiveServiceOnly ? serviceTypeModalOptions.filter((option) => serviceOnlySupportedTypes.has(option.type)) : serviceTypeModalOptions;
    return allowed.filter((option) => option.type !== 'inibicao' || selectedProject?.inhibitionServiceEnabled === true);
  }, [effectiveServiceOnly, selectedProject?.inhibitionServiceEnabled]);
  const backPath = roleHomePath(user?.role);

  function handleProjectChange(nextProjectId: string) {
    const nextProject = projects.find((project) => project.id === nextProjectId) || null;
    if ((projectId || '') !== nextProjectId) {
      setHeaderField('workLocation', '');
      setCollaborators([]);
      setNightCollaborators([]);
      setHeaderField('workforceJustification', '');
      previousServiceCollaboratorOptionIdsRef.current = [];
      for (const service of services) {
        updateService(service.id, { __scopeKey: '', __scopeName: null });
        if (normalizeServiceType(service.type) === 'inibicao') continue;
        if (stringArray(service.data.serviceCollaboratorIds).length) {
          updateService(service.id, { serviceCollaboratorIds: [] });
        }
      }
    }
    setHeaderField('projectId', nextProjectId || null);
    if (canCreateReportWithoutLeader && nextProject && !nextProject.operatorId && !nextProject.operator) {
      showToast(TEXT.projectWithoutLeader, 'info');
    }
  }

  // Fetch the summarized project history for service continuity and duplicate checks.
  const lastProjectReportQuery = useQuery({
    queryKey: ['reports', 'last-project', projectId],
    queryFn: () => listReports({ projectId: projectId!, summary: true }),
    enabled: !!projectId,
    staleTime: 30_000
  });

  const projectHistoryReports = useMemo(() => (lastProjectReportQuery.data || [])
    .filter(report => report.reportType === 'RDO' && report.projectId === projectId && !report.deletedAt),
  [lastProjectReportQuery.data, projectId]);
  const projectReports = useMemo(() => {
    const cutoffDay = reportDate ? dateInputValue(reportDate) : todayDateOnly();
    return projectHistoryReports.filter(report => dateInputValue(report.reportDate || report.createdAt) <= cutoffDay)
      .sort((a, b) => new Date(b.reportDate).getTime() - new Date(a.reportDate).getTime());
  }, [projectHistoryReports, reportDate]);
  const lastReport = projectReports[0] || null;
  const { planningContext, absenceConflicts, serverHoliday, collaboratorPrefillSource, missionSuggestionCollaboratorIds, canApplyMissionSuggestion, markCollaboratorsTouched, applyMissionSuggestion, dismissMissionSuggestion } = useReportWorkforcePrefill({
    projectId,
    reportDate,
    collaboratorIds,
    effectiveServiceOnly,
    historicalLastReport: lastReport,
    historyLoaded: lastProjectReportQuery.isSuccess,
    setCollaborators
  });
  const collaboratorsPrefilled = Boolean(collaboratorPrefillSource);
  const duplicateReportForDate = useMemo(() => {
    if (effectiveServiceOnly || !projectId || !reportDate) return null;
    const selectedDate = reportDate.slice(0, 10);
    return (lastProjectReportQuery.data || []).find((report) => report.reportType === 'RDO' && report.projectId === projectId && !report.deletedAt && String(report.reportDate || '').slice(0, 10) === selectedDate) || null;
  }, [effectiveServiceOnly, lastProjectReportQuery.data, projectId, reportDate]);
  const isCheckingDuplicateReportDate = !effectiveServiceOnly && !!projectId && !!reportDate && lastProjectReportQuery.isLoading;

  const pendingProjectServices = useMemo(() => pendingProjectServicesForDate(
    projectHistoryReports, reportDate || todayDateOnly(), canReview
  ), [canReview, projectHistoryReports, reportDate]);
  const visiblePendingProjectServices = useMemo(() => {
    const activeKeys = new Set(services.flatMap(service => formServiceOngoingKeys(service.data || {})));
    return pendingProjectServices.filter(item => !activeKeys.has(item.key));
  }, [pendingProjectServices, services]);

  useEffect(() => {
    if (!effectiveServiceOnly && !lunchBreak) setHeaderField('lunchBreak', '01:00:00');
  }, [effectiveServiceOnly, lunchBreak, setHeaderField]);

  useEffect(() => {
    if (!projectId || !noturno || nightCollaboratorIds.length > 0) return;
    const noturnoDetails = lastReport?.specialConditions?.noturnoDetails;
    if (!noturnoDetails || typeof noturnoDetails !== 'object' || Array.isArray(noturnoDetails)) return;
    const ids = Array.isArray((noturnoDetails as Record<string, unknown>).collaboratorIds) ? ((noturnoDetails as Record<string, unknown>).collaboratorIds as unknown[]).filter((id): id is string => typeof id === 'string') : [];
    if (ids.length) setNightCollaborators(ids);
  }, [projectId, noturno, nightCollaboratorIds.length, lastReport, setNightCollaborators]);

  useEffect(() => {
    const previousIds = previousServiceCollaboratorOptionIdsRef.current;
    previousServiceCollaboratorOptionIdsRef.current = serviceCollaboratorOptionIds;
    if (!serviceCollaboratorOptionIds.length || sameStringSet(previousIds, serviceCollaboratorOptionIds)) return;

    const available = new Set(serviceCollaboratorOptionIds);
    for (const service of services) {
      if (normalizeServiceType(service.type) === 'inibicao') continue;
      const selected = stringArray(service.data.serviceCollaboratorIds);
      const selectedHadRemovedCollaborator = selected.some((id) => !available.has(id));
      const selectedFollowedPreviousShift = previousIds.length > 0 && sameStringSet(selected, previousIds);
      const nextSelected = !selected.length || selectedFollowedPreviousShift ? serviceCollaboratorOptionIds : selectedHadRemovedCollaborator ? selected.filter((id) => available.has(id)) : selected;
      const fallbackSelected = nextSelected.length ? nextSelected : serviceCollaboratorOptionIds;
      if (!sameStringSet(selected, fallbackSelected)) {
        updateService(service.id, { serviceCollaboratorIds: fallbackSelected });
      }
    }
  }, [serviceCollaboratorOptionIds, services, updateService]);

  function continueService(service: ReportServiceSummary, ongoingKey: string) {
    addService(normalizeServiceType(service.serviceType), buildContinuedServiceData(service, ongoingKey));
  }

  async function handleDeletePendingService(sourceReport: ReportSummary, service: ReportServiceSummary) {
    if (user?.role !== 'MANAGER') return;
    const confirmed = await confirm({
      title: 'Excluir serviço em andamento?',
      description: 'O serviço é removido do RDO de origem e deixa de aparecer como pendente para todos os usuários do projeto.',
      highlight: `${serviceTypeLabels[normalizeServiceType(service.serviceType || '')] || service.serviceType} · RDO ${sourceReport.sequenceNumber || '---'}`,
      confirmLabel: 'Excluir serviço'
    });
    if (!confirmed) return;
    try {
      await reportMutations.deleteService.mutateAsync({ reportId: sourceReport.id, serviceId: service.id });
      showToast('Serviço excluído.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Não foi possível excluir o serviço.', 'error');
    }
  }

  function openServicePicker(mode: RdoServicePromptMode, prompted = false) {
    setServicePrompt({ mode, prompted, nonce: Date.now() });
  }

  function handleContinueSelectedServices(items: PendingProjectService[]) {
    items.forEach(({ service, key }) => continueService(service, key));
    setServicePrompt(null);
  }

  // "Não houve serviço hoje" já responde à etapa Serviços: leva direto à Finalização.
  function handleNoServiceToday() {
    setNoServiceAcknowledged(true);
    setServicePrompt(null);
    setInvalidTarget(null);
    setStep(2);
  }

  const promptablePendingServices = effectiveServiceOnly ? [] : visiblePendingProjectServices;
  const pendingServicesLoading = !!projectId && lastProjectReportQuery.isLoading;
  // Dia inteiro em standby (tempo de standby cobre todo o período trabalhado, diurno + noturno,
  // descontados os intervalos): não há serviço a registrar, então nenhum lembrete é exibido.
  const fullDayStandby = useMemo(() => {
    if (effectiveServiceOnly || (!standby && !internalStandby)) return false;
    // Pausas do cliente e por nossa conta somadas: o dia parado por qualquer causa não tem serviço.
    const standbyMinutes = (standby ? parseDurationToMinutes(standbyDuration) : 0)
      + (internalStandby ? parseDurationToMinutes(internalStandbyDuration) : 0);
    const workedMinutes = calculateWorkedMinutes(arrivalTime, departureTime, lunchBreak)
      + (noturno ? calculateWorkedMinutes(noturnoStart, noturnoEnd, noturnoInterval) : 0);
    return standbyMinutes > 0 && workedMinutes > 0 && standbyMinutes >= workedMinutes;
  }, [arrivalTime, departureTime, effectiveServiceOnly, lunchBreak, noturno, noturnoEnd, noturnoInterval, noturnoStart, standby, standbyDuration, internalStandby, internalStandbyDuration]);
  const remindMissingService = !effectiveServiceOnly && !services.length && !noServiceAcknowledged && !fullDayStandby;

  useEffect(() => {
    if (step !== 1 || serviceAutoPromptDoneRef.current) return;
    if (services.length || fullDayStandby) {
      serviceAutoPromptDoneRef.current = true;
      return;
    }
    // Espera o histórico do projeto para decidir entre "serviços em andamento" e o seletor de tipo.
    if (pendingServicesLoading) return;
    serviceAutoPromptDoneRef.current = true;
    openServicePicker(promptablePendingServices.length ? 'ongoing' : 'types', true);
  }, [step, services.length, fullDayStandby, pendingServicesLoading, promptablePendingServices.length]);

  function handleContinueServices() {
    if (!pendingProjectServices.length) return;
    visiblePendingProjectServices.forEach(({ service, key }) => continueService(service, key));
  }

  const overtimeSummary = useMemo(
    () =>
      calculateReportOvertimeSummary({
        policy: selectedProject,
        reportDate,
        arrivalTime,
        departureTime,
        lunchBreak,
        nightEnabled: noturno,
        nightArrivalTime: noturnoStart,
        nightDepartureTime: noturnoEnd,
        nightBreak: noturnoInterval,
        isHoliday: serverHoliday
      }),
    [arrivalTime, departureTime, lunchBreak, noturno, noturnoEnd, noturnoInterval, noturnoStart, reportDate, selectedProject, serverHoliday]
  );

  const overtimeLines = [
    `Turno diurno: trabalhado ${formatMinutes(overtimeSummary.daytimeWorkedMinutes)} | extra ${formatMinutes(overtimeSummary.daytimeOvertimeMinutes)}`,
    ...(noturno || overtimeSummary.nighttimeWorkedMinutes
      ? [`Turno noturno: trabalhado ${formatMinutes(overtimeSummary.nighttimeWorkedMinutes)} | extra ${formatMinutes(overtimeSummary.nighttimeOvertimeMinutes)}`]
      : []),
    overtimeSummary.expectedMinutes
      ? `Jornada de referência: ${formatMinutes(overtimeSummary.expectedMinutes)}${overtimeSummary.isHoliday ? ' | feriado detectado' : ''}`
      : overtimeSummary.isHoliday
        ? 'Feriado detectado: todo o período trabalhado será considerado hora extra.'
        : 'Data com regime integral de hora extra conforme configuração do projeto.'
  ];

  function addCollaboratorById(id: string, night = false) {
    if (!id) return;
    if (night) {
      setNightCollaborators(Array.from(new Set([...nightCollaboratorIds, id])));
      return;
    }
    markCollaboratorsTouched();
    setCollaborators(Array.from(new Set([...collaboratorIds, id])));
  }

  function removeCollaboratorFromList(id: string, night = false) {
    if (night) {
      setNightCollaborators(nightCollaboratorIds.filter(item => item !== id));
      return;
    }
    markCollaboratorsTouched();
    setCollaborators(collaboratorIds.filter(item => item !== id));
  }

  function renderCollaboratorList(ids: string[], night = false) {
    if (!ids.length) {
      return <div className="colab-empty">Nenhum colaborador adicionado.</div>;
    }

    return ids.map(id => {
      const item = collaborators.find(candidate => candidate.id === id);
      const roleName = item?.jobRole?.name || item?.role || 'Cargo não informado';
      return (
        <Badge
          className="rdo-person-badge"
          key={`${night ? 'night' : 'day'}-${id}`}
          tone="brand"
          onRemove={() => removeCollaboratorFromList(id, night)}
          removeLabel={`Remover ${item?.name || id}`}
        >
          <span className="colab-tag-copy">
            <span>{item?.name || id}</span>
            <small className="colab-tag-role">{roleName}</small>
          </span>
        </Badge>
      );
    });
  }

  function fieldState(target: string) {
    return invalidTarget === target ? 'field-group field-invalid' : 'field-group';
  }

  function serviceInvalidKey(serviceId: string) {
    if (!invalidTarget?.startsWith(`${serviceId}:`)) return null;
    return invalidTarget.slice(serviceId.length + 1);
  }

  function serviceFieldState(serviceId: string, key: string) {
    return invalidTarget === `${serviceId}:${key}` ? 'field-group field-invalid' : 'field-group';
  }

  function failRequired(label: string, target: string, targetStep: number) {
    return failValidation(`Preencha o campo obrigatório: ${label}.`, target, targetStep);
  }

  function failValidation(message: string, target: string, targetStep: number) {
    setStep(targetStep);
    setInvalidTarget(target);
    showToast(message, 'error');
    window.setTimeout(() => {
      const [serviceId] = target.split(':');
      const selectors = target.includes(':') ? [`[data-invalid-target="${target}"]`, `[data-service-id="${serviceId}"] .field-invalid input`, `[data-service-id="${serviceId}"] .field-invalid select`, `[data-service-id="${serviceId}"] .field-invalid textarea`, `[data-service-id="${serviceId}"] .field-invalid`, `[data-service-id="${serviceId}"]`] : [`[data-invalid-target="${target}"]`];
      const element = selectors.map((selector) => document.querySelector(selector)).find(Boolean) as HTMLElement | null;
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (element && typeof element.focus === 'function') element.focus({ preventScroll: true });
    }, 120);
    return false;
  }

  function hasText(value: unknown) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function hasStringItem(value: unknown) {
    return Array.isArray(value) && value.some((item) => typeof item === 'string' && item.trim());
  }

  function hasTextOrStringItem(value: unknown) {
    return hasText(value) || hasStringItem(value);
  }

  function hasValidTubes(value: unknown) {
    return (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((item) => {
        if (!item || typeof item !== 'object') return false;
        const row = item as Record<string, unknown>;
        return hasText(row.d) && hasText(row.c);
      })
    );
  }

  function isNoValue(value: unknown) {
    if (Array.isArray(value)) value = value[0];
    return (
      String(value || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '') === 'nao'
    );
  }

  function serviceRequiresTubes(type: string, data: Record<string, unknown>) {
    if (type === 'limpeza') {
      const raw = data.limpezaTubulacao || data['Limpeza de tubulação?'] || data['Limpeza de tubulacao?'];
      return !isNoValue(raw);
    }
    if (type === 'flushing') {
      const raw = data.flushingTubulacao || data['Flushing em tubulação?'] || data['Flushing em tubulacao?'];
      return !isNoValue(raw);
    }
    if (type === 'pressao') return !isPressureHoseUnits(data) && pressureTestedEquipmentValue(data) !== 'outro';
    return false;
  }

  function pressureTestedEquipmentValue(data: Record<string, unknown>) {
    if (isPressureHoseEquipment(data)) return 'mangueira';
    const raw = String(data.equipamentoTestado || data['Equipamento testado'] || '').trim();
    if (raw === 'mangueira' || raw === 'Mangueiras') return 'mangueira';
    if (raw === 'outro' || raw === 'Outro') return 'outro';
    return 'tubulacao';
  }

  function pressureTubeItemLabel(data: Record<string, unknown>) {
    const value = pressureTestedEquipmentValue(data);
    if (value === 'mangueira') return 'mangueira';
    if (value === 'outro') return 'item testado';
    return 'tubulação';
  }

  function validateHeader() {
    if (!projectId) return failRequired('Projeto', 'header:projectId', 0);
    if (unavailableProject) return failValidation('Selecione um projeto ativo. Projetos arquivados permitem apenas visualizar relatórios.', 'header:projectId', 0);
    if (!reportDate) return failRequired('Data do relatório', 'header:reportDate', 0);
    if (isCheckingDuplicateReportDate) return failValidation(TEXT.duplicateReportDateChecking, 'header:reportDate', 0);
    if (duplicateReportForDate) return failValidation(TEXT.duplicateReportDate, 'header:reportDate', 0);
    if (!effectiveServiceOnly && workLocations.length > 1 && !effectiveWorkLocation) return failRequired('Local da obra', 'header:workLocation', 0);
    if (effectiveServiceOnly) {
      if (!collaboratorIds.length) return failRequired('Colaboradores', 'header:collaborators', 0);
      return true;
    }
    if (!arrivalTime) return failRequired('Chegada', 'header:arrivalTime', 0);
    if (!departureTime) return failRequired('Saída', 'header:departureTime', 0);
    if (!lunchBreak) return failRequired('Intervalo de almoço', 'header:lunchBreak', 0);
    if (!collaboratorIds.length) return failRequired('Colaboradores', 'header:collaborators', 0);
    if (
      !rdoWorkforceJustificationSchema.safeParse({
        requiresJustification: absenceConflicts.length > 0,
        workforceJustification
      }).success
    ) {
      return failRequired('Justificativa de trabalho durante afastamento', 'header:workforceJustification', 0);
    }
    if (standby && !standbyDuration) return failRequired('Tempo total (standby)', 'header:standbyDuration', 0);
    if (standby && !standbyMotivo.trim()) return failRequired('Motivo (standby)', 'header:standbyMotivo', 0);
    if (internalStandby && !internalStandbyDuration) return failRequired('Tempo total (pausa por nossa conta)', 'header:internalStandbyDuration', 0);
    if (internalStandby && !internalStandbyMotivo.trim()) return failRequired('Motivo (pausa por nossa conta)', 'header:internalStandbyMotivo', 0);
    if (noturno && !noturnoStart) return failRequired('Início (noturno)', 'header:noturnoStart', 0);
    if (noturno && !noturnoEnd) return failRequired('Término (noturno)', 'header:noturnoEnd', 0);
    if (noturno && !noturnoInterval) return failRequired('Intervalo noturno', 'header:noturnoInterval', 0);
    if (noturno && !nightCollaboratorIds.length) return failRequired('Colaboradores noturnos', 'header:nightCollaborators', 0);
    if (ddsDay && !ddsDayStart) return failRequired('Início (DDS)', 'header:ddsDayStart', 0);
    if (ddsDay && !ddsDayEnd) return failRequired('Término (DDS)', 'header:ddsDayEnd', 0);
    if (ddsDay && !ddsDayThemes.length) return failRequired('Temas do DDS', 'header:ddsDayThemes', 0);
    if (noturno && ddsNight && !ddsNightStart) return failRequired('Início (DDS noturno)', 'header:ddsNightStart', 0);
    if (noturno && ddsNight && !ddsNightEnd) return failRequired('Término (DDS noturno)', 'header:ddsNightEnd', 0);
    if (noturno && ddsNight && !ddsNightThemes.length) return failRequired('Temas do DDS noturno', 'header:ddsNightThemes', 0);
    const refusalIssue = safetyRefusalFormIssue(safetyRefusal, collaboratorIds, noturno ? nightCollaboratorIds : []);
    if (refusalIssue) return failValidation(refusalIssue.message, refusalIssue.target, 0);
    return true;
  }

  function validateServices() {
    if (!services.length) {
      if (effectiveServiceOnly) return failRequired('Serviço', 'services:empty', 1);
      return true;
    }

    for (const service of services) {
      const data = service.data || {};
      const type = normalizeServiceType(service.type);
      const target = (key: string) => `${service.id}:${key}`;

      if (effectiveServiceOnly && !serviceOnlySupportedTypes.has(type)) {
        return failRequired('Tipo de serviço com relatório independente disponível', target('serviceType'), 1);
      }
      if (!effectiveServiceOnly && scopeOptions.length > 1 && !findProjectScopeOption(scopeOptions, data.__scopeKey)) return failRequired('Escopo', target('__scopeKey'), 1);
      if (!hasText(data.equipmentId)) return failRequired(type === 'inibicao' ? 'Embarcação' : 'Equipamento(s)', target('equipmentId'), 1);
      if (!hasText(data.system)) return failRequired('Sistema', target('system'), 1);
      if (!hasText(data.startTime)) return failRequired('Hora de início', target('startTime'), 1);
      if (!hasText(data.endTime)) return failRequired('Hora de término/pausa', target('endTime'), 1);
      if (type !== 'inibicao' && !hasStringItem(data.serviceCollaboratorIds)) return failRequired('Colaboradores do serviço', target('serviceCollaboratorIds'), 1);
      if (!effectiveServiceOnly && typeof data.finalized !== 'boolean') return failRequired('Serviço finalizado', target('finalized'), 1);
      if (!hasStringItem(data.etapas)) return failRequired('Etapas realizadas no dia', target('etapas'), 1);
      if (type === 'inibicao' && !hasText(data.steps)) return failRequired('Steps', target('steps'), 1);
      if (type === 'inibicao' && !hasStringItem(data.tipoRelatorio)) return failRequired('Tipo de relatório', target('tipoRelatorio'), 1);

      const pressureTestedEquipment = type === 'pressao' ? pressureTestedEquipmentValue(data) : '';
      if (type === 'pressao' && pressureTestedEquipment === 'outro' && !hasText(data.equipamentoTestadoOutro)) {
        return failRequired('Outro equipamento testado', target('equipamentoTestadoOutro'), 1);
      }
      const requiresMaterial = ['limpeza', 'mecanica', 'inibicao'].includes(type) || (type === 'pressao' && pressureTestedEquipment === 'tubulacao');
      if (requiresMaterial && !hasText(data.material)) {
        return failRequired(type === 'mecanica' ? 'Material do equipamento' : 'Material da tubulação', target('material'), 1);
      }
      if (serviceRequiresTubes(type, data) && !hasValidTubes(data.tubes)) {
        return failRequired(`Diâmetro e comprimento de cada ${type === 'pressao' ? pressureTubeItemLabel(data) : 'tubulação'}`, target('tubes'), 1);
      }
      if (requiresSystemType(type, data) && !hasText(systemTypeValue(data))) {
        return failRequired('Tipo de sistema', target('tipoSistema'), 1);
      }

      if (type === 'limpeza') {
        if (!hasRequiredCleaningChemicalProducts(data)) {
          return failRequired(cleaningChemicalSelectionLabel(data), target('chemicalProducts'), 1);
        }
        if (!hasStringItem(data.metodos)) return failRequired('Método de limpeza', target('metodos'), 1);
        if (!hasTextOrStringItem(data.ulq)) return failRequired('Unidade de Limpeza Química', target('ulq'), 1);
        if (!hasStringItem(data.local)) return failRequired('Local de limpeza', target('local'), 1);
        if (!hasStringItem(data.tipoInspecao)) return failRequired('Tipo de inspeção', target('tipoInspecao'), 1);
      }

      if (type === 'pressao') {
        if (isPressureHoseUnits(data) && pressureHoseQuantity(data) === null) {
          return failRequired('Quantidade inteira positiva de mangueiras', target('quantidadeMangotes'), 1);
        }
        if (!hasTextOrStringItem(data.uth)) return failRequired('Unidade de Teste Hidrostático (UTH)', target('uth'), 1);
        if (!hasText(data.pressaoTrabalho)) return failRequired('Pressão de trabalho', target('pressaoTrabalho'), 1);
        if (!hasText(data.pressaoTeste)) return failRequired('Pressão de teste', target('pressaoTeste'), 1);
        if (!hasStringItem(data.manometroIds)) return failRequired('Manômetros utilizados', target('manometroIds'), 1);
      }

      if (type === 'flushing') {
        if (!hasText(data.tipoOleo)) return failRequired('Tipo de óleo', target('tipoOleo'), 1);
        if (!hasText(data.volumeOleo)) return failRequired('Volume de óleo', target('volumeOleo'), 1);
        if (!hasTextOrStringItem(data.uf)) return failRequired('Unidade de Flushing', target('uf'), 1);
      }

      if (type === 'filtragem') {
        if (!hasText(data.tipoOleo)) return failRequired('Tipo de óleo', target('tipoOleo'), 1);
        if (!hasText(data.volumeOleo)) return failRequired('Volume de óleo', target('volumeOleo'), 1);
        if (!hasTextOrStringItem(data.ufg)) return failRequired('Unidade de filtragem', target('ufg'), 1);
      }

      if ((type === 'flushing' || type === 'filtragem') && data.houveParticulas === 'Sim' && !hasText(data.contadorUtilizado)) {
        return failRequired('Contador utilizado', target('contadorUtilizado'), 1);
      }
      if ((type === 'flushing' || type === 'filtragem') && data.houveDesidratacao === 'Sim' && !hasText(data.desidratacaoUnit)) {
        return failRequired('Equipamento de desidratação', target('desidratacaoUnit'), 1);
      }
    }

    return true;
  }

  function handleNextStep() {
    if (step === 0) {
      if (!validateHeader()) return;
    }

    if (step === 1) {
      if (!validateServices()) return;
      if (remindMissingService) {
        void confirmAdvanceWithoutService();
        return;
      }
    }

    setInvalidTarget(null);
    setStep((current) => Math.min(current + 1, steps.length - 1));
  }

  async function confirmAdvanceWithoutService() {
    const proceed = await confirm({
      title: 'Seguir sem registrar serviço?',
      description: 'Limpeza química, flushing, filtragem, teste de pressão e os demais serviços técnicos precisam ser adicionados aqui para gerar o relatório do serviço. Descrever o trabalho só em "Atividades do dia" não gera esse relatório.',
      confirmLabel: 'Seguir sem serviço',
      cancelLabel: 'Adicionar serviço',
      danger: false
    });
    if (proceed) {
      setNoServiceAcknowledged(true);
      setInvalidTarget(null);
      setStep(2);
      return;
    }
    openServicePicker(promptablePendingServices.length ? 'ongoing' : 'types');
  }

  function buildResumoText() {
    const parts: string[] = [];
    if (selectedProject) parts.push(`${selectedProject.code} — ${selectedProject.name}`);
    if (reportDate) {
      const d = new Date(`${reportDate}T00:00:00`);
      const label = d.toLocaleDateString('pt-BR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long'
      });
      parts.push(label.charAt(0).toUpperCase() + label.slice(1));
    }
    if (arrivalTime && departureTime) parts.push(`${arrivalTime} às ${departureTime}`);
    if (collaboratorIds.length) {
      parts.push(`${collaboratorIds.length} colaborador${collaboratorIds.length !== 1 ? 'es' : ''}`);
    }
    if (services.length) {
      const types = services.map((s) => serviceTypeLabels[normalizeServiceType(s.type)] || s.type);
      parts.push(types.join(', '));
    }
    return parts.join(' · ') || '—';
  }

  const buildDraftPayload = useCallback(() => {
    return {
      projectId,
      serviceOnly: effectiveServiceOnly,
      reportDate,
      workLocation: effectiveWorkLocation,
      arrivalTime,
      departureTime,
      lunchBreak,
      collaboratorIds,
      nightCollaboratorIds,
      standby,
      noturno,
      standbyDuration,
      standbyMotivo,
      standbySuggestionReview,
      internalStandby, internalStandbyDuration, internalStandbyMotivo, safetyRefusal,
      noturnoStart,
      noturnoEnd,
      noturnoInterval,
      ddsDay,
      ddsDayStart,
      ddsDayEnd,
      ddsDayThemes,
      ddsNight,
      ddsNightStart,
      ddsNightEnd,
      ddsNightThemes,
      overtimeReason,
      workforceJustification,
      dailyDescription,
      generalUploads,
      services
    };
  }, [projectId, effectiveServiceOnly, reportDate, effectiveWorkLocation, arrivalTime, departureTime, lunchBreak, collaboratorIds, nightCollaboratorIds, standby, noturno, standbyDuration, standbyMotivo, standbySuggestionReview, internalStandby, internalStandbyDuration, internalStandbyMotivo, safetyRefusal, noturnoStart, noturnoEnd, noturnoInterval, ddsDay, ddsDayStart, ddsDayEnd, ddsDayThemes, ddsNight, ddsNightStart, ddsNightEnd, ddsNightThemes, overtimeReason, workforceJustification, dailyDescription, generalUploads, services]);

  const draftProjectDateKey = useCallback((draft: { projectId?: string | null; reportDate?: string | null; payload?: Record<string, unknown> }) => {
    const payload = draft.payload || {};
    const draftProjectId = draft.projectId || (typeof payload.projectId === 'string' ? payload.projectId : '');
    const draftReportDate = draft.reportDate || (typeof payload.reportDate === 'string' ? payload.reportDate : '');
    const draftServiceOnly = payload.serviceOnly === true;
    return draftProjectId && draftReportDate ? `${draftProjectId}|${draftReportDate.slice(0, 10)}|${draftServiceOnly ? 'service' : 'rdo'}` : '';
  }, []);

  const matchingDraftIds = useCallback(() => {
    const key = projectId && reportDate ? `${projectId}|${reportDate.slice(0, 10)}|${effectiveServiceOnly ? 'service' : 'rdo'}` : '';
    if (!key) return [];
    return (draftsQuery.data || []).filter((draft) => draftProjectDateKey(draft) === key).map((draft) => draft.id);
  }, [draftProjectDateKey, draftsQuery.data, effectiveServiceOnly, projectId, reportDate]);

  const saveDraftNow = useCallback(
    ({ notifyOnError = false } = {}) => draftSaveQueue.enqueue(async () => {
      if (!draftEditorMountedRef.current) return false;
      if (!projectId || !reportDate) {
        return true;
      }
      if (unavailableProject) {
        setDraftSaveStatus('idle');
        return true;
      }

      const payload = {
        projectId,
        reportDate,
        title: selectedProject ? `${selectedProject.code} - ${selectedProject.name}` : 'Relatório em andamento',
        payload: buildDraftPayload()
      };
      const sameProjectDateIds = matchingDraftIds();
      // A criação anterior pode ter terminado depois que esta edição entrou na fila.
      const targetId = autosaveDraftTargetId(useRdoStore.getState().draftId, sameProjectDateIds);
      const signature = JSON.stringify(payload);
      if (signature === lastAutoSaveSignatureRef.current) {
        setDraftSaveStatus('saved');
        return true;
      }
      setDraftSaveStatus('saving');

      try {
        const saved = targetId
          ? await updateDraftAsync({ id: targetId, payload }).catch(error => {
              // Recupera IDs removidos por versões antigas sem repetir erros 404.
              if (error instanceof ApiClientError && error.status === 404) return createDraftAsync(payload);
              throw error;
            })
          : await createDraftAsync(payload);
        if (!draftEditorMountedRef.current) return false;
        setDraftId(saved.id);
        lastAutoSaveSignatureRef.current = signature;
        setDraftSaveStatus('saved');
        return true;
      } catch (error) {
        if (!draftEditorMountedRef.current) return false;
        if (error instanceof ApiClientError && error.code === 'PROJECT_ARCHIVED_READ_ONLY') {
          setDraftSaveStatus('idle');
          if (notifyOnError) showToast(error.message, 'error');
          return true;
        }
        lastAutoSaveSignatureRef.current = '';
        setDraftSaveStatus('error');
        console.error('Falha ao salvar rascunho de relatório.', error);
        if (notifyOnError) {
          showToast(error instanceof Error ? error.message : 'Não foi possível salvar o rascunho.', 'error');
        }
        return false;
      }
    }),
    [projectId, reportDate, selectedProject, unavailableProject, buildDraftPayload, matchingDraftIds, updateDraftAsync, createDraftAsync, setDraftId, showToast, draftSaveQueue]
  );

  useEffect(() => {
    if (isSubmittingRef.current) return;
    if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);

    if (!projectId || !reportDate) {
      setDraftSaveStatus('idle');
      return;
    }

    setDraftSaveStatus('saving');

    draftSaveTimerRef.current = window.setTimeout(() => {
      void saveDraftNow();
    }, 150);

    return () => {
      if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    };
  }, [projectId, reportDate, saveDraftNow, isSubmitting]);

  const handleBack = useCallback(async () => {
    if (isSubmittingRef.current) return;
    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    const saved = await saveDraftNow({ notifyOnError: true });
    if (saved) navigate(backPath);
  }, [backPath, navigate, saveDraftNow]);

  const handleLogout = useCallback(async () => {
    await logout();
    navigate('/login', { replace: true });
  }, [logout, navigate]);

  useEffect(() => {
    // Descarta exclusões de fotos encenadas e não salvas ao abrir o formulário.
    clearStagedUploadDeletions();
  }, []);

  async function handleSubmit() {
    if (isSubmitting || isSubmittingRef.current) return;
    if (!user?.id) {
      showToast(TEXT.invalidSession, 'error');
      return;
    }
    if (!validateHeader()) return;
    if (!validateServices()) return;

    isSubmittingRef.current = true;
    const standbyDecision = await standbyReview.reviewBeforeSubmit();
    if (standbyDecision === 'cancel') {
      isSubmittingRef.current = false;
      return;
    }
    // Applying from the dialog and sending happen in the same event: use its values directly.
    const submissionStandby = typeof standbyDecision === 'object'
      ? standbyDecision : { standby, standbyDuration, standbyMotivo, internalStandby, internalStandbyDuration, internalStandbyMotivo, standbySuggestionReview };

    if (effectiveServiceOnly && user.role === 'COORDINATOR') {
      const confirmed = await confirm({
        title: 'Enviar relatório diretamente para o cliente?',
        description: 'Ao confirmar, os relatórios de serviço serão aprovados automaticamente e disponibilizados diretamente para o cliente, sem aprovação de um administrador.',
        confirmLabel: 'Confirmar envio',
        cancelLabel: 'Cancelar',
        danger: false
      });
      if (!confirmed) {
        isSubmittingRef.current = false;
        return;
      }
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }

    try {
      // Cancela gravações ainda na fila e aguarda a requisição já iniciada.
      // Assim nenhuma resposta tardia recria o rascunho depois do envio.
      await draftSaveQueue.pause();
      const activeDraftId = useRdoStore.getState().draftId;
      const servicePayloads = services.map((service) =>
        buildReportServicePayload(
          effectiveServiceOnly
            ? {
                ...service,
                data: {
                  ...service.data,
                  finalized: true,
                  aprovadoCliente: 'Sim'
                }
              }
            : service,
          {
            collaboratorIds: Array.isArray(service.data.serviceCollaboratorIds) ? service.data.serviceCollaboratorIds.filter((id): id is string => typeof id === 'string') : [],
            collaborators,
            units
          }
        )
      );

      if (effectiveServiceOnly) {
        await reportMutations.createServiceOnlyReports.mutateAsync({
          draftId: activeDraftId,
          projectId: projectId!,
          createdByUserId: user.id,
          reportDate,
          collaboratorIds,
          services: servicePayloads
        });
      } else {
        await reportMutations.createReport.mutateAsync({
          draftId: activeDraftId,
          projectId: projectId!,
          createdByUserId: user.id,
          reportType: 'RDO',
          status: user.role === 'MANAGER' ? 'APPROVED' : 'PENDING',
          reportDate,
          arrivalTime,
          departureTime,
          lunchBreak,
          daytimeCount: collaboratorIds.length,
          overtimeReason: overtimeSummary.totalOvertimeMinutes > 0 ? overtimeReason || null : null,
          dailyDescription: dailyDescription || null,
          specialConditions: {
            workLocation: effectiveWorkLocation,
            standby: submissionStandby.standby,
            standbySuggestionReview: submissionStandby.standbySuggestionReview,
            standbyDetails: {
              total: submissionStandby.standbyDuration,
              motivo: submissionStandby.standbyMotivo
            },
            ...internalStandbySpecialConditions(submissionStandby),
            ...safetyRefusalSpecialConditions(effectiveServiceOnly ? EMPTY_SAFETY_REFUSAL : safetyRefusal),
            generalUploads,
            noturnoDetails: {
              enabled: noturno,
              inicio: noturnoStart,
              termino: noturnoEnd,
              intervalo: noturnoInterval,
              collaboratorIds: nightCollaboratorIds
            },
            dds: {
              diurno: {
                enabled: ddsDay,
                inicio: ddsDayStart,
                termino: ddsDayEnd,
                temas: ddsDayThemes
              },
              noturno: {
                enabled: noturno && ddsNight,
                inicio: ddsNightStart,
                termino: ddsNightEnd,
                temas: ddsNightThemes
              }
            },
            overtimeSummary,
            workforceJustification: workforceJustification.trim() || null,
            efetivoPlanningContext: planningContext
              ? {
                  missionId: planningContext.missionId,
                  missionVersion: planningContext.missionVersion,
                  planRevision: planningContext.planRevision,
                  calendarRevision: planningContext.calendarRevision
                }
              : null
          },
          collaboratorIds,
          services: servicePayloads
        });
      }

      // Relatório criado: efetiva a exclusão global das fotos removidas no editor.
      await flushStagedUploadDeletions();
      setDraftId(null);
      lastAutoSaveSignatureRef.current = '';

      reset();
      navigate(roleHomePath(user.role));
    } catch (err) {
      draftSaveQueue.resume();
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      showToast(err instanceof Error ? err.message : TEXT.errorCreate, 'error');
    }
  }

  return (
    <AppShell
      navigation={navigation}
      title={TEXT.newReport}
      breadcrumb={[
        { label: 'Filtrovali', href: '/modulos' },
        { label: 'RDO', href: backPath },
        { label: TEXT.newReport }
      ]}
      contentWidth="fluid"
      profile={
        user
          ? {
              name: user.name,
              description: user.email || user.username,
              initials: profileInitials,
              onOpen: () =>
                navigate('/conta', {
                  state: accountPageStateFromPath(location)
                })
            }
          : undefined
      }
      onLogout={handleLogout}
    >
      <main className="fv-ds rdo-form-page">
        <PageHeader
          title={TEXT.newReport}
          description={`Etapa ${step + 1} de ${steps.length} · ${steps[step]}`}
          breadcrumb={[
            { label: 'RDO', href: backPath },
            { label: TEXT.newReport }
          ]}
          actions={
            <Button
              variant="secondary"
              size="sm"
              iconLeft={<AppIcon icon={DS_ICONS.previous} size="sm" />}
              onClick={handleBack}
              disabled={isSubmitting}
            >
              Voltar aos relatórios
            </Button>
          }
        />

        <Card className="rdo-form-stepper" padding="md">
          <ProgressSteps
            labels={steps}
            currentIndex={step}
            ariaLabel="Etapas do relatório"
            onKeyDown={handleHorizontalTabListKeyDown}
            onSelect={(index) => {
              if (index <= step) {
                setStep(index);
                return;
              }
              if (index === step + 1) handleNextStep();
            }}
          />
          <DraftSaveStatus status={draftSaveStatus} visible={Boolean(projectId && reportDate)} />
        </Card>

        <div className="rdo-form-stage" inert={isSubmitting}>

        {standbyReview.review}

        {step === 0 ? (
        <div className={`rdo-form-grid rdo-form-grid--header ${effectiveServiceOnly ? 'is-service-only' : ''}`}>
        <Card className="rdo-form-card rdo-form-card--identification" title={TEXT.identification}>
          {canCreateServiceOnly ? (
            <Switch
              containerClassName="rdo-service-only-switch"
              label={<>{TEXT.serviceOnly} <HelpTip icon help={TEXT.serviceOnlyHint} /></>}
              checked={effectiveServiceOnly}
              onChange={event => {
                setHeaderField('serviceOnly', event.target.checked);
                setStep(0);
              }}
            />
          ) : null}
          <div className="rdo-field-grid rdo-field-grid--identification">
            <div className={fieldState('header:projectId')} data-invalid-target="header:projectId">
              <label htmlFor="rdo-project">Projeto <span style={{ color: 'var(--rd)' }}>*</span></label>
              <Select
                id="rdo-project"
                value={projectId || ''}
                invalid={invalidTarget === 'header:projectId'}
                onChange={event => handleProjectChange(event.target.value)}
                required
              >
                <option value="">Selecionar projeto...</option>
                {projects.map(project => (
                  <option key={project.id} value={project.id}>
                    {project.code} - {project.name}
                  </option>
                ))}
              </Select>
              {showProjectWithoutLeaderWarning ? (
                <Alert className="rdo-inline-alert" tone="warning">
                  {TEXT.projectWithoutLeader}
                </Alert>
              ) : null}
            </div>
            <div className={fieldState('header:reportDate')} data-invalid-target="header:reportDate">
              <label htmlFor="rdo-date">Data do relatório <span style={{ color: 'var(--rd)' }}>*</span></label>
              <Input
                id="rdo-date"
                type="date"
                value={reportDate}
                invalid={invalidTarget === 'header:reportDate'}
                aria-describedby={reportDateDescribedBy('rdo-date', reportDate)}
                onChange={event => setHeaderField('reportDate', event.target.value)}
                required
              />
              <ReportDateWarning inputId="rdo-date" value={reportDate} />
              {isCheckingDuplicateReportDate ? (
                <Alert className="rdo-inline-alert" tone="info">
                  {TEXT.duplicateReportDateChecking}
                </Alert>
              ) : duplicateReportForDate ? (
                <Alert className="rdo-inline-alert" tone="danger">
                  {TEXT.duplicateReportDate}
                </Alert>
              ) : null}
            </div>
            {!effectiveServiceOnly ? <ReportWorkLocationField locations={workLocations} value={effectiveWorkLocation}
              invalid={invalidTarget === 'header:workLocation'} onChange={value => setHeaderField('workLocation', value)} /> : null}
          </div>
        </Card>

        {!effectiveServiceOnly ? (
        <>
        <Card className="rdo-form-card rdo-form-card--schedule" title={TEXT.schedules}>
          <div className="fg-r2">
            <div className={fieldState('header:arrivalTime')} data-invalid-target="header:arrivalTime">
              <label htmlFor="rdo-arrival">Chegada <span style={{ color: 'var(--rd)' }}>*</span></label>
              <Input
                id="rdo-arrival"
                type="time"
                value={arrivalTime}
                invalid={invalidTarget === 'header:arrivalTime'}
                onChange={event => setHeaderField('arrivalTime', event.target.value)}
                required
              />
            </div>
            <div className={fieldState('header:departureTime')} data-invalid-target="header:departureTime">
              <label htmlFor="rdo-departure">{TEXT.departure} <span style={{ color: 'var(--rd)' }}>*</span></label>
              <Input
                id="rdo-departure"
                type="time"
                value={departureTime}
                invalid={invalidTarget === 'header:departureTime'}
                onChange={event => setHeaderField('departureTime', event.target.value)}
                required
              />
            </div>
          </div>
          <div className={fieldState('header:lunchBreak')} data-invalid-target="header:lunchBreak">
            <label htmlFor="rdo-lunch">Intervalo de almoço <span style={{ color: 'var(--rd)' }}>*</span></label>
            <Input
              id="rdo-lunch"
              type="time"
              step={1}
              value={lunchBreak}
              invalid={invalidTarget === 'header:lunchBreak'}
              onChange={event => setHeaderField('lunchBreak', event.target.value)}
              required
            />
          </div>
        </Card>
        </>
        ) : null}

        {/* Card 3: Equipe diurna */}
        <Card className="rdo-form-card rdo-form-card--team">
          <ReportWorkforceNotices
            planningContext={planningContext}
            prefilledFromLastReport={collaboratorsPrefilled}
            missionSuggestionCollaboratorIds={missionSuggestionCollaboratorIds}
            canApplyMissionSuggestion={canApplyMissionSuggestion}
            absenceConflictCount={absenceConflicts.length}
            workforceJustification={workforceJustification}
            invalid={invalidTarget === 'header:workforceJustification'}
            onApplyMissionSuggestion={applyMissionSuggestion}
            onDismissMissionSuggestion={dismissMissionSuggestion}
            onJustificationChange={value => setHeaderField('workforceJustification', value)}
          />
          <div
            className={`colab-list ${invalidTarget === 'header:collaborators' ? 'field-invalid-panel' : ''}`}
            data-invalid-target="header:collaborators"
          >
            {renderCollaboratorList(collaboratorIds)}
          </div>
          <div className="cadd">
            <Select value="" aria-label="Adicionar colaborador" onChange={event => addCollaboratorById(event.target.value)}>
              <option value="">Adicionar...</option>
              {collaborators
                .filter(item => !collaboratorIds.includes(item.id))
                .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </Select>
          </div>
        </Card>

        {!effectiveServiceOnly ? (
        <>
        {/* Card 4: Condições especiais */}
        <NewReportSpecialConditions
          collaborators={collaborators}
          ddsThemes={ddsThemes}
          invalidTarget={invalidTarget}
          standby={standby}
          standbyDuration={standbyDuration}
          standbyMotivo={standbyMotivo}
          internalStandby={internalStandby}
          internalStandbyDuration={internalStandbyDuration}
          internalStandbyMotivo={internalStandbyMotivo}
          noturno={noturno}
          noturnoStart={noturnoStart}
          noturnoEnd={noturnoEnd}
          noturnoInterval={noturnoInterval}
          nightCollaboratorIds={nightCollaboratorIds}
          ddsDay={ddsDay}
          ddsDayStart={ddsDayStart}
          ddsDayEnd={ddsDayEnd}
          ddsDayThemes={ddsDayThemes}
          ddsNight={ddsNight}
          ddsNightStart={ddsNightStart}
          ddsNightEnd={ddsNightEnd}
          ddsNightThemes={ddsNightThemes}
          setHeaderField={setHeaderField}
          setNightCollaborators={setNightCollaborators}
          addDdsTheme={addDdsTheme}
          removeDdsTheme={removeDdsTheme}
          fieldState={fieldState}
        />
        </>
        ) : null}

        </div>
        ) : null}

        {step === 1 ? (
        <div className="rdo-form-services">
        {projectId && !effectiveServiceOnly && visiblePendingProjectServices.length > 0 ? (
          <Card className="rdo-form-card continuity-card" title="Serviços em andamento">
            <p className="placeholder-copy">
              Selecione individualmente quais serviços deseja continuar neste RDO.
            </p>
            <div className="admin-list">
              {visiblePendingProjectServices.map(item => {
                const { key, report, service, startedReport } = item;
                const startedLater = isPendingServiceFromLaterDay(item, reportDate);
                const type = normalizeServiceType(service.serviceType);
                const equipment = serviceEquipmentLabel(service) || 'Equipamento não informado';
                const system = service.system || String((service.extraData || {}).Sistema || '');
                return (
                  <article className={`ongoing-item-react${startedLater ? ' ongoing-item-react--future' : ''}`} key={`${report.id}-${service.id}`}>
                    <div className="admin-item-row">
                      <div className="admin-item-main">
                        <div className="admin-item-title">{serviceTypeLabels[type] || type}</div>
                        <div className="admin-item-sub">
                          {equipment}{system ? ` · ${system}` : ''} · RDO {report.sequenceNumber || '---'}
                        </div>
                        {startedLater ? <div className="ongoing-future-note">Iniciado em dia posterior: {formatDateOnlyPtBr(startedReport.reportDate)} (RDO {startedReport.sequenceNumber || '---'}).</div> : null}
                      </div>
                      <div className="admin-card-actions">
                        <Button variant="secondary" size="sm" type="button" onClick={() => continueService(service, key)}>Continuar</Button>
                        {user?.role === 'MANAGER' ? <Button variant="danger" size="sm" type="button"
                          disabled={reportMutations.deleteService.isPending}
                          onClick={() => void handleDeletePendingService(report, service)}>Excluir</Button> : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            {visiblePendingProjectServices.length > 1 ? (
              <div className="admin-form-actions">
                <Button variant="secondary" size="sm" type="button" onClick={handleContinueServices}>
                  Continuar todos
                </Button>
              </div>
            ) : null}
          </Card>
        ) : null}
        <section className="report-services-step" aria-label={TEXT.services} data-invalid-target="services:empty">
          <h2 className="rdo-services-title">{TEXT.services}</h2>
          {services.length ? (
            <div className="admin-stack">
              {services.map((service, index) => (
                <Card
                  className="rdo-service-card"
                  key={service.id}
                  data-service-id={service.id}
                  title={
                    <div className="svc-card-title">
                      <span>{serviceTypeLabels[normalizeServiceType(service.type)] || service.type}</span>
                      <Badge tone="brand">{TEXT.service} {index + 1}</Badge>
                    </div>
                  }
                  actions={
                    <RemoveIconButton
                      label={`${TEXT.remove} serviço ${index + 1}`}
                      onClick={() => removeService(service.id)}
                    />
                  }
                >
                  <div className="admin-form-grid">
                    {!effectiveServiceOnly ? <ReportServiceScopeField options={scopeOptions} serviceId={service.id}
                      value={typeof service.data.__scopeKey === 'string' ? service.data.__scopeKey : ''}
                      invalid={invalidTarget === `${service.id}:__scopeKey`} onChange={update => updateService(service.id, update)} /> : null}
                    {normalizeServiceType(service.type) !== 'inibicao' ? (
                      <>
                        <section className="rdo-service-section" aria-label="Equipamento e sistema">
                          <h4 className="rdo-service-section__title">Equipamento e sistema</h4>
                          <div className="rdo-service-section__grid">
                            <div className={serviceFieldState(service.id, 'equipmentId')}>
                              <label htmlFor={`service-equipment-${service.id}`}>
                                Equipamento(s) <span style={{ color: 'var(--rd)' }}>*</span>
                                {service.data._prefilled && service.data.equipmentId ? <span className="pre-badge">pré-preenchido</span> : null}
                              </label>
                              <ProjectSystemInput
                                id={`service-equipment-${service.id}`}
                                projectId={projectId}
                                data={service.data}
                                serviceType={service.type}
                                field="equipmentId"
                                required
                                className={service.data._prefilled && service.data.equipmentId ? 'pre' : ''}
                                error={invalidTarget === `${service.id}:equipmentId` ? 'Informe o equipamento do cliente.' : undefined}
                                onChange={patch => updateService(service.id, patch)}
                              />
                            </div>
                            <div className={serviceFieldState(service.id, 'system')}>
                              <label htmlFor={`service-system-${service.id}`}>
                                Sistema <span style={{ color: 'var(--rd)' }}>*</span>
                                {service.data._prefilled && service.data.system ? <span className="pre-badge">pré-preenchido</span> : null}
                              </label>
                              <ProjectSystemInput
                                id={`service-system-${service.id}`}
                                projectId={projectId}
                                data={service.data}
                                serviceType={service.type}
                                field="system"
                                required
                                className={service.data._prefilled && service.data.system ? 'pre' : ''}
                                error={invalidTarget === `${service.id}:system` ? 'Informe o sistema.' : undefined}
                                onChange={patch => updateService(service.id, patch)}
                              />
                            </div>
                          </div>
                        </section>
                        <section className="rdo-service-section" aria-label="Equipe do serviço">
                          <h4 className="rdo-service-section__title">Equipe do serviço</h4>
                          <div className="rdo-service-section__grid">
                            <ServiceCollaboratorsBlock
                              data={service.data}
                              onChange={update => updateService(service.id, update)}
                              invalidKey={invalidTarget === `${service.id}:serviceCollaboratorIds` ? 'serviceCollaboratorIds' : null}
                              collaboratorOptions={serviceCollaboratorOptions}
                            />
                          </div>
                        </section>
                        <section className="rdo-service-section" aria-label="Horários do serviço">
                          <h4 className="rdo-service-section__title">Horários do serviço</h4>
                          <div className="rdo-service-section__grid">
                            <div className="fg-r2 service-time-grid">
                              <div className={serviceFieldState(service.id, 'startTime')}>
                                <label>Hora de início <span style={{ color: 'var(--rd)' }}>*</span></label>
                                <Input
                                  type="time"
                                  required
                                  value={typeof service.data.startTime === 'string' ? service.data.startTime : ''}
                                  invalid={invalidTarget === `${service.id}:startTime`}
                                  onChange={event => updateService(service.id, { startTime: event.target.value })}
                                />
                              </div>
                              <div className={serviceFieldState(service.id, 'endTime')}>
                                <label>Hora de término/pausa <span style={{ color: 'var(--rd)' }}>*</span></label>
                                <Input
                                  type="time"
                                  required
                                  value={typeof service.data.endTime === 'string' ? service.data.endTime : ''}
                                  invalid={invalidTarget === `${service.id}:endTime`}
                                  onChange={event => updateService(service.id, { endTime: event.target.value })}
                                />
                              </div>
                            </div>
                          </div>
                        </section>
                      </>
                    ) : null}
                    <ServiceFields
                      serviceType={service.type}
                      data={service.data}
                      onChange={update => updateService(service.id, update)}
                      units={units}
                      manometers={manometers}
                      counters={bootstrapQuery.data?.counters || []}
                      equipments={bootstrapQuery.data?.equipments || []}
                      suggestedEquipmentIds={projectId ? bootstrapQuery.data?.romaneioEquipmentByProject?.[projectId] : undefined}
                      rdoSlotMap={bootstrapQuery.data?.rdoSlotMap}
                      rdoSecondarySlotMap={bootstrapQuery.data?.rdoSecondarySlotMap}
                      rdoEquipmentCategories={bootstrapQuery.data?.rdoEquipmentCategories}
                      inhibitionOptions={bootstrapQuery.data?.inhibitionOptions}
                      collaboratorOptions={serviceCollaboratorOptions}
                      groupKey={service.id}
                      projectId={projectId}
                      invalidKey={serviceInvalidKey(service.id)}
                      hideFinalization={effectiveServiceOnly}
                      appearance="design-system"
                    />
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <p className="placeholder-copy">{TEXT.noService}</p>
          )}
          <div className="admin-form-actions rdo-add-service-action">
            <Button
              variant="secondary"
              type="button"
              fullWidth
              iconLeft={<AppIcon icon={DS_ICONS.plus} size="sm" />}
              onClick={() => openServicePicker('types')}
            >
              {TEXT.addService}
            </Button>
          </div>
        </section>
        </div>
        ) : null}

        {step === 2 ? (
        <div className="rdo-form-grid rdo-form-grid--finalization">
        <Card className="rdo-form-card rdo-form-card--overtime" title="Horas extras">
          <Alert
            className="rdo-overtime-summary"
            tone={overtimeSummary.totalOvertimeMinutes > 0 ? 'warning' : 'info'}
            title={
              overtimeSummary.totalOvertimeMinutes > 0
                ? `Hora extra identificada: ${formatMinutes(overtimeSummary.totalOvertimeMinutes)}`
                : 'Nenhuma hora extra identificada'
            }
          >
            {overtimeLines.map(line => <div key={line}>{line}</div>)}
          </Alert>
          {overtimeSummary.totalOvertimeMinutes > 0 ? (
            <div className="field-group">
              <label htmlFor="rdo-overtime">Justificativa</label>
              <Textarea
                id="rdo-overtime"
                placeholder="Descreva o motivo das horas extras..."
                rows={3}
                value={overtimeReason}
                onChange={event => setHeaderField('overtimeReason', event.target.value)}
              />
              <AdequarAnotacaoButton valor={overtimeReason} campo="Motivo da hora extra" onAplicar={texto => setHeaderField('overtimeReason', texto)} />
            </div>
          ) : null}
        </Card>

        <Card className="rdo-form-card rdo-form-card--activities" title="Atividades do dia">
          {!effectiveServiceOnly && !services.length && !fullDayStandby ? (
            <Alert
              className="rdo-no-service-hint"
              tone="warning"
              title="Nenhum serviço registrado neste RDO"
              action={{
                label: 'Adicionar serviço',
                onClick: () => {
                  setStep(1);
                  openServicePicker(promptablePendingServices.length ? 'ongoing' : 'types');
                }
              }}
            >
              Se a equipe executou limpeza química, flushing, filtragem ou outro serviço técnico, registre-o na etapa Serviços em vez de descrevê-lo aqui.
            </Alert>
          ) : null}
          <div className="field-group">
            <label htmlFor="rdo-description">{TEXT.dailyDescription}</label>
            <Textarea
              id="rdo-description"
              className="rdo-activities-textarea"
              placeholder="Descreva as atividades realizadas..."
              rows={5}
              value={dailyDescription}
              onChange={event => setHeaderField('dailyDescription', event.target.value)}
            />
            <AdequarAnotacaoButton valor={dailyDescription} campo="Atividades do dia" onAplicar={texto => setHeaderField('dailyDescription', texto)} />
          </div>
        </Card>

        <Card className="rdo-form-card rdo-form-card--photos" title={TEXT.photos}>
          <UploadField
            label=""
            value={generalUploads as UploadedFile[]}
            projectId={projectId}
            appearance="design-system"
            onChange={setGeneralUploads}
          />
        </Card>

        <Card className="rdo-form-card rdo-form-card--summary" variant="accent" accentTone="brand" title="Resumo">
          <div className="resumo-txt">{buildResumoText()}</div>
        </Card>
        </div>
        ) : null}

        </div>

        <section className="rdo-form-actions" aria-label="Ações do formulário">
          <Button
            variant="secondary"
            type="button"
            iconLeft={step > 0 ? <AppIcon icon={DS_ICONS.previous} size="sm" /> : undefined}
            onClick={step === 0 ? handleBack : () => setStep(current => Math.max(current - 1, 0))}
            disabled={isSubmitting}
          >
            {step === 0 ? 'Cancelar' : TEXT.back}
          </Button>
          {step < steps.length - 1 ? (
            <Button
              variant="primary"
              type="button"
              iconRight={<AppIcon icon={DS_ICONS.next} size="sm" />}
              onClick={handleNextStep}
            >
              Próximo
            </Button>
          ) : (
            <Button
              variant="primary"
              type="button"
              loading={isSubmitting || standbyReview.analyzing}
              loadingLabel={standbyReview.analyzing ? 'Conferindo pausas nas anotações' : 'Enviando relatório'}
              onClick={handleSubmit}
            >
              Enviar relatório
            </Button>
          )}
        </section>
      </main>

      <RdoServicePromptModal
        key={servicePrompt?.nonce ?? 'closed'}
        open={Boolean(servicePrompt)}
        initialMode={servicePrompt?.mode ?? 'types'}
        prompted={servicePrompt?.prompted ?? false}
        pendingItems={promptablePendingServices}
        reportDate={reportDate || todayDateOnly()}
        serviceOptions={serviceOptions}
        onClose={() => setServicePrompt(null)}
        onContinue={handleContinueSelectedServices}
        onPickType={(type) => {
          addService(type);
          setServicePrompt(null);
        }}
        onNoService={effectiveServiceOnly ? undefined : handleNoServiceToday}
      />

      {user ? (
        <RdoDdsNovelty
          user={user}
          enabled={ddsNoveltyActive && step === 0 && !effectiveServiceOnly}
          onSeen={() => setDdsNoveltyActive(false)}
        />
      ) : null}
      <PhotoCaptureNovelty user={user} placement="rdo-new" />
      {confirmDialog}
    </AppShell>
  );
}
