import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  documentationUnmetSummary,
  getProjectDocumentationFit,
  listDocumentationProjects,
  listPlanningAbsences,
  listPlanningCollaborators,
  listPlanningMissions,
  type PlanningCollaborator,
  type PlanningJobRole,
  type PlanningMission
} from '../../../api/efetivoPlanning';
import { Alert, Badge, Button, Card, EmptyState, Field, SearchInput, Select, Skeleton, Switch } from '../../../components/ui/ds';
import { RemoveIconButton } from '../../../components/ui/RemoveIconButton';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Modal } from '../../../components/ui/Modal';
import { displayDateOnly } from '../../../utils/calendarGrid';
import { AVAILABILITY_STATUSES, buildMissionAvailabilityColumns, unavailableReasonText, type AvailabilityStatus } from '../../../utils/collaboratorAvailability';
import { allocationOverlapsPeriod } from '../../../utils/missionAllocationPeriod';
import { isOffshoreJobRole, jobRoleFilterOptions } from '../../../utils/jobRoleDisplay';
import { filterCollaboratorsByActivity, filterMissionTeamCollaborators, missionTeamCollaboratorPeriods, plannedRoleCoverage, plannedRoleIdSet, toggleMissionCollaborator, type CollaboratorActivityFilter, type PlannedTeamRole } from '../../../utils/missionTeam';
import { MissionPeriodFields, type MissionPeriodDraft } from './MissionPeriodFields';
import { ConectaCompliancePanel, ConectaComplianceProvider } from './ConectaCompliancePanel';
import { CollaboratorSkillTags } from '../../../components/efetivo/CollaboratorSkillTags';
import { COLLABORATOR_SKILLS, collaboratorSkillLevel, meetsCollaboratorSkill, type CollaboratorSkillKey } from '../../../../../shared/modules/collaborator-skills.js';
import '../EfetivoTeam.ds.css';

const COLUMN_META: Record<AvailabilityStatus, { label: string; description: string }> = {
  AVAILABLE: { label: 'Disponíveis', description: 'Livres durante todo o período' },
  AWAITING_MOBILIZATION: { label: 'Aguardando mobilização', description: 'Já previstos em outra missão' },
  MOBILIZED: { label: 'Mobilizados', description: 'Alocados em missão no período' },
  ON_VACATION: { label: 'De férias', description: 'Férias sobrepostas às datas' }
};

type AllocationPeriodDraft = {
  collaboratorId: string;
  mobilizationDate: string;
  demobilizationDate: string;
};

function initials(name: string) {
  return name.split(' ').filter(Boolean).map(part => part[0]).slice(0, 2).join('').toLocaleUpperCase('pt-BR');
}

function selectedAllocationCollaborator(mission: PlanningMission | null, collaboratorId: string) {
  return mission?.allocations.find(allocation => allocation.collaboratorId === collaboratorId)?.collaborator || null;
}

const EMPTY_IDS: string[] = [];

