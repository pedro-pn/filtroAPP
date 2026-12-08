import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  addMissionAllocation,
  createMissionAllocationCycle,
  extendPlanningMissionForecastEnd,
  createMissionCycle,
  deleteMissionAllocationCycle,
  initializeMissionAllocationCycles,
  listPlanningJobRoles,
  planningErrorConflicts,
  removeMissionAllocation,
  updateMissionAllocationCycle,
  updateMissionCycle,
  type MobilizationCycle,
  type PlanningMission
} from '../../../api/efetivoPlanning';
import { Alert, Badge, Card, EmptyState } from '../../../components/ui/ds';
import { CollaboratorSkillTags } from '../../../components/efetivo/CollaboratorSkillTags';
import { WorkflowButton as Button } from '../../../components/ui/WorkflowButton';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { RemoveIconButton } from '../../../components/ui/RemoveIconButton';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/ToastContext';
import { displayDateOnly } from '../../../utils/calendarGrid';
import { refreshMissionPlanningQueries } from '../../../utils/efetivoPlanningQueries';
import { canExtendMissionForecast, defaultNewAllocationPeriod, missionAllocationPeriod, missionAllocationPeriods, missionAllocationsOn, missionCyclePeriods, missionForecastEnd } from '../../../utils/missionAllocationPeriod';
import { workflowMissionDefaultCycle } from '../../../../../shared/modules/mission-default-cycle.js';
import { MissionForecastEndDialog, type ForecastEndConflict } from './MissionForecastEndDialog';
import { MissionPeriodFields, type MissionPeriodDraft } from './MissionPeriodFields';
import { MissionTeamSelector } from './MissionTeamSelector';
import { CollaboratorDocumentsAndSkills } from './CollaboratorDocumentsAndSkills';
import '../EfetivoTeam.ds.css';

type PeriodDraft = MissionPeriodDraft;
type EditingCycle = { scope: 'MISSION' | 'ALLOCATION'; allocationId?: string; cycleId: string; draft: PeriodDraft };
type PendingDelete = { allocationId: string; cycle: MobilizationCycle; collaboratorName: string };
const EMPTY_IDS: string[] = [];

function missionBounds(mission: PlanningMission) {
  return {
    mobilizationDate: (mission.cycles?.find(cycle => cycle.isDefault)?.mobilizationDate || mission.mobilizationDate).slice(0, 10),
    demobilizationDate: (mission.returnDate || mission.executionEndDate).slice(0, 10)
  };
}

function emptyPeriod(): PeriodDraft {
  return { mobilizationDate: '', demobilizationDate: '' };
}

function validCycle(draft: PeriodDraft) {
  return Boolean(draft.mobilizationDate && (!draft.demobilizationDate || draft.demobilizationDate >= draft.mobilizationDate));
}

function cycleDraft(cycle: MobilizationCycle): PeriodDraft {
  return {
    mobilizationDate: cycle.mobilizationDate.slice(0, 10),
    demobilizationDate: cycle.demobilizationDate?.slice(0, 10) || ''
  };
}

function noEmbeddedClose() {}

type EmploymentConfirmation = { allowInactiveCollaborator: boolean; allowPreAdmissionCollaborator: boolean };
// Modo "um colaborador": cada ciclo já mostra as datas abertas, sem botão Editar.
function InlineCycleEditor({ cycle, min, max, busy, saving, isValid, onSave }: {
  cycle: MobilizationCycle; min: string; max?: string; busy: boolean; saving: boolean;
  isValid: (draft: PeriodDraft) => boolean; onSave: (draft: PeriodDraft) => void;
}) {
  const original = cycleDraft(cycle);
  const [draft, setDraft] = useState<PeriodDraft>(original);
  useEffect(() => { setDraft(cycleDraft(cycle)); }, [cycle.id, cycle.mobilizationDate, cycle.demobilizationDate]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = draft.mobilizationDate !== original.mobilizationDate || draft.demobilizationDate !== original.demobilizationDate;
  return <div className="efetivo-team-cycle-editor">
    <MissionPeriodFields id={'edit-cycle-' + cycle.id} value={draft} min={min} max={max} optionalEnd disabled={busy} onChange={setDraft} />
    <div className="efetivo-team-actions">
      <Button variant="secondary" size="sm" disabled={busy || !dirty} onClick={() => setDraft(original)}>Descartar</Button>
      <Button variant="primary" size="sm" loading={saving} disabled={busy || !dirty || !isValid(draft)} onClick={() => onSave(draft)}>Salvar ciclo</Button>
    </div>
  </div>;
}

type AllocationPayload = { collaboratorId: string; jobRoleId: string; mobilizationDate: string; demobilizationDate?: string; allowMissionOverlap: boolean; allowPreAdmissionCollaborator: boolean; allowInactiveCollaborator: boolean };

export function MissionAllocationModal({ mission, open, canManage, onClose = noEmbeddedClose, onPlanningMutated, embedded = false, readOnly = false, allowCycleChanges = true, mobilizationConfirmed = true, onlyAllocationId, referenceDate }: {
  mission: PlanningMission | null;
  open: boolean;
  canManage?: boolean;
  onClose?: () => void;
  onPlanningMutated?: () => void | Promise<void>;
  embedded?: boolean;
  readOnly?: boolean;
  allowCycleChanges?: boolean;
  mobilizationConfirmed?: boolean;
  /** Mostra só os ciclos de um colaborador (sem ciclos do projeto nem inclusão de equipe). */
  onlyAllocationId?: string;
  /** Data da consulta da documentação na aba do colaborador (o quadro usa a data de posição). */
  referenceDate?: string;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [teamPickerOpen, setTeamPickerOpen] = useState(false);
  // Diálogo de um colaborador: aba de mobilização (ciclos) e aba de documentação e habilidades.
  const [collaboratorTab, setCollaboratorTab] = useState<'cycles' | 'profile'>('cycles');
  const [pendingEmploymentAction, setPendingEmploymentAction] = useState<{ names: string[]; confirm: () => void } | null>(null);
  const [period, setPeriod] = useState<PeriodDraft>(emptyPeriod());
  const [missionCycleDraft, setMissionCycleDraft] = useState<PeriodDraft>(emptyPeriod());
  const [allocationCycleDraft, setAllocationCycleDraft] = useState<PeriodDraft>(emptyPeriod());
  const [addingCycleAllocationId, setAddingCycleAllocationId] = useState<string | null>(null);
  const [editingCycle, setEditingCycle] = useState<EditingCycle | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [forecastPrompt, setForecastPrompt] = useState<{ conflict: ForecastEndConflict; payload: AllocationPayload } | null>(null);
  const editCycleTrigger = useRef<HTMLButtonElement | null>(null);
  const addCycleTrigger = useRef<HTMLButtonElement | null>(null);
  const canManageTeam = canManage ?? !readOnly;
  const canChangeCycles = canManageTeam && allowCycleChanges;
  const canEditCycles = canManageTeam && (allowCycleChanges || mission?.stage === 'MOBILIZATION');
  const independentIndividualDates = ['MOBILIZATION', 'EXECUTION', 'FINAL_MEASUREMENT', 'FINISHED'].includes(mission?.stage || '');
  const requestedPeriod = mission && !allowCycleChanges ? missionBounds(mission) : period;
  // Com a obra em campo, a previsão de término costuma vencer sem ninguém atualizar. A entrada não fica
  // presa a ela: ao alocar alguém depois do término previsto, o modal pede a nova previsão.
  const canExtendForecast = Boolean(mission && allowCycleChanges && canExtendMissionForecast(mission));
  const forecastEnd = mission ? missionForecastEnd(mission) : '';
  const requiredEnd = requestedPeriod.demobilizationDate || requestedPeriod.mobilizationDate;
  const exceedsForecast = Boolean(canExtendForecast && requiredEnd && requiredEnd > forecastEnd);
  const withinForecast = (date: string) => canExtendForecast || date <= missionBounds(mission!).demobilizationDate;
  const validPeriod = Boolean(mission && requestedPeriod.mobilizationDate
    && requestedPeriod.mobilizationDate >= missionBounds(mission).mobilizationDate
    && withinForecast(requestedPeriod.mobilizationDate)
    && (!requestedPeriod.demobilizationDate || (requestedPeriod.demobilizationDate >= requestedPeriod.mobilizationDate
      && withinForecast(requestedPeriod.demobilizationDate))));

  useEffect(() => {
    if (!open || !mission) return;
    setPeriod(defaultNewAllocationPeriod(mission, allowCycleChanges));
    setMissionCycleDraft(emptyPeriod());
    setAllocationCycleDraft(emptyPeriod());
    setAddingCycleAllocationId(null);
    setEditingCycle(null);
    setTeamPickerOpen(false);
    setPendingDelete(null);
    setPendingEmploymentAction(null);
  }, [allowCycleChanges, mission, open]);

  useEffect(() => {
    if (!canManageTeam) {
      setTeamPickerOpen(false);
    }
    if (!canChangeCycles) {
      setAddingCycleAllocationId(null);
      setPendingDelete(null);
    }
    if (!canEditCycles) {
      setEditingCycle(null);
      setPendingEmploymentAction(null);
    }
  }, [canManageTeam, canChangeCycles, canEditCycles]);

  useEffect(() => {
    if (!open || editingCycle || !editCycleTrigger.current) return;
    const frame = requestAnimationFrame(() => editCycleTrigger.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [editingCycle, open]);
  useEffect(() => {
    if (!open || addingCycleAllocationId || !addCycleTrigger.current) return;
    const frame = requestAnimationFrame(() => addCycleTrigger.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [addingCycleAllocationId, open]);

  const roles = useQuery({ queryKey: ['efetivo-planning-job-roles'], queryFn: listPlanningJobRoles, enabled: open && canManageTeam });
  const invalidate = () => refreshMissionPlanningQueries(queryClient, onPlanningMutated);
  const showPlanningError = (error: Error) => {
    const conflict = planningErrorConflicts(error)?.[0];
    toast(conflict
      ? `${error.message} ${conflict.collaboratorName}: ${displayDateOnly(conflict.startDate)} a ${displayDateOnly(conflict.endDate)}.`
      : error.message, 'error');
  };
  const add = useMutation({
    mutationFn: (payload: AllocationPayload) => addMissionAllocation(mission!.id, payload),
    onSuccess: async () => {
      await invalidate();
      toast('Pessoa alocada.', 'success');
    },
    onError: showPlanningError
  });
  const extendForecastAndAdd = useMutation({
    mutationFn: async ({ executionEndDate, payload }: { executionEndDate: string; payload: AllocationPayload }) => {
      // Numa nova tentativa a previsão pode já ter sido estendida; aí só falta alocar.
      if (executionEndDate > missionForecastEnd(mission!)) await extendPlanningMissionForecastEnd(mission!.id, mission!.version, executionEndDate);
      return addMissionAllocation(mission!.id, payload);
    },
    onSuccess: async (_allocation, { executionEndDate }) => {
      await invalidate();
      setForecastPrompt(null);
      toast(`Previsão de término atualizada para ${displayDateOnly(executionEndDate)} e pessoa alocada.`, 'success');
    },
    onError: async () => { await invalidate(); }
  });
  const remove = useMutation({
    mutationFn: (allocationId: string) => removeMissionAllocation(mission!.id, allocationId),
    onSuccess: async () => { await invalidate(); toast('Alocação removida.', 'success'); },
    onError: showPlanningError
  });
  const createProjectCycle = useMutation({
    mutationFn: ({ draft, ...confirmation }: { draft: PeriodDraft } & EmploymentConfirmation) => createMissionCycle(mission!.id, {
      mobilizationDate: draft.mobilizationDate,
      demobilizationDate: draft.demobilizationDate || null,
      ...confirmation
    }),
    onSuccess: async () => { await invalidate(); setMissionCycleDraft(emptyPeriod()); toast('Ciclo do projeto criado.', 'success'); },
    onError: showPlanningError
  });
  const updateCycle = useMutation({
    mutationFn: ({ editing, ...confirmation }: { editing: EditingCycle } & EmploymentConfirmation) => editing.scope === 'MISSION'
      ? updateMissionCycle(mission!.id, editing.cycleId, {
        mobilizationDate: editing.draft.mobilizationDate,
        demobilizationDate: editing.draft.demobilizationDate || null,
        ...confirmation
      })
      : updateMissionAllocationCycle(mission!.id, editing.allocationId!, editing.cycleId, {
        mobilizationDate: editing.draft.mobilizationDate,
        demobilizationDate: editing.draft.demobilizationDate || null,
        ...confirmation
      }),
    onSuccess: async () => { await invalidate(); setEditingCycle(null); toast('Ciclo atualizado.', 'success'); },
    onError: showPlanningError
  });
  const initializeCycles = useMutation({
    mutationFn: (allocationId: string) => initializeMissionAllocationCycles(mission!.id, allocationId),
    onSuccess: async () => { await invalidate(); toast('Ciclos individuais criados a partir do projeto.', 'success'); },
    onError: showPlanningError
  });
  const createPersonCycle = useMutation({
    mutationFn: ({ allocationId, draft, ...confirmation }: { allocationId: string; draft: PeriodDraft } & EmploymentConfirmation) => createMissionAllocationCycle(mission!.id, allocationId, {
      mobilizationDate: draft.mobilizationDate,
      demobilizationDate: draft.demobilizationDate || null,
      ...confirmation
    }),
    onSuccess: async () => {
      await invalidate();
      setAddingCycleAllocationId(null);
      setAllocationCycleDraft(emptyPeriod());
      toast('Ciclo individual criado.', 'success');
    },
    onError: showPlanningError
  });
  const deletePersonCycle = useMutation({
    mutationFn: ({ allocationId, cycleId }: { allocationId: string; cycleId: string }) => deleteMissionAllocationCycle(mission!.id, allocationId, cycleId),
    onSuccess: async () => { await invalidate(); setPendingDelete(null); toast('Ciclo individual removido.', 'success'); },
    onError: showPlanningError
  });

  const counts = useMemo(() => {
    if (!mission) return new Map<string, number>();
    const referenceDate = missionCyclePeriods(mission).at(-1)?.endDate
      || (mission.returnDate || mission.executionEndDate).slice(0, 10);
    const allocations = missionAllocationsOn(mission, referenceDate);
    return new Map(mission.demands.map(demand => [
      demand.jobRoleId,
      allocations.filter(item => item.jobRoleId === demand.jobRoleId).length
    ]));
  }, [mission]);

  const busy = add.isPending || extendForecastAndAdd.isPending || remove.isPending || createProjectCycle.isPending
    || updateCycle.isPending || initializeCycles.isPending || createPersonCycle.isPending || deletePersonCycle.isPending;

  if (!mission) return null;
  const single = Boolean(onlyAllocationId);
  const shownAllocations = single ? mission.allocations.filter(allocation => allocation.id === onlyAllocationId) : mission.allocations;
  const bounds = missionBounds(mission);
  const projectCycles = mission.cycles || [];
  const workflowDefaultCycleId = workflowMissionDefaultCycle(mission)?.id;
  const openProjectCycle = projectCycles.find(cycle => !cycle.demobilizationDate) || null;
  const confirmEmploymentCycle = (allocationId: string | undefined, action: (confirmation: EmploymentConfirmation) => void) => {
    const inactive = mission.allocations.filter(allocation => (allocation.collaborator?.isActive === false || allocation.collaborator?.rhStatus === 'PRE_ADMISSION')
      && (allocationId ? allocation.id === allocationId : !allocation.cycles?.length));
    const confirmation = {
      allowInactiveCollaborator: inactive.some(allocation => allocation.collaborator?.isActive === false),
      allowPreAdmissionCollaborator: inactive.some(allocation => allocation.collaborator?.rhStatus === 'PRE_ADMISSION')
    };
    if (inactive.length) {
      setPendingEmploymentAction({ names: inactive.map(allocation => allocation.collaborator!.name), confirm: () => action(confirmation) });
    } else action(confirmation);
  };
  const cycleEditor = (scope: 'MISSION' | 'ALLOCATION', cycle: MobilizationCycle, allocationId?: string) => {
    const active = (scope === 'ALLOCATION' ? canEditCycles : canChangeCycles) && editingCycle?.scope === scope && editingCycle.cycleId === cycle.id;
    if (!active) return null;
    return <div className="efetivo-team-cycle-editor">
      <MissionPeriodFields id={'edit-cycle-' + cycle.id} value={editingCycle.draft} min={scope === 'ALLOCATION' && independentIndividualDates ? '' : bounds.mobilizationDate} max={mission.stage === 'EXECUTION' || (scope === 'ALLOCATION' && independentIndividualDates) ? undefined : bounds.demobilizationDate} optionalEnd disabled={busy}
        startDisabled={scope === 'MISSION' && (cycle.isDefault || cycle.id === workflowDefaultCycleId)}
        onChange={draft => setEditingCycle(current => current ? { ...current, draft } : current)} />
      <div className="efetivo-team-actions">
        <Button workflowAppearance={embedded} variant="secondary" size="sm" disabled={busy} onClick={() => setEditingCycle(null)}>Cancelar</Button>
        <Button workflowAppearance={embedded} variant="primary" size="sm" loading={updateCycle.isPending} disabled={busy || !validCycle(editingCycle.draft)} onClick={() => confirmEmploymentCycle(allocationId, confirmation => updateCycle.mutate({ editing: { ...editingCycle, allocationId }, ...confirmation }))}>
          {scope === 'ALLOCATION' || cycle.demobilizationDate ? 'Salvar ciclo' : 'Registrar desmobilização'}
        </Button>
      </div>
    </div>;
  };
  const renderCycle = (cycle: MobilizationCycle, index: number, allocation?: PlanningMission['allocations'][number], inherited = false) => (
    <article className="efetivo-team-cycle-row" key={cycle.id} data-cycle-id={cycle.id} data-cycle-state={cycle.id === workflowDefaultCycleId && !mobilizationConfirmed ? 'pending' : cycle.demobilizationDate ? 'closed' : 'open'}>
      <div className="efetivo-team-cycle-summary">
        <div className="efetivo-team-cycle-heading">
          <strong>Ciclo {index + 1}</strong>
          <Badge tone={cycle.demobilizationDate ? 'neutral' : 'info'}>{cycle.id === workflowDefaultCycleId && !mobilizationConfirmed ? 'Mobilização pendente' : cycle.demobilizationDate ? 'Encerrado' : 'Em aberto'}</Badge>
        </div>
        <p>{cycle.id === workflowDefaultCycleId && !mobilizationConfirmed ? 'Mobilização prevista: ' : ''}{displayDateOnly(cycle.mobilizationDate)} a {cycle.demobilizationDate ? displayDateOnly(cycle.demobilizationDate) : 'desmobilização não registrada'}</p>
      </div>
      {(allocation ? canEditCycles : canChangeCycles) && !inherited ? <div className="efetivo-team-actions">
        {!(single && allocation) ? <Button workflowAppearance={embedded} variant="secondary" size="sm" disabled={busy} onClick={event => { editCycleTrigger.current = event.currentTarget; setEditingCycle({ scope: allocation ? 'ALLOCATION' : 'MISSION', allocationId: allocation?.id, cycleId: cycle.id, draft: cycleDraft(cycle) }); }}>{allocation || cycle.demobilizationDate ? 'Editar' : 'Registrar desmobilização'}</Button> : null}
        {allocation && canChangeCycles ? (embedded ? <Button workflowAppearance variant="danger" disabled={busy} onClick={() => setPendingDelete({ allocationId: allocation.id, cycle, collaboratorName: allocation.collaborator?.name || 'Colaborador' })}>Remover ciclo</Button> : <RemoveIconButton label={`Remover ciclo ${index + 1}`} disabled={busy} onClick={() => setPendingDelete({ allocationId: allocation.id, cycle, collaboratorName: allocation.collaborator?.name || 'Colaborador' })} />) : null}
      </div> : null}
      {!inherited && single && allocation && canEditCycles ? <InlineCycleEditor
        cycle={cycle}
        min={independentIndividualDates ? '' : bounds.mobilizationDate}
        max={mission.stage === 'EXECUTION' || independentIndividualDates ? undefined : bounds.demobilizationDate}
        busy={busy}
        saving={updateCycle.isPending}
        isValid={validCycle}
        onSave={draft => confirmEmploymentCycle(allocation.id, confirmation => updateCycle.mutate({ editing: { scope: 'ALLOCATION', allocationId: allocation.id, cycleId: cycle.id, draft }, ...confirmation }))}
      /> : !inherited ? cycleEditor(allocation ? 'ALLOCATION' : 'MISSION', cycle, allocation?.id) : null}
    </article>
  );

  const content = (
        <div className={`efetivo-team-stack efetivo-team-v2${embedded ? ' project-workflow-team-cycles' : ''}`} data-fv-ds={embedded ? '' : undefined} data-project-workflow-team-cycles={embedded || undefined}>
          {!embedded ? <p className="efetivo-dialog-description" id="mission-allocation-description">{mission.project.name} · {displayDateOnly(mission.mobilizationDate)} a {displayDateOnly(mission.returnDate || mission.executionEndDate)}</p> : null}
          {embedded ? <div className="project-workflow-team-cycles-overview" aria-label="Resumo da equipe e dos ciclos">
            <div><span>Período previsto da programação</span><strong>{displayDateOnly(mission.mobilizationDate)} a {displayDateOnly(mission.executionEndDate)}</strong></div>
            <div><span>Equipe vinculada</span><strong>{mission.allocations.length} colaborador(es)</strong></div>
            <div><span>Ciclos do projeto</span><strong>{projectCycles.length}</strong></div>
          </div> : null}
          {!canManageTeam ? embedded
            ? <p className="efetivo-team-help">Somente consulta · A equipe e os ciclos podem ser alterados pelo gestor do Efetivo.</p>
            : <Alert tone="info" title="Somente consulta">Você pode consultar a equipe e os ciclos. Alterações são feitas pelo gestor do Efetivo.</Alert> : null}
          {!single ? <section className="efetivo-team-section efetivo-team-project-cycles" aria-labelledby="mission-project-cycles-title">
            <header><h3 id="mission-project-cycles-title">Ciclos do projeto</h3><p>Períodos em que a missão esteve mobilizada. A equipe herda estes ciclos por padrão.</p></header>
            <p className="efetivo-team-help">Desmobilização prevista: {displayDateOnly(mission.executionEndDate)}. Apenas a desmobilização efetiva registrada manualmente encerra um ciclo. Confirme ou corrija a mobilização do ciclo padrão em Mobilização efetiva, na gestão do projeto.</p>
            <div className="efetivo-team-cycle-list">
              {projectCycles.length ? projectCycles.map((cycle, index) => renderCycle(cycle, index)) : <p className="efetivo-team-help">Nenhum ciclo do projeto registrado.</p>}
            </div>
            {canChangeCycles ? <div className="efetivo-team-cycle-editor efetivo-team-new-project-cycle">
              <MissionPeriodFields id="new-project-cycle" value={missionCycleDraft} min={bounds.mobilizationDate} max={mission.stage === 'EXECUTION' ? undefined : bounds.demobilizationDate} startLabel="Nova mobilização" optionalEnd disabled={busy || Boolean(openProjectCycle)} onChange={setMissionCycleDraft} />
              <div className="efetivo-team-actions"><Button workflowAppearance={embedded} variant="primary" size="sm" loading={createProjectCycle.isPending} disabled={busy || Boolean(openProjectCycle) || !validCycle(missionCycleDraft)} onClick={() => confirmEmploymentCycle(undefined, confirmation => createProjectCycle.mutate({ draft: missionCycleDraft, ...confirmation }))}>Adicionar ciclo</Button></div>
            </div> : null}
            {canChangeCycles && openProjectCycle ? <Alert tone="warning" role="status">Há uma mobilização aberta. Registre a desmobilização desse ciclo antes de adicionar outra.</Alert> : null}
          </section> : null}

          <section className="efetivo-team-section" aria-labelledby="mission-team-allocation-title">
            {!single ? <header><h3 id="mission-team-allocation-title">Equipe e alocações</h3><p>Consulte todos os colaboradores por disponibilidade. Os cargos previstos servem como referência.</p></header> : null}
            {!single ? <div className="efetivo-team-role-summary" aria-label="Cobertura da equipe por cargo">
              {mission.demands.map(demand => <Badge tone={(counts.get(demand.jobRoleId) || 0) < demand.requiredCount ? 'warning' : 'neutral'} key={demand.jobRoleId}>{demand.jobRole?.name || 'Cargo'}: {counts.get(demand.jobRoleId) || 0}/{demand.requiredCount} previsto(s)</Badge>)}
            </div> : null}
            {canManageTeam && !single ? <div className="efetivo-team-allocation-form">
              <h4>Adicionar colaboradores</h4>
              {allowCycleChanges ? <MissionPeriodFields id="allocation-initial" value={period} min={bounds.mobilizationDate} max={canExtendForecast ? undefined : bounds.demobilizationDate} startLabel="Data de início/mobilização" endLabel="Data de saída/desmobilização" optionalEnd disabled={busy} onChange={setPeriod} /> : null}
              {validPeriod && exceedsForecast ? <Alert tone="warning" title="Previsão de término vencida">O término previsto do projeto é {displayDateOnly(forecastEnd)}, antes da data informada ({displayDateOnly(requiredEnd)}). Ao adicionar o colaborador, você informa a nova previsão de término e segue com a alocação.</Alert> : null}
              {!validPeriod ? <Alert tone="info">Informe uma data de entrada dentro do período da missão para consultar os colaboradores.</Alert>
                : roles.isError ? <Alert tone="danger" title="Não foi possível carregar os cargos" action={{ label: 'Tentar novamente', onClick: () => { void roles.refetch(); } }}>As datas preenchidas foram mantidas.</Alert> : null}
              <div className="efetivo-team-actions efetivo-allocation-add-actions">
                <Button workflowAppearance={embedded} variant="primary" size="sm" loading={add.isPending} disabled={busy || !validPeriod || roles.isError} onClick={() => setTeamPickerOpen(true)}>Adicionar colaborador à equipe</Button>
              </div>
            </div> : null}
            {canManageTeam && allowCycleChanges && !single ? <p className="efetivo-team-help">Sem data de saída, o ciclo individual permanece aberto. Os ciclos individuais podem ser ajustados abaixo sem apagar o histórico.</p> : null}
            <div className="efetivo-team-stack" role="group" aria-labelledby={single ? undefined : 'mission-allocated-team-title'} aria-label={single ? 'Ciclos do colaborador' : undefined}>
              {!single ? <h4 id="mission-allocated-team-title">Equipe alocada <span className="efetivo-team-help">({mission.allocations.length})</span></h4> : null}
              {shownAllocations.length ? shownAllocations.map(allocation => {
                const ownCycles = allocation.cycles || [];
                const inherited = ownCycles.length === 0 && !allocation.mobilizationDate && !allocation.demobilizationDate;
                const visibleCycles: MobilizationCycle[] = missionAllocationPeriods(allocation, mission)
                  .map(period => ownCycles.find(cycle => cycle.id === period.id) || projectCycles.find(cycle => cycle.id === period.id))
                  .filter((cycle): cycle is MobilizationCycle => Boolean(cycle));
                const hasInheritedCycles = visibleCycles.some(cycle => !ownCycles.some(own => own.id === cycle.id));
                const allocationPeriod = missionAllocationPeriod(allocation, mission);
                const openCycle = ownCycles.find(cycle => !cycle.demobilizationDate) || null;
                const adding = canChangeCycles && addingCycleAllocationId === allocation.id;
                return <Card padding="sm" className="efetivo-team-person-card" key={allocation.id} data-allocation-id={allocation.id}>
                  <header className="efetivo-team-person-heading">
                    <div><h4>{allocation.collaborator?.name || 'Colaborador'}</h4><p>{allocation.jobRole?.name || allocation.collaborator?.role || 'Cargo não informado'}</p><CollaboratorSkillTags skillLevels={allocation.collaborator?.skillLevels} /></div>
                    <Badge tone={inherited ? 'neutral' : 'info'}>{inherited ? 'Segue os ciclos do projeto' : 'Ciclos individuais'}</Badge>
                  </header>
                  {!mission.demands.some(demand => demand.jobRoleId === allocation.jobRoleId) ? <Badge tone="warning">Cargo fora do planejamento</Badge> : null}
                  {allocation.collaborator?.isActive === false ? <Badge tone="warning">Colaborador inativo</Badge> : null}
                  {allocation.allowMissionOverlap ? <Badge tone="warning">Sobreposição confirmada</Badge> : null}
                  {canManageTeam ? <div className="efetivo-team-actions">
                    {canEditCycles && hasInheritedCycles ? <Button workflowAppearance={embedded} variant="secondary" size="sm" loading={initializeCycles.isPending && initializeCycles.variables === allocation.id} disabled={busy} onClick={() => initializeCycles.mutate(allocation.id)}>Personalizar ciclos</Button>
                      : canChangeCycles && !inherited ? <Button workflowAppearance={embedded} variant="secondary" size="sm" disabled={busy || Boolean(openCycle)} onClick={event => { addCycleTrigger.current = event.currentTarget; setAddingCycleAllocationId(allocation.id); setAllocationCycleDraft(emptyPeriod()); }}>Novo ciclo individual</Button> : null}
                    {embedded ? <Button workflowAppearance variant="danger" aria-label={`Remover ${allocation.collaborator?.name || 'colaborador'} da equipe`} loading={remove.isPending && remove.variables === allocation.id} disabled={busy} onClick={() => remove.mutate(allocation.id)}>Remover da equipe</Button> : <RemoveIconButton label={`Remover ${allocation.collaborator?.name || 'colaborador'} da equipe`} loading={remove.isPending && remove.variables === allocation.id} disabled={busy} onClick={() => remove.mutate(allocation.id)} />}
                  </div> : null}
                  <div className="efetivo-team-cycle-list">
                    {visibleCycles.length ? visibleCycles.map((cycle, index) => renderCycle(cycle, index, allocation, !ownCycles.some(own => own.id === cycle.id)))
                      : <p className="efetivo-team-help">Período de participação: {displayDateOnly(allocationPeriod.startDate)} a {displayDateOnly(allocationPeriod.endDate)}.<br />Nenhum ciclo {inherited ? 'do projeto' : 'individual'} registrado.</p>}
                  </div>
                  {adding ? <div className="efetivo-team-cycle-editor">
                    <MissionPeriodFields id={'new-person-cycle-' + allocation.id} value={allocationCycleDraft} min={independentIndividualDates ? '' : bounds.mobilizationDate} max={independentIndividualDates ? undefined : bounds.demobilizationDate} startLabel="Nova mobilização" optionalEnd disabled={busy} onChange={setAllocationCycleDraft} />
                    <div className="efetivo-team-actions"><Button workflowAppearance={embedded} variant="secondary" size="sm" disabled={busy} onClick={() => setAddingCycleAllocationId(null)}>Cancelar</Button><Button workflowAppearance={embedded} variant="primary" size="sm" loading={createPersonCycle.isPending} disabled={busy || !validCycle(allocationCycleDraft)} onClick={() => confirmEmploymentCycle(allocation.id, confirmation => createPersonCycle.mutate({ allocationId: allocation.id, draft: allocationCycleDraft, ...confirmation }))}>Adicionar ciclo</Button></div>
                  </div> : null}
                  {canChangeCycles && openCycle ? <Alert tone="warning" role="status">{allocation.collaborator?.name} ainda está mobilizado. Registre a desmobilização antes de criar outro ciclo.</Alert> : null}
                </Card>;
              }) : <EmptyState title="Nenhuma pessoa alocada" description={canManageTeam ? 'Selecione um colaborador para compor a equipe.' : 'A equipe desta missão ainda não foi definida.'} />}
            </div>
          </section>
        </div>
  );

  const collaboratorTabs = (allocation: PlanningMission['allocations'][number]) => {
    const date = (referenceDate || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())).slice(0, 10);
    const end = bounds.demobilizationDate > date ? bounds.demobilizationDate : date;
    const tabs = [['cycles', 'Mobilização'], ['profile', 'Documentação e habilidades']] as const;
    return <>
      <div className="efetivo-segmented efetivo-collaborator-tabs" role="tablist" aria-label="Informações do colaborador">
        {tabs.map(([value, label]) => <button type="button" role="tab" key={value} id={`collaborator-tab-${value}`} aria-selected={collaboratorTab === value} aria-controls="collaborator-tab-panel" className={collaboratorTab === value ? 'active' : ''} onClick={() => setCollaboratorTab(value)}>{label}</button>)}
      </div>
      <div role="tabpanel" id="collaborator-tab-panel" aria-labelledby={`collaborator-tab-${collaboratorTab}`}>
        {collaboratorTab === 'cycles' ? content : <CollaboratorDocumentsAndSkills collaboratorId={allocation.collaboratorId} skillLevels={allocation.collaborator?.skillLevels} date={date} endDate={end} projectId={mission.projectId} />}
      </div>
    </>;
  };

  return (
    <>
      {embedded ? content : <Modal open={open} onClose={onClose} appearance="design-system" size="lg" fullscreenOnMobile={false}
        title={single ? (shownAllocations[0]?.collaborator?.name || 'Colaborador') + ' · ' + mission.project.code : 'Equipe · ' + mission.project.code} ariaDescribedBy="mission-allocation-description"
        panelClassName="efetivo-dialog efetivo-team-v2 efetivo-team-management-dialog"
        closeOnEscape={!busy} showCloseButton={!busy}
        footer={<Button workflowAppearance={embedded} variant="secondary" size="sm" disabled={busy} onClick={onClose}>Fechar</Button>}>{single && shownAllocations[0] ? collaboratorTabs(shownAllocations[0]) : content}</Modal>}
      {canManageTeam && teamPickerOpen ? <MissionTeamSelector
        mission={mission}
        planId={mission.planId}
        roles={roles.data || []}
        selectedIds={EMPTY_IDS}
        excludedIds={mission.allocations.map(allocation => allocation.collaboratorId)}
        allocationPeriods={[]}
        startDate={requestedPeriod.mobilizationDate}
        endDate={requestedPeriod.demobilizationDate || (bounds.demobilizationDate < requestedPeriod.mobilizationDate ? requestedPeriod.mobilizationDate : bounds.demobilizationDate)}
        loading={roles.isLoading}
        disabled={busy}
        autoOpen
        singleSelection
        minSelected={1}
        onAllocationPeriodsChange={() => {}}
        onCancel={() => setTeamPickerOpen(false)}
        onChange={(_ids, overlapIds, inactiveIds, selected, preAdmissionIds) => {
          setTeamPickerOpen(false);
          const collaborator = selected[0];
          if (!collaborator?.jobRoleId) {
            toast('Selecione um colaborador com cargo operacional ativo.', 'error');
            return;
          }
          const payload: AllocationPayload = {
            collaboratorId: collaborator.id,
            jobRoleId: collaborator.jobRoleId,
            mobilizationDate: requestedPeriod.mobilizationDate,
            ...(requestedPeriod.demobilizationDate ? { demobilizationDate: requestedPeriod.demobilizationDate } : {}),
            allowMissionOverlap: overlapIds.includes(collaborator.id),
            allowInactiveCollaborator: inactiveIds.includes(collaborator.id),
            allowPreAdmissionCollaborator: preAdmissionIds.includes(collaborator.id)
          };
          if (!exceedsForecast) {
            add.mutate(payload);
            return;
          }
          extendForecastAndAdd.reset();
          setForecastPrompt({
            payload,
            conflict: {
              collaboratorName: collaborator.name,
              admissionDate: collaborator.admissionDate,
              entryDate: requestedPeriod.mobilizationDate,
              requiredDate: requiredEnd,
              forecastEnd
            }
          });
        }}
      /> : null}
      <MissionForecastEndDialog
        conflict={open && canManageTeam ? forecastPrompt?.conflict || null : null}
        saving={extendForecastAndAdd.isPending}
        error={extendForecastAndAdd.error?.message || null}
        onCancel={() => setForecastPrompt(null)}
        onConfirm={executionEndDate => { if (forecastPrompt) extendForecastAndAdd.mutate({ executionEndDate, payload: forecastPrompt.payload }); }}
      />
      <ConfirmDialog appearance="design-system" open={canEditCycles && Boolean(pendingEmploymentAction)} title="Confirmar condição dos colaboradores?" description="Este ciclo inclui colaboradores inativos ou em pré-admissão, ainda sem ativação pelo RH. Confirme a mobilização nessas condições." highlight={pendingEmploymentAction?.names.join(', ')} confirmLabel="Confirmar e salvar" confirmDisabled={busy} danger={false} onConfirm={() => { if (!canEditCycles || busy) return; const action = pendingEmploymentAction; setPendingEmploymentAction(null); action?.confirm(); }} onCancel={() => setPendingEmploymentAction(null)} />
      <ConfirmDialog appearance="design-system" open={canChangeCycles && Boolean(pendingDelete)} title="Remover este ciclo individual?" description="O período deixará de contar como mobilizado. Se este for o último ciclo próprio, o colaborador voltará a seguir os ciclos gerais do projeto." highlight={pendingDelete ? `${pendingDelete.collaboratorName} · ${displayDateOnly(pendingDelete.cycle.mobilizationDate)}` : undefined} confirmLabel={deletePersonCycle.isPending ? 'Removendo…' : 'Remover ciclo'} confirmDisabled={busy} danger onConfirm={() => canChangeCycles && !busy && pendingDelete && deletePersonCycle.mutate({ allocationId: pendingDelete.allocationId, cycleId: pendingDelete.cycle.id })} onCancel={() => { if (!busy) setPendingDelete(null); }} />
    </>
  );
}