export function MissionTeamSelector({ mission, projectId, planId, roles, plannedRoles, selectedIds, allocationPeriods, startDate, endDate, loading, disabled, allowIndividualPeriods = true, error, autoOpen = false, minSelected = 0, singleSelection = false, excludedIds = EMPTY_IDS, onChange, onAllocationPeriodsChange, onCancel }: {
  mission: PlanningMission | null;
  /** Projeto da equipe quando a missão ainda não existe (para o filtro de documentação exigida). */
  projectId?: string;
  planId?: string;
  roles: PlanningJobRole[];
  plannedRoles?: PlannedTeamRole[];
  selectedIds: string[];
  allocationPeriods: AllocationPeriodDraft[];
  startDate: string;
  endDate: string;
  loading: boolean;
  disabled: boolean;
  allowIndividualPeriods?: boolean;
  error?: string;
  autoOpen?: boolean;
  minSelected?: number;
  singleSelection?: boolean;
  excludedIds?: string[];
  onChange: (value: string[], confirmedMissionOverlapCollaboratorIds: string[], confirmedInactiveCollaboratorIds: string[], selectedCollaborators: PlanningCollaborator[], confirmedPreAdmissionCollaboratorIds: string[]) => void;
  onAllocationPeriodsChange: (value: AllocationPeriodDraft[]) => void;
  onCancel?: () => void;
}) {
  const [open, setOpen] = useState(autoOpen);
  const closeDialog = () => { setOpen(false); setEditingPeriod(null); onCancel?.(); };
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [skillFilter, setSkillFilter] = useState<CollaboratorSkillKey | ''>('');
  const [skillMinLevel, setSkillMinLevel] = useState(1);
  const matchesSkill = (person: PlanningCollaborator) => meetsCollaboratorSkill(person.skillLevels, skillFilter, skillMinLevel);
  const bySkillLevel = (left: PlanningCollaborator, right: PlanningCollaborator) => skillFilter
    ? collaboratorSkillLevel(right.skillLevels, skillFilter) - collaboratorSkillLevel(left.skillLevels, skillFilter)
    : 0;
  const [activityFilter, setActivityFilter] = useState<CollaboratorActivityFilter>('ACTIVE');
  const [preAdmissionConfirmationIds, setPreAdmissionConfirmationIds] = useState<string[]>([]);
  const [inactiveConfirmationIds, setInactiveConfirmationIds] = useState<string[]>([]);
  const [draftIds, setDraftIds] = useState<string[]>(selectedIds);
  const [overlapConfirmationIds, setOverlapConfirmationIds] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [offshoreOnly, setOffshoreOnly] = useState(false);
  const [editingPeriod, setEditingPeriod] = useState<AllocationPeriodDraft | null>(null);
  const editingCollaboratorId = editingPeriod?.collaboratorId;
  const validPeriod = Boolean(/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && startDate <= endDate);
  const collaborators = useQuery({
    queryKey: ['efetivo-mission-team-collaborators', startDate, 'include-inactive'],
    queryFn: () => listPlanningCollaborators({ date: startDate, includeInactive: true }),
    enabled: open && validPeriod
  });
  const missions = useQuery({
    queryKey: ['efetivo-planning-missions', 'team-availability', planId || 'official'],
    queryFn: () => listPlanningMissions({ planId }),
    enabled: open && validPeriod
  });
  const absences = useQuery({
    queryKey: ['efetivo-mission-team-absences', startDate, endDate],
    queryFn: () => listPlanningAbsences({ startDate, endDate }),
    enabled: open && validPeriod
  });
  // Documentação exigida pelo projeto (cadastrada no planejamento): filtro opcional, desligado por padrão.
  // Só organiza a lista; não impede selecionar quem estiver fora dele.
  const [documentationOnly, setDocumentationOnly] = useState(false);
  const documentationProjectId = projectId || mission?.projectId || '';
  const documentationProjects = useQuery({ queryKey: ['efetivo-documentation-projects'], queryFn: listDocumentationProjects, staleTime: 60_000, enabled: open && Boolean(documentationProjectId) });
  const projectRequirements = documentationProjects.data?.find(item => item.projectId === documentationProjectId)?.requirements || [];
  const documentationFit = useQuery({
    queryKey: ['efetivo-documentation-fit', documentationProjectId, startDate, endDate, 'include-inactive'],
    queryFn: () => getProjectDocumentationFit({ projectId: documentationProjectId, date: startDate, endDate, includeInactive: true }),
    enabled: open && validPeriod && projectRequirements.length > 0
  });
  const fitById = useMemo(() => documentationFit.data ? new Map(documentationFit.data.collaborators.map(row => [row.collaboratorId, row])) : null, [documentationFit.data]);
  const matchesDocumentation = (person: PlanningCollaborator) => !documentationOnly || !fitById || fitById.get(person.id)?.fit === true;
  const documentationFitBadge = (collaboratorId: string) => {
    const row = fitById?.get(collaboratorId);
    if (!row || row.fit === null) return null;
    return <Badge tone={row.fit ? 'success' : 'warning'} multiline>{row.fit ? 'Documentação da obra em dia' : `Documentação da obra: ${documentationUnmetSummary(row)}`}</Badge>;
  };
  useEffect(() => {
    if (open) setDraftIds(selectedIds);
  }, [open, selectedIds]);
  useEffect(() => {
    if (editingCollaboratorId) document.getElementById('mission-team-candidate-mobilization')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [editingCollaboratorId]);

  const options = useMemo(() => {
    const result = (collaborators.data || []).filter(item => !excludedIds.includes(item.id));
    for (const collaboratorId of selectedIds) {
      if (result.some(item => item.id === collaboratorId)) continue;
      const collaborator = selectedAllocationCollaborator(mission, collaboratorId);
      if (!collaborator) continue;
      result.push({
        id: collaborator.id,
        name: collaborator.name,
        role: collaborator.role,
        jobRoleId: collaborator.jobRoleId,
        admissionDate: null,
        terminationDate: null,
        isActive: collaborator.isActive ?? true,
        rhStatus: collaborator.rhStatus,
        skillLevels: collaborator.skillLevels,
        status: 'OUTSIDE_EMPLOYMENT' as const,
        plannedUtilization90d: null,
        vacationAlert: null
      });
    }
    return result;
  }, [collaborators.data, excludedIds, mission, selectedIds]);
  const periodsByCollaboratorId = useMemo(() => new Map(options.map(collaborator => [
    collaborator.id,
    missionTeamCollaboratorPeriods({ mission, collaboratorId: collaborator.id, startDate, endDate, allocationPeriods, singleSelection })
  ])), [allocationPeriods, endDate, mission, options, singleSelection, startDate]);
  const complianceRequests = options.flatMap(person => (periodsByCollaboratorId.get(person.id) || []).map(period => ({ collaboratorId: person.id, date: period.startDate, endDate: period.endDate })));
  const documentation = (collaboratorId: string) => (periodsByCollaboratorId.get(collaboratorId) || []).map(period => <ConectaCompliancePanel key={period.startDate + ':' + period.endDate} collaboratorId={collaboratorId} date={period.startDate} endDate={period.endDate} compact />);
  const { columns, otherUnavailable, unavailable } = useMemo(() => validPeriod
    ? buildMissionAvailabilityColumns(filterCollaboratorsByActivity(options, 'ACTIVE'), missions.data || [], absences.data || [], startDate, endDate, mission?.id, periodsByCollaboratorId)
    : buildMissionAvailabilityColumns([], [], [], '2000-01-01', '2000-01-01'),
  [absences.data, endDate, mission?.id, missions.data, options, periodsByCollaboratorId, startDate, validPeriod]);
  const operationalRoleIds = useMemo(() => new Set(roles.filter(role => (role.isAvailableInWorkforce ?? (role.isOperational || role.hasOperationalCollaborators))).map(role => role.id)), [roles]);
  const plannedIds = useMemo(() => plannedRoleIdSet(plannedRoles), [plannedRoles]);
  const filterByPlan = Boolean(plannedRoles?.length) && !showAll;
  const inPlan = (jobRoleId: string | null | undefined) => !filterByPlan || plannedIds.has(jobRoleId || '');
  // O cargo e a variante Onshore/Offshore do mesmo nível são uma opção só; o filtro offshore separa os habilitados.
  const roleOptions = jobRoleFilterOptions(roles.filter(role => (role.isAvailableInWorkforce ?? (role.isOperational || role.hasOperationalCollaborators)) && inPlan(role.id)));
  const selectedRoleIds = roleFilter ? new Set(roleOptions.find(role => role.id === roleFilter)?.roleIds || [roleFilter]) : null;
  const matchesRole = (person: PlanningCollaborator) => (!selectedRoleIds || selectedRoleIds.has(person.jobRoleId || ''))
    && (!offshoreOnly || isOffshoreJobRole(person.role));
  const coverage = plannedRoleCoverage(plannedRoles, options.filter(collaborator => draftIds.includes(collaborator.id)));
  const selectedPeople = options.filter(collaborator => selectedIds.includes(collaborator.id));
  const roleSummary = [...selectedPeople.reduce((summary, collaborator) => {
    const label = collaborator.role || 'Cargo não informado';
    summary.set(label, (summary.get(label) || 0) + 1);
    return summary;
  }, new Map<string, number>())].sort(([left], [right]) => left.localeCompare(right, 'pt-BR'));
  const queryLoading = loading || collaborators.isLoading || missions.isLoading || absences.isLoading;
  const queryError = collaborators.isError || missions.isError || absences.isError;
  const visibleIds = new Set(AVAILABILITY_STATUSES.flatMap(status => columns[status].map(entry => entry.collaborator.id)));
  const hiddenSelected = options.filter(collaborator => draftIds.includes(collaborator.id) && !visibleIds.has(collaborator.id)
    && (activityFilter === 'ACTIVE' || collaborator.isActive !== false));
  // Quem ficou fora do quadro também responde à busca, para achar alguém pelo nome.
  const unavailableMatches = unavailable.filter(entry => filterMissionTeamCollaborators([entry.collaborator], search).length > 0);
  const inactivePeople = filterMissionTeamCollaborators(filterCollaboratorsByActivity(options, 'INACTIVE'), search)
    .filter(person => matchesRole(person) && matchesSkill(person) && matchesDocumentation(person))
    .sort(bySkillLevel);
  const preAdmissionDraftIds = options.filter(person => person.rhStatus === 'PRE_ADMISSION' && draftIds.includes(person.id)).map(person => person.id);
  const inactiveDraftIds = options.filter(person => person.isActive === false && draftIds.includes(person.id)).map(person => person.id);
  const blockedDraftIds = new Set([
    ...columns.ON_VACATION.map(entry => entry.collaborator.id),
    ...unavailable.filter(entry => entry.collaborator.isActive !== false).map(entry => entry.collaborator.id)
  ].filter(id => draftIds.includes(id)));
  const existingConfirmedOverlapIds = mission?.allocations
    .filter(allocation => allocation.allowMissionOverlap)
    .map(allocation => allocation.collaboratorId) || [];
  const overlappingDraftIds = draftIds.filter(id => !existingConfirmedOverlapIds.includes(id)
    && (missions.data || []).some(otherMission => otherMission.id !== mission?.id
      && otherMission.scheduleStatus === 'CONFIRMED'
      && otherMission.allocations.some(allocation => allocation.collaboratorId === id
        && periodsByCollaboratorId.get(id)?.some(period => allocationOverlapsPeriod(allocation, otherMission, period.startDate, period.endDate)))));
  const applyTeam = (confirmedIds: string[] = [], confirmedInactiveIds: string[] = [], confirmedPreAdmissionIds: string[] = []) => {
    if (disabled || !validPeriod || queryLoading || queryError || draftIds.length < minSelected || blockedDraftIds.size || editingPeriod) return;
    onChange(draftIds, [...new Set([
      ...existingConfirmedOverlapIds.filter(id => draftIds.includes(id)),
      ...confirmedIds
    ])], confirmedInactiveIds, options.filter(item => draftIds.includes(item.id)), confirmedPreAdmissionIds);
    setOverlapConfirmationIds([]);
    setInactiveConfirmationIds([]);
    setPreAdmissionConfirmationIds([]);
    setOpen(false);
  };
  const requestApplyTeam = () => {
    if (disabled || !validPeriod || queryLoading || queryError || draftIds.length < minSelected || blockedDraftIds.size || editingPeriod) return;
    if (overlappingDraftIds.length || inactiveDraftIds.length || preAdmissionDraftIds.length) {
      setOverlapConfirmationIds(overlappingDraftIds);
      setInactiveConfirmationIds(inactiveDraftIds);
      setPreAdmissionConfirmationIds(preAdmissionDraftIds);
      return;
    }
    applyTeam();
  };
  const updateAllocationPeriod = (collaboratorId: string, value: MissionPeriodDraft) => {
    onAllocationPeriodsChange([
      ...allocationPeriods.filter(period => period.collaboratorId !== collaboratorId),
      { collaboratorId, ...value }
    ]);
  };
  const toggleDraft = (current: string[], collaboratorId: string, checked: boolean) => singleSelection
    ? checked ? [collaboratorId] : []
    : toggleMissionCollaborator(current, collaboratorId, checked);

  return (
    <>
      {autoOpen ? null : <fieldset className="efetivo-team-fieldset efetivo-form-wide efetivo-team-v2">
        <legend>Equipe da missão</legend>
        <div className="efetivo-team-picker-trigger">
          <div><strong>{selectedIds.length} {selectedIds.length === 1 ? 'colaborador selecionado' : 'colaboradores selecionados'}</strong><span>Consulte a disponibilidade considerando todas as datas da programação.</span></div>
          <Button variant="secondary" size="sm" disabled={disabled} onClick={() => { setSearch(''); setRoleFilter(''); setSkillFilter(''); setSkillMinLevel(1); setDocumentationOnly(false); setOverlapConfirmationIds([]); setInactiveConfirmationIds([]); setOpen(true); }}>Ver colaboradores</Button>
        </div>
        {!validPeriod ? <p className="efetivo-team-help">Preencha a mobilização e o fim da execução para consultar os colaboradores.</p> : null}
        {roleSummary.length ? <div className="efetivo-team-role-summary" aria-label="Resumo da equipe por cargo">{roleSummary.map(([role, count]) => <Badge key={role}>{role} · {count}</Badge>)}</div> : null}
        {selectedIds.length && mission && allowIndividualPeriods ? <p className="efetivo-team-help" aria-label="Ciclos de mobilização da equipe">Salve a programação e use “Equipe” na missão para gerenciar ciclos de mobilização, pausas, retornos e datas individuais.</p> : null}
        {selectedIds.length && !allowIndividualPeriods ? <p className="efetivo-team-help" aria-label="Primeiro ciclo da equipe inicial">Todos os colaboradores selecionados seguirão as datas gerais. Os ciclos individuais poderão ser personalizados durante a execução.</p> : null}
        {selectedIds.length && !mission && allowIndividualPeriods ? <section className="efetivo-team-section" aria-label="Mobilização e desmobilização por colaborador">
          <header><h4>Datas individuais da equipe</h4><p>As datas gerais são usadas como padrão. Ajuste somente quem entra ou sai em outro dia.</p></header>
          {selectedIds.map(collaboratorId => {
            const collaborator = options.find(item => item.id === collaboratorId);
            const period = allocationPeriods.find(item => item.collaboratorId === collaboratorId) || { collaboratorId, mobilizationDate: startDate, demobilizationDate: endDate };
            return <div className="efetivo-team-cycle-row" key={collaboratorId}>
              <div className="efetivo-team-person-heading"><div><strong>{collaborator?.name || 'Colaborador selecionado'}</strong><p>{collaborator?.role || 'Cargo não informado'}</p><CollaboratorSkillTags skillLevels={collaborator?.skillLevels} /></div></div>
              <MissionPeriodFields id={'mission-team-' + collaboratorId} value={period} min={startDate} max={endDate} disabled={disabled} onChange={value => updateAllocationPeriod(collaboratorId, value)} />
            </div>;
          })}
        </section> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </fieldset>}

      {typeof document === 'undefined' ? null : createPortal(<Modal open={open} onClose={closeDialog}
        appearance="design-system" size="lg" fullscreenOnMobile={false} title="Colaboradores por disponibilidade"
        ariaDescribedBy="mission-team-dialog-description" backdropClassName="efetivo-team-availability-backdrop"
        panelClassName="efetivo-dialog efetivo-team-v2 efetivo-team-selection-dialog"
        footer={<>
          <Button variant="secondary" size="sm" onClick={closeDialog}>Cancelar</Button>
          <Button variant="primary" size="sm" disabled={disabled || !validPeriod || queryLoading || queryError || draftIds.length < minSelected || blockedDraftIds.size > 0 || Boolean(editingPeriod)} onClick={requestApplyTeam}>{singleSelection ? 'Adicionar à equipe' : 'Aplicar equipe'}</Button>
        </>}>
        <ConectaComplianceProvider requests={complianceRequests} enabled={open && validPeriod}>
        <div className="efetivo-team-stack">
          <p className="efetivo-dialog-description" id="mission-team-dialog-description">{validPeriod ? displayDateOnly(startDate) + ' a ' + displayDateOnly(endDate) + ' · ' : ''}Pessoas já alocadas podem ser selecionadas mediante confirmação.</p>
          <div className="efetivo-team-selection-toolbar">
            <Field id="mission-team-activity" label="Situação cadastral" optionalText="">
              <Select size="sm" value={activityFilter} onChange={event => setActivityFilter(event.target.value as CollaboratorActivityFilter)}><option value="ACTIVE">Ativos</option><option value="INACTIVE">Inativos</option><option value="ALL">Todos</option></Select>
            </Field>
            <SearchInput size="sm" label="Buscar por nome ou cargo" placeholder="Buscar por nome ou cargo" value={search} onChange={setSearch} />
            {plannedRoles?.length ? <Button variant="secondary" size="sm" onClick={() => setShowAll(value => !value)}>{showAll ? 'Somente cargos planejados' : 'Mostrar todos os colaboradores'}</Button> : null}
            <Field id="mission-team-role-filter" label="Filtrar por cargo" optionalText="">
              <Select size="sm" value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="">Todos os cargos</option>{roleOptions.map(role => <option value={role.id} key={role.id}>{role.name}</option>)}</Select>
            </Field>
            <Field id="mission-team-skill-filter" label="Habilidade" optionalText="">
              <Select size="sm" value={skillFilter} onChange={event => setSkillFilter(event.target.value as CollaboratorSkillKey | '')}><option value="">Todas as habilidades</option>{COLLABORATOR_SKILLS.map(skill => <option value={skill.key} key={skill.key}>{skill.label}</option>)}</Select>
            </Field>
            {skillFilter ? <Field id="mission-team-skill-level" label="Nível mínimo" optionalText="">
              <Select size="sm" value={String(skillMinLevel)} onChange={event => setSkillMinLevel(Number(event.target.value))}><option value="1">1 · Em desenvolvimento ou mais</option><option value="2">2 · Intermediário ou mais</option><option value="3">3 · Apto</option></Select>
            </Field> : null}
            <Switch id="mission-team-offshore-filter" label="Somente habilitados offshore" description="Cargos com a marcação Onshore/Offshore." checked={offshoreOnly} onChange={event => setOffshoreOnly(event.target.checked)} />
            {projectRequirements.length ? <Switch id="mission-team-documentation-filter" label="Somente com a documentação do projeto em dia" description={`${projectRequirements.map(item => item.typeCode).join(', ')} válidos em todo o período.`} checked={documentationOnly} onChange={event => setDocumentationOnly(event.target.checked)} /> : null}
          </div>
          {documentationOnly ? <p className="efetivo-team-help" role="status">{documentationFit.isError ? 'Não foi possível conferir a documentação; o filtro de documentação foi ignorado.' : documentationFit.isLoading ? 'Conferindo a documentação exigida pelo projeto…' : 'Filtro de documentação ativo: mostra só quem tem toda a documentação exigida em dia no período. Ele não impede selecionar outras pessoas.'}</p> : null}
          <p className="efetivo-team-selection-count" role="status">{draftIds.length} selecionado(s)</p>
          {blockedDraftIds.size ? <Alert tone="warning">Há colaboradores selecionados com férias ou outra indisponibilidade no período. Ajuste as datas individuais ou remova-os da seleção.</Alert> : null}
          {editingPeriod ? <section className="efetivo-team-section" aria-label="Definir período individual">
            <header><h4>Período de {options.find(person => person.id === editingPeriod.collaboratorId)?.name}</h4><p>Informe as datas em que o colaborador participará da missão. A disponibilidade será calculada para esse período.</p></header>
            <MissionPeriodFields id="mission-team-candidate" value={editingPeriod} min={startDate} max={endDate} endLabel="Saída da missão" disabled={disabled} onChange={value => setEditingPeriod(current => current ? { ...current, ...value } : current)} />
            <div className="efetivo-team-actions">
              <Button variant="secondary" size="sm" onClick={() => setEditingPeriod(null)}>Cancelar datas</Button>
              <Button variant="primary" size="sm" disabled={disabled || !editingPeriod.mobilizationDate || !editingPeriod.demobilizationDate || editingPeriod.mobilizationDate < startDate || editingPeriod.demobilizationDate > endDate || editingPeriod.mobilizationDate > editingPeriod.demobilizationDate} onClick={() => { updateAllocationPeriod(editingPeriod.collaboratorId, editingPeriod); setEditingPeriod(null); }}>Aplicar datas individuais</Button>
            </div>
          </section> : null}
          {plannedRoles?.length ? <p className="efetivo-team-help" aria-label="Cobertura dos cargos planejados">{coverage.rows.map(row => `${row.role.name}: ${row.selected}/${row.role.requiredCount}`).join(' · ')}</p> : null}
          {draftIds.length < minSelected ? <p className="efetivo-team-help">Selecione ao menos {minSelected} colaborador(es) para aplicar a equipe.</p> : null}
          {!validPeriod ? <EmptyState title="Informe o período da missão" description="Preencha a mobilização e o fim da execução para calcular quais colaboradores estarão disponíveis." />
            : queryLoading ? <div aria-label="Calculando disponibilidade no período" aria-busy="true"><Skeleton variant="card" height={160} /></div>
              : queryError ? <Alert tone="danger" title="Não foi possível consultar a disponibilidade" action={{ label: 'Tentar novamente', onClick: () => { void Promise.all([collaborators.refetch(), missions.refetch(), absences.refetch()]); } }}>A seleção foi mantida. Tente atualizar a consulta.</Alert>
                : <>
                  {otherUnavailable ? <Alert tone="info">{otherUnavailable} colaborador(es) não estará disponível no período por folga, afastamento, admissão posterior ou fim do vínculo e não aparece no quadro.{unavailableMatches.length ? <details className="efetivo-team-unavailable"><summary>Ver quem e por quê</summary><ul>{unavailableMatches.map(entry => <li key={entry.collaborator.id}><strong>{entry.collaborator.name}</strong> · {unavailableReasonText(entry, { startDate, endDate })}</li>)}</ul></details> : null}</Alert> : null}
                  {hiddenSelected.length ? <section className="efetivo-team-section" aria-label="Selecionados fora do quadro">
                    <header><h4>Selecionados fora do quadro</h4><p>Use o filtro Inativos para consultar os colaboradores desligados.</p></header>
                    {hiddenSelected.map(collaborator => <div className="efetivo-team-cycle-row" key={collaborator.id}>
                      <div className="efetivo-team-person-heading"><div><strong>{collaborator.name}</strong><p>{collaborator.role || 'Cargo não informado'}</p><CollaboratorSkillTags skillLevels={collaborator.skillLevels} /></div></div>
                      {documentation(collaborator.id)}
                      <div className="efetivo-team-actions"><RemoveIconButton label={`Remover colaborador ${collaborator.name}`} disabled={disabled} onClick={() => setDraftIds(current => toggleDraft(current, collaborator.id, false))} /></div>
                    </div>)}
                  </section> : null}
                  {activityFilter !== 'ACTIVE' ? <section className="efetivo-team-section" aria-label="Colaboradores inativos">
                    <p className="efetivo-team-help">Colaboradores inativos podem ser selecionados para registrar o histórico de mobilização e desmobilização, mediante confirmação.</p>
                    <div className="efetivo-team-stack">{inactivePeople.map(person => {
                      const selected = draftIds.includes(person.id);
                      const hasRole = Boolean(person.jobRoleId && operationalRoleIds.has(person.jobRoleId));
                      return <Card padding="sm" selected={selected} className="efetivo-team-choice-card" key={person.id}>
                        <label className="efetivo-team-choice"><input type="checkbox" checked={selected} disabled={disabled || (!hasRole && !selected)} onChange={event => setDraftIds(current => toggleDraft(current, person.id, event.target.checked))} /><div className="efetivo-team-choice-person"><i aria-hidden="true">{initials(person.name)}</i><span><strong>{person.name}</strong><small>{person.role || 'Cargo não informado'} · Inativo</small></span></div></label>
                        <CollaboratorSkillTags skillLevels={person.skillLevels} />
                        {documentationFitBadge(person.id)}
                        {documentation(person.id)}
                      </Card>;
                    })}{!inactivePeople.length ? <p>Nenhum colaborador inativo encontrado.</p> : null}</div>
                  </section> : null}
                  {activityFilter !== 'INACTIVE' ? <section className="efetivo-team-availability-kanban" aria-label="Disponibilidade dos colaboradores para a missão">
                    {AVAILABILITY_STATUSES.map(status => {
                      const entries = columns[status].filter(entry => (
                        inPlan(entry.collaborator.jobRoleId)
                        &&
                        matchesRole(entry.collaborator)
                        && filterMissionTeamCollaborators([entry.collaborator], search).length > 0
                        && matchesSkill(entry.collaborator)
                        && matchesDocumentation(entry.collaborator)
                      )).sort((left, right) => bySkillLevel(left.collaborator, right.collaborator));
                      return <section className="efetivo-team-availability-column" data-availability-status={status} key={status} aria-label={COLUMN_META[status].label}>
                        <header><div><h3>{COLUMN_META[status].label}</h3><Badge>{entries.length}</Badge></div><p>{COLUMN_META[status].description}</p></header>
                        <div className="efetivo-team-stack">
                          {entries.length ? entries.map(entry => {
                            const selected = draftIds.includes(entry.collaborator.id);
                            const individualPeriod = allocationPeriods.find(period => period.collaboratorId === entry.collaborator.id);
                            const hasOperationalRole = Boolean(entry.collaborator.jobRoleId && operationalRoleIds.has(entry.collaborator.jobRoleId));
                            const hasMissionOverlap = status === 'AWAITING_MOBILIZATION' || status === 'MOBILIZED';
                            const selectable = status !== 'ON_VACATION' && entry.collaborator.isActive && hasOperationalRole;
                            return <Card padding="sm" selected={selected} className="efetivo-team-choice-card" data-collaborator-id={entry.collaborator.id} key={entry.collaborator.id}>
                              <label className="efetivo-team-choice">
                                <input type="checkbox" checked={selected} disabled={disabled || (!selectable && !selected)} onChange={event => setDraftIds(current => toggleDraft(current, entry.collaborator.id, event.target.checked))} />
                                <span className="efetivo-team-choice-person"><i aria-hidden="true">{initials(entry.collaborator.name)}</i><span><strong>{entry.collaborator.name}</strong>{entry.collaborator.rhStatus === 'PRE_ADMISSION' ? <Badge>Pré-admissão</Badge> : null}<small>{entry.collaborator.role || 'Cargo não informado'}</small></span></span>
                              </label>
                              <CollaboratorSkillTags skillLevels={entry.collaborator.skillLevels} emptyLabel="Habilidades não avaliadas" />
                              {documentationFitBadge(entry.collaborator.id)}
                              {documentation(entry.collaborator.id)}
                              {entry.mission ? <p className="efetivo-team-help">{entry.mission.project.code} · {entry.mission.project.name}<br />Mobilização em {displayDateOnly(entry.mission.mobilizationDate)}</p> : null}
                              {hasMissionOverlap ? <p className="efetivo-team-warning">Exige confirmação de sobreposição.</p> : null}
                              {entry.absence ? <p className="efetivo-team-help">Férias no período · até {displayDateOnly(entry.absence.endDate)}</p> : null}
                              {!singleSelection && allowIndividualPeriods && hasOperationalRole && !mission?.allocations.find(allocation => allocation.collaboratorId === entry.collaborator.id)?.cycles?.length ? <Button variant="secondary" size="sm" disabled={disabled} onClick={() => setEditingPeriod(individualPeriod || { collaboratorId: entry.collaborator.id, mobilizationDate: startDate, demobilizationDate: endDate })}>Definir período individual</Button> : null}
                              {individualPeriod ? <p className="efetivo-team-help">Participação: {displayDateOnly(individualPeriod.mobilizationDate)} a {displayDateOnly(individualPeriod.demobilizationDate)}</p> : null}
                              {status === 'AVAILABLE' && !hasOperationalRole ? <p className="efetivo-team-help">Sem função operacional vinculada</p> : null}
                              {plannedRoles?.length && !plannedIds.has(entry.collaborator.jobRoleId || '') ? <p className="efetivo-team-help">Cargo fora do planejamento desta obra</p> : null}
                            </Card>;
                          }) : <p className="efetivo-team-help">{search || roleFilter || skillFilter || documentationOnly ? 'Nenhum colaborador para estes filtros.' : 'Nenhum colaborador nesta situação.'}</p>}
                        </div>
                      </section>;
                    })}
                  </section> : null}
                </>}
        </div>
        </ConectaComplianceProvider>
      </Modal>, document.body)}
      <ConfirmDialog appearance="design-system"
        open={overlapConfirmationIds.length > 0 || inactiveConfirmationIds.length > 0 || preAdmissionConfirmationIds.length > 0}
        title={preAdmissionConfirmationIds.length ? 'Mobilizar colaborador em pré-admissão?' : inactiveConfirmationIds.length ? 'Confirmar colaboradores inativos?' : 'Confirmar colaborador em mais de uma missão?'}
        description={[preAdmissionConfirmationIds.length ? 'Há colaboradores em pré-admissão, ainda sem ativação pelo RH no Conecta. Confirme que deseja mobilizá-los nessa condição.' : '', inactiveConfirmationIds.length ? 'A equipe inclui colaboradores inativos. Confirme a inclusão para registrar o histórico de mobilização e desmobilização.' : '', overlapConfirmationIds.length ? 'Há colaboradores em outra missão no período. A sobreposição também será confirmada.' : ''].filter(Boolean).join(' ')}
        highlight={[...new Set([...preAdmissionConfirmationIds, ...inactiveConfirmationIds, ...overlapConfirmationIds])].map(id => options.find(item => item.id === id)?.name).filter(Boolean).join(', ')}
        confirmLabel={preAdmissionConfirmationIds.length ? 'Confirmar mobilização' : inactiveConfirmationIds.length ? 'Confirmar inclusão' : 'Confirmar sobreposição'}
        confirmDisabled={disabled || !validPeriod || queryLoading || queryError}
        danger={false}
        onConfirm={() => applyTeam(overlapConfirmationIds, inactiveConfirmationIds, preAdmissionConfirmationIds)}
        onCancel={() => { setOverlapConfirmationIds([]); setInactiveConfirmationIds([]); setPreAdmissionConfirmationIds([]); }}
      />
    </>
  );
}
