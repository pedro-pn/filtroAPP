import { useEffect, useState } from 'react';
import { ConectaCompliancePanel, ConectaComplianceProvider } from './ConectaCompliancePanel';

import {
  PROJECT_WORKFLOW_TRANSPORT_MODES,
  PROJECT_WORKFLOW_TRANSPORT_MODE_LABELS,
  PROJECT_WORKFLOW_TEAM_TRANSPORT_MODES,
  PROJECT_WORKFLOW_TEAM_TRANSPORT_MODE_LABELS,
  PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPES,
  PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPE_LABELS
} from '../../../../../shared/schemas/project-workflow.js';
import type {
  ProjectWorkflow,
  ProjectWorkflowClientReleases,
  ProjectWorkflowPatch,
  ProjectWorkflowScheduleConfirmationField,
  ProjectWorkflowTransportMode,
  ProjectWorkflowTeamTransportMode
} from '../../../api/projectWorkflow';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { displayDateOnly, todayDateOnly } from '../../../utils/calendarGrid';
import { ProjectWorkflowCategory } from './ProjectWorkflowCategory';
import { ProjectWorkflowBooleanChoice } from './ProjectWorkflowBooleanChoice';
import { ProjectWorkflowIcon } from './ProjectWorkflowIcon';
import { ProjectWorkflowStatusToggle } from './ProjectWorkflowStatusToggle';
import { initialsOf, preJobAwaitingCompletionConfirmation } from '../../../utils/projectWorkflowPresentation';
import { CollaboratorSkillTags } from '../../../components/efetivo/CollaboratorSkillTags';

function sectionProgress(workflow: ProjectWorkflow, key: 'D15_TEAM' | 'D15_CLIENT' | 'D15_EQUIPMENT' | 'D15_MATERIALS' | 'D15_PRE_JOB' | 'D15_TRAVEL' | 'D15_QSMS') {
  return workflow.preparationReadiness.sections.find(section => section.key === key)
    || { completed: 0, total: 0, percentage: 0, optional: false };
}

// Rótulo curto para o cabeçalho da frente; a contagem completa aparece no índice da etapa.
function preparationStatusLabel(progress: { completed: number; total: number; optional?: boolean }) {
  // Na Sede a frente é opcional: continua visível, mas não bloqueia o avanço.
  if (progress.optional) return progress.total && progress.completed >= progress.total ? 'Concluído (opcional)' : 'Opcional';
  if (!progress.total) return 'Sem itens';
  if (progress.completed >= progress.total) return 'Concluído';
  return `${progress.total - progress.completed} pendente${progress.total - progress.completed === 1 ? '' : 's'}`;
}

function PreparationChecks({ workflow, itemType, itemId, checks, saving, onPatch }: {
  workflow: ProjectWorkflow;
  itemType: 'EQUIPMENT' | 'MATERIAL';
  itemId: string;
  checks: ProjectWorkflow['preparationResources']['equipment']['items'][number]['checks'];
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  return (
    <div className="project-workflow-preparation-resource-checks">
      {checks.map(check => (
        <label className={`project-workflow-member-check${check.status === 'DONE' ? ' is-done' : ''}`} key={check.key}>
          <input
            type="checkbox"
            checked={check.status === 'DONE'}
            disabled={saving || !check.canEdit}
            onChange={event => onPatch({
              action: 'preparation_item_check',
              version: workflow.version,
              itemType,
              itemId,
              key: check.key,
              status: event.target.checked ? 'DONE' : 'PENDING'
            })}
          />
          <span className="project-workflow-check-box" aria-hidden="true"><ProjectWorkflowIcon name="check" /></span>
          <span>{check.label}</span>
        </label>
      ))}
    </div>
  );
}

function equipmentAvailability(item: ProjectWorkflow['preparationResources']['equipment']['items'][number]) {
  if (item.availabilityStatus === 'AVAILABLE') return { ready: true, text: 'Na sede e disponível na data necessária' };
  if (item.availabilityStatus === 'EXPECTED_RETURN') return { ready: true, text: 'Retorno previsto antes da mobilização' };
  if (item.availabilityStatus === 'ALLOCATED') return { ready: false, text: 'Indisponível na data necessária' };
  return { ready: false, text: 'Disponibilidade não verificada' };
}

function equipmentMaintenance(item: ProjectWorkflow['preparationResources']['equipment']['items'][number]) {
  const maintenance = item.maintenance;
  if (!maintenance) return { ready: false, text: 'Manutenção não verificada' };
  if (!maintenance.required) return null;
  const last = maintenance.lastMaintenanceDate ? ` · última em ${displayDateOnly(maintenance.lastMaintenanceDate)}` : '';
  if (maintenance.status === 'UPCOMING') return { ready: true, text: `Manutenção em dia${last}` };
  if (maintenance.status === 'DUE_TODAY') return { ready: true, text: `Manutenção vence na data prevista${last}` };
  if (maintenance.status === 'OVERDUE') return { ready: false, text: `Manutenção vencida${last}` };
  if (maintenance.status === 'NO_HISTORY') return { ready: false, text: 'Sem histórico de manutenção' };
  return { ready: false, text: 'Periodicidade de manutenção não configurada' };
}

function equipmentCalibration(item: ProjectWorkflow['preparationResources']['equipment']['items'][number]) {
  const calibration = item.calibration;
  if (!calibration) return { ready: false, text: 'Certificados e calibração não verificados' };
  if (calibration.status === 'NOT_REQUIRED') return { ready: true, text: 'Certificados e calibração não aplicáveis' };
  if (calibration.status === 'VALID') return { ready: true, text: `Certificados e calibração válidos até ${displayDateOnly(calibration.expiresAt)}` };
  if (calibration.status === 'EXPIRED') return { ready: false, text: `Certificados ou calibração vencidos em ${displayDateOnly(calibration.expiresAt)}` };
  return { ready: false, text: 'Certificados ou calibração não informados' };
}

export function ProjectWorkflowEquipmentPreparation({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const progress = sectionProgress(workflow, 'D15_EQUIPMENT');
  const items = workflow.preparationResources.equipment.items;
  const complete = items.length > 0 && progress.percentage === 100;
  return (
    <ProjectWorkflowCategory
      title="Equipamentos reservados"
      description="Condições previstas para a mobilização e conferências de preparação por equipamento."
      area="Ativos"
      progress={progress}
      status={items.length ? preparationStatusLabel(progress) : 'Sem equipamentos'}
      complete={complete}
      className="project-workflow-preparation-resources"
      data-project-workflow-preparation-equipment
    >
      {!items.length ? <p className="project-workflow-category-note">Nenhum equipamento foi reservado no planejamento D-30.</p> : (
        <div className="project-workflow-preparation-resource-list">
          {items.map(item => {
            const statuses = [equipmentAvailability(item), equipmentMaintenance(item), equipmentCalibration(item)].filter(status => status !== null);
            return (
              <article className="project-workflow-preparation-resource" key={item.id}>
                <header>
                  <div><strong>{item.code ? `${item.code} · ` : ''}{item.name}</strong><span>{item.categoryName}</span></div>
                  <span>{item.checks.filter(check => check.status === 'DONE').length}/{item.checks.length}</span>
                </header>
                <ul className="project-workflow-preparation-resource-statuses">
                  {statuses.map(status => <li className={status.ready ? 'is-ready' : 'has-warning'} key={status.text}>{status.ready ? '●' : '▲'} {status.text}</li>)}
                </ul>
                <PreparationChecks workflow={workflow} itemType="EQUIPMENT" itemId={item.id} checks={item.checks} saving={saving} onPatch={onPatch} />
              </article>
            );
          })}
        </div>
      )}
      <small className="project-workflow-integration-note">Disponibilidade, manutenção e calibração são consultadas no cadastro de ativos e sinalizam riscos; as conferências são registradas individualmente.</small>
    </ProjectWorkflowCategory>
  );
}

// A realização nunca é preenchida sozinha: a data agendada vira apenas a sugestão, e a pessoa confirma que o
// pré-job aconteceu nela ou informa a data real. Ambas as datas continuam editáveis depois de registradas.
export function ProjectWorkflowPreJobPanel({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const preJob = workflow.preJob;
  const progress = sectionProgress(workflow, 'D15_PRE_JOB');
  const complete = progress.total > 0 && progress.percentage === 100;
  const today = todayDateOnly();
  const disabled = saving || !preJob.canEdit || preJob.notApplicable;
  const awaitingConfirmation = preJobAwaitingCompletionConfirmation(preJob, today);
  const scheduledInFuture = Boolean(preJob.scheduledDate && preJob.scheduledDate > today);
  const [informingOtherDate, setInformingOtherDate] = useState(false);
  const [otherDate, setOtherDate] = useState('');
  useEffect(() => {
    setInformingOtherDate(false);
    setOtherDate('');
  }, [preJob.scheduledDate, preJob.completedDate, preJob.notApplicable]);
  const patch = (fields: { scheduledDate?: string | null; completedDate?: string | null; notApplicable?: boolean }) => onPatch({ action: 'pre_job', version: workflow.version, ...fields });
  const status = preJob.notApplicable ? 'Não aplicável' : awaitingConfirmation ? 'Confirmar realização' : preparationStatusLabel(progress);
  const completionStatus = preJob.completedDate ? 'Realizado' : awaitingConfirmation ? 'Confirmar data' : preJob.scheduledDate ? 'Aguardando a data' : 'Aguardando agendamento';
  return (
    <ProjectWorkflowCategory
      title="Pré-job"
      description="Informe a data agendada e confirme a data em que o pré-job foi realizado, ou marque como não aplicável. Cada alteração é salva automaticamente."
      area="Operações"
      progress={progress}
      status={status}
      complete={complete}
      data-project-workflow-pre-job
    >
      <div className="project-workflow-pre-job-not-applicable">
        <ProjectWorkflowStatusToggle
          checked={preJob.notApplicable}
          disabled={saving || !preJob.canEdit}
          label="Não aplicável"
          onChange={notApplicable => patch({ notApplicable })}
        />
      </div>
      {preJob.notApplicable ? null : (
        <div className="project-workflow-client-release-list">
          <article className={`project-workflow-client-attendance${preJob.scheduledDate ? ' is-complete' : ''}`} data-project-workflow-pre-job-schedule>
            <header><div><strong>Agendamento</strong><span>Data prevista para o pré-job.</span></div><span>{preJob.scheduledDate ? 'Agendado' : 'Pendente'}</span></header>
            <div className="project-workflow-client-release-fields">
              <div className="field-group">
                <label htmlFor="workflow-pre-job-scheduled-date">Data agendada</label>
                <DateInput
                  id="workflow-pre-job-scheduled-date"
                  value={preJob.scheduledDate || ''}
                  max={preJob.completedDate || undefined}
                  disabled={disabled}
                  // Sem agendamento não há realização: limpar a data agendada limpa também a realizada.
                  onCommit={value => patch(value ? { scheduledDate: value } : { scheduledDate: null, completedDate: null })}
                />
              </div>
            </div>
          </article>

          <article className={`project-workflow-client-attendance${preJob.completedDate ? ' is-complete' : ''}${awaitingConfirmation ? ' is-awaiting-confirmation' : ''}`} data-project-workflow-pre-job-completion>
            <header><div><strong>Realização</strong><span>Data em que o pré-job aconteceu de fato.</span></div><span>{completionStatus}</span></header>
            {preJob.completedDate ? (
              <div className="project-workflow-client-release-fields">
                <div className="field-group">
                  <label htmlFor="workflow-pre-job-completed-date">Data da realização</label>
                  <DateInput
                    id="workflow-pre-job-completed-date"
                    value={preJob.completedDate}
                    min={preJob.scheduledDate || undefined}
                    max={today}
                    disabled={disabled}
                    onCommit={value => patch({ completedDate: value || null })}
                  />
                </div>
              </div>
            ) : !preJob.scheduledDate ? (
              <p className="project-workflow-category-note">Informe a data agendada para registrar a realização.</p>
            ) : scheduledInFuture ? (
              <p className="project-workflow-category-note">Quando chegar {displayDateOnly(preJob.scheduledDate)}, confirme aqui se o pré-job aconteceu nessa data. Se ele for antecipado ou adiado, ajuste a data agendada.</p>
            ) : informingOtherDate ? (
              <div className="project-workflow-client-attendance-fields">
                <div className="field-group">
                  <label htmlFor="workflow-pre-job-real-date">Data real da realização</label>
                  <input id="workflow-pre-job-real-date" type="date" value={otherDate} min={preJob.scheduledDate} max={today} disabled={disabled} onChange={event => setOtherDate(event.target.value)} />
                </div>
                <div className="project-workflow-pre-job-actions">
                  <Button type="button" variant="secondary" disabled={disabled || !otherDate} onClick={() => patch({ completedDate: otherDate })}>Salvar data</Button>
                  <Button type="button" variant="mini" disabled={disabled} onClick={() => setInformingOtherDate(false)}>Cancelar</Button>
                </div>
              </div>
            ) : (
              <div className="project-workflow-commercial-schedule-choice">
                <span>O pré-job estava agendado para <strong>{displayDateOnly(preJob.scheduledDate)}</strong>. Ele foi realizado nessa data?</span>
                <ProjectWorkflowBooleanChoice
                  value={null}
                  label="O pré-job foi realizado na data agendada?"
                  yesLabel="Sim, nessa data"
                  noLabel="Não, informar a data real"
                  disabled={disabled}
                  onSelect={sameDate => {
                    if (sameDate) patch({ completedDate: preJob.scheduledDate });
                    else setInformingOtherDate(true);
                  }}
                />
              </div>
            )}
          </article>
        </div>
      )}
      {preJob.canEdit ? <small className="project-workflow-autosave-label">Salvamento automático</small> : null}
    </ProjectWorkflowCategory>
  );
}

export function ProjectWorkflowQsmsPanel({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const progress = sectionProgress(workflow, 'D15_QSMS');
  const qsms = workflow.qsms;
  const complete = progress.total > 0 && progress.percentage === 100;
  const [verificationNote, setVerificationNote] = useState(qsms.verificationNote || '');
  useEffect(() => setVerificationNote(qsms.verificationNote || ''), [qsms.verificationNote]);
  const status = qsms.verified === null
    ? progress.optional ? 'Opcional' : 'Pendente'
    : qsms.verified ? 'Verificado' : 'Não verificado';
  return (
    <ProjectWorkflowCategory
      title="QSMS"
      description="Confirme a verificação e registre o que foi verificado para o projeto."
      area="QSMS"
      status={status}
      complete={complete}
      data-project-workflow-qsms
    >
      <article className="project-workflow-client-release">
        <header><strong>Foi verificado?</strong><span>{status}</span></header>
        <ProjectWorkflowBooleanChoice
          value={qsms.verified}
          label="QSMS verificado"
          disabled={saving || !qsms.canEdit}
          onSelect={verified => onPatch({
            action: 'qsms',
            version: workflow.version,
            verified,
            ...(verified ? {} : { verificationNote: null })
          })}
        />
        {qsms.verified ? (
          <div className="field-group">
            <label htmlFor="workflow-qsms-verification-note">O que foi verificado? (opcional)</label>
            <textarea
              id="workflow-qsms-verification-note"
              value={verificationNote}
              disabled={saving || !qsms.canEdit}
              placeholder="Registre os requisitos, documentos ou condições verificados"
              onChange={event => setVerificationNote(event.target.value)}
              onBlur={() => {
                const normalized = verificationNote.trim();
                if (normalized !== (qsms.verificationNote || '')) {
                  onPatch({ action: 'qsms', version: workflow.version, verificationNote: normalized || null });
                }
              }}
            />
          </div>
        ) : null}
      </article>
      {qsms.canEdit ? <small className="project-workflow-autosave-label">Salvamento automático</small> : null}
    </ProjectWorkflowCategory>
  );
}

// O catálogo da equipe inclui ônibus e avião; o frete conserva apenas modos de veículo.
function TransportVehicleSelector({ idPrefix, mode, vehicleType, quantity, disabled, teamTransport = false, onModeChange, onVehicleTypeChange, onQuantityChange }: {
  idPrefix: string;
  mode: ProjectWorkflowTeamTransportMode | null;
  vehicleType: string | null;
  quantity: number | null;
  disabled: boolean;
  teamTransport?: boolean;
  onModeChange: (mode: ProjectWorkflowTeamTransportMode) => void;
  onVehicleTypeChange: (vehicleType: string | null) => void;
  onQuantityChange: (quantity: number | null) => void;
}) {
  const vehicleOptions: readonly string[] = mode === 'OWN' || mode === 'THIRD_PARTY' ? PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPES[mode] : [];
  return (
    <div className="project-workflow-form-grid compact">
      <div className="field-group">
        <label htmlFor={`${idPrefix}-mode`}>{teamTransport ? 'Transporte' : 'Veículo'}</label>
        <select id={`${idPrefix}-mode`} value={mode || ''} disabled={disabled} onChange={event => onModeChange(event.target.value as ProjectWorkflowTeamTransportMode)}>
          <option value="">Selecione</option>
          {(teamTransport ? PROJECT_WORKFLOW_TEAM_TRANSPORT_MODES : PROJECT_WORKFLOW_TRANSPORT_MODES).map(item => <option value={item} key={item}>{teamTransport ? PROJECT_WORKFLOW_TEAM_TRANSPORT_MODE_LABELS[item] : PROJECT_WORKFLOW_TRANSPORT_MODE_LABELS[item as ProjectWorkflowTransportMode]}</option>)}
        </select>
      </div>
      {vehicleOptions.length ? (
        <div className="field-group">
          <label htmlFor={`${idPrefix}-vehicle-type`}>Tipo</label>
          <select id={`${idPrefix}-vehicle-type`} value={vehicleType || ''} disabled={disabled} onChange={event => onVehicleTypeChange(event.target.value || null)}>
            <option value="">Selecione</option>
            {vehicleOptions.map(item => <option value={item} key={item}>{PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPE_LABELS[item] || item}</option>)}
          </select>
        </div>
      ) : null}
      {mode ? (
        <div className="field-group">
          <label htmlFor={`${idPrefix}-quantity`}>Quantos vão</label>
          <input id={`${idPrefix}-quantity`} type="number" min="1" max="99" value={quantity ?? ''} disabled={disabled} onChange={event => onQuantityChange(event.target.value ? Number(event.target.value) : null)} />
        </div>
      ) : null}
    </div>
  );
}

export function ProjectWorkflowTravelPanel({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const travel = workflow.travel;
  const progress = sectionProgress(workflow, 'D15_TRAVEL');
  const complete = progress.total > 0 && progress.percentage === 100;
  return (
    <ProjectWorkflowCategory
      title="Viagem e logística"
      description={workflow.executedAtHeadquarters ? 'Projeto na Sede: transporte da equipe e frete são opcionais e não há hospedagem.' : 'Confirme hospedagem, transporte da equipe e frete para a saída.'}
      area="Logística"
      progress={progress}
      status={preparationStatusLabel(progress)}
      complete={complete}
      data-project-workflow-travel
    >
      <div className="project-workflow-preparation-resource-list project-workflow-travel-list">
        {workflow.executedAtHeadquarters ? null : <article className="project-workflow-client-release">
          <header><strong>Hospedagem</strong><span>{travel.lodgingRequired ? 'Necessária' : 'Não necessária'}</span></header>
          {travel.lodgingRequired ? (
            <div className="project-workflow-client-release-fields">
              <ProjectWorkflowStatusToggle
                checked={Boolean(travel.lodgingRequestedDate)}
                disabled={saving || !travel.canEditLodging}
                label={`Hospedagem solicitada${travel.lodgingRequestedDate ? ` em ${displayDateOnly(travel.lodgingRequestedDate)}` : ''}`}
                onChange={checked => onPatch({
                  action: 'travel',
                  version: workflow.version,
                  lodgingRequestedDate: checked ? todayDateOnly() : null,
                  ...(checked ? {} : { lodgingConfirmedDate: null })
                })}
              />
              <ProjectWorkflowStatusToggle
                checked={Boolean(travel.lodgingConfirmedDate)}
                disabled={saving || !travel.canEditLodging || !travel.lodgingRequestedDate}
                label={`Hospedagem confirmada${travel.lodgingConfirmedDate ? ` em ${displayDateOnly(travel.lodgingConfirmedDate)}` : ''}`}
                onChange={checked => onPatch({ action: 'travel', version: workflow.version, lodgingConfirmedDate: checked ? todayDateOnly() : null })}
              />
            </div>
          ) : <p className="project-workflow-category-note">O planejamento D-30 informa que não haverá hospedagem.</p>}
        </article>}

        <article className="project-workflow-client-release">
          <header><strong>Transporte da equipe definido</strong><span>{travel.teamTransportDefined === null ? 'Pendente' : travel.teamTransportDefined ? 'Sim' : 'Não'}</span></header>
          <ProjectWorkflowBooleanChoice
            value={travel.teamTransportDefined}
            label="Transporte da equipe definido"
            disabled={saving || !travel.canEditLogistics}
            onSelect={value => onPatch({
              action: 'travel',
              version: workflow.version,
              teamTransportDefined: value,
              ...(value ? {} : { teamTransportMode: null, teamTransportVehicleType: null, teamTransportQuantity: null })
            })}
          />
          {travel.teamTransportDefined ? (
            <TransportVehicleSelector
              idPrefix="workflow-team-transport"
              teamTransport
              mode={travel.teamTransportMode}
              vehicleType={travel.teamTransportVehicleType}
              quantity={travel.teamTransportQuantity}
              disabled={saving || !travel.canEditLogistics}
              onModeChange={mode => onPatch({
                action: 'travel',
                version: workflow.version,
                teamTransportMode: mode,
                ...(!['OWN', 'THIRD_PARTY'].includes(mode) ? { teamTransportVehicleType: null } : {})
              })}
              onVehicleTypeChange={vehicleType => onPatch({ action: 'travel', version: workflow.version, teamTransportVehicleType: vehicleType })}
              onQuantityChange={quantity => onPatch({ action: 'travel', version: workflow.version, teamTransportQuantity: quantity })}
            />
          ) : null}
          {travel.teamTransportDefined && workflow.teamPreparation.members.length ? (
            <div className="project-workflow-team-transport-members">
              <div className="project-workflow-team-transport-heading">
                <strong>Transporte por colaborador</strong>
                <button className="mini-btn alt" type="button" disabled={saving || !travel.canEditLogistics || !travel.teamTransportMode || !travel.teamTransportQuantity || (['OWN', 'THIRD_PARTY'].includes(travel.teamTransportMode) && !travel.teamTransportVehicleType)} onClick={() => onPatch({ action: 'travel', version: workflow.version, teamTransportApplyAll: true })}>Aplicar a todos</button>
              </div>
              {workflow.teamPreparation.members.map(member => {
                const override = travel.teamTransportOverrides[member.collaboratorId];
                const vehicleOptions = override?.mode === 'OWN' || override?.mode === 'THIRD_PARTY' ? PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPES[override.mode] : [];
                return <div className="project-workflow-team-transport-member" key={member.allocationId}>
                  <div><strong>{member.name}</strong><small>{member.role}</small></div>
                  <select aria-label={`Transporte de ${member.name}`} value={override?.mode || ''} disabled={saving || !travel.canEditLogistics} onChange={event => onPatch({ action: 'travel', version: workflow.version, teamTransportMember: { collaboratorId: member.collaboratorId, mode: event.target.value as ProjectWorkflowTeamTransportMode || null, vehicleType: null } })}>
                    <option value="">Padrão da equipe{travel.teamTransportMode ? `: ${PROJECT_WORKFLOW_TEAM_TRANSPORT_MODE_LABELS[travel.teamTransportMode]}` : ''}</option>
                    {PROJECT_WORKFLOW_TEAM_TRANSPORT_MODES.map(mode => <option key={mode} value={mode}>{PROJECT_WORKFLOW_TEAM_TRANSPORT_MODE_LABELS[mode]}</option>)}
                  </select>
                  {override && vehicleOptions.length ? <select aria-label={`Tipo de veículo de ${member.name}`} value={override.vehicleType || ''} disabled={saving || !travel.canEditLogistics} onChange={event => onPatch({ action: 'travel', version: workflow.version, teamTransportMember: { collaboratorId: member.collaboratorId, mode: override.mode, vehicleType: event.target.value || null } })}>
                    <option value="">Selecione o tipo</option>
                    {vehicleOptions.map(item => <option value={item} key={item}>{PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPE_LABELS[item] || item}</option>)}
                  </select> : null}
                </div>;
              })}
            </div>
          ) : null}
        </article>

        <article className="project-workflow-client-release">
          <header><strong>Frete</strong><span>{!travel.freightRequired ? 'Não necessário' : travel.freightDefined === null ? 'Pendente' : travel.freightDefined ? 'Definido' : 'Não definido'}</span></header>
          {travel.freightRequired ? <ProjectWorkflowBooleanChoice
            value={travel.freightDefined}
            label="Definição do frete"
            yesLabel="Definido"
            noLabel="Não definido"
            disabled={saving || !travel.canEditLogistics}
            onSelect={value => onPatch({
              action: 'travel',
              version: workflow.version,
              freightDefined: value,
              ...(value ? {} : { freightMode: null, freightVehicleType: null, freightQuantity: null, freightDepartureDate: null, freightDepartureTime: null })
            })}
          /> : <p className="project-workflow-category-note">O planejamento D-30 informa que não haverá frete.</p>}
          {travel.freightRequired && travel.freightDefined ? (
            <>
              <TransportVehicleSelector
                idPrefix="workflow-freight"
                mode={travel.freightMode}
                vehicleType={travel.freightVehicleType}
                quantity={travel.freightQuantity}
                disabled={saving || !travel.canEditLogistics}
                onModeChange={mode => onPatch({
                  action: 'travel',
                  version: workflow.version,
                  freightMode: mode as ProjectWorkflowTransportMode,
                  ...(mode === 'RENTAL' ? { freightVehicleType: null } : {})
                })}
                onVehicleTypeChange={vehicleType => onPatch({ action: 'travel', version: workflow.version, freightVehicleType: vehicleType })}
                onQuantityChange={quantity => onPatch({ action: 'travel', version: workflow.version, freightQuantity: quantity })}
              />
              <div className="project-workflow-form-grid compact">
                <div className="field-group">
                  <label htmlFor="workflow-freight-departure-date">Data de saída</label>
                  <DateInput id="workflow-freight-departure-date" value={travel.freightDepartureDate || ''} disabled={saving || !travel.canEditLogistics} onCommit={value => onPatch({ action: 'travel', version: workflow.version, freightDepartureDate: value || null })} />
                </div>
                <div className="field-group">
                  <label htmlFor="workflow-freight-departure-time">Horário de saída</label>
                  <input id="workflow-freight-departure-time" type="time" value={travel.freightDepartureTime || ''} disabled={saving || !travel.canEditLogistics} onChange={event => onPatch({ action: 'travel', version: workflow.version, freightDepartureTime: event.target.value || null })} />
                </div>
              </div>
            </>
          ) : null}
        </article>
      </div>
      {(travel.canEditLodging || travel.canEditLogistics) ? <small className="project-workflow-autosave-label">Salvamento automático</small> : null}
    </ProjectWorkflowCategory>
  );
}

export function ProjectWorkflowMaterialsPreparation({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const progress = sectionProgress(workflow, 'D15_MATERIALS');
  const items = workflow.preparationResources.materials.items;
  const complete = items.length > 0 && progress.percentage === 100;
  return (
    <ProjectWorkflowCategory
      title="Materiais e insumos programados"
      description="Saldo atual do estoque e separação individual do que foi definido no planejamento D-30."
      area="Suprimentos"
      progress={progress}
      status={items.length ? preparationStatusLabel(progress) : 'Sem materiais'}
      complete={complete}
      className="project-workflow-preparation-resources"
      data-project-workflow-preparation-materials
    >
      {!items.length ? <p className="project-workflow-category-note">Nenhum material ou insumo foi programado no planejamento D-30.</p> : (
        <div className="project-workflow-preparation-resource-list">
          {items.map(item => (
            <article className="project-workflow-preparation-resource" key={item.id}>
              <header>
                <div><strong>{item.code ? `${item.code} · ` : ''}{item.name}</strong><span>{item.type === 'FILTRO' ? 'Filtro' : 'Produto químico'}</span></div>
                <span>{item.checks.filter(check => check.status === 'DONE').length}/{item.checks.length}</span>
              </header>
              <div className="project-workflow-preparation-stock">
                <div className={`project-workflow-stock-meter${item.stockItemId && !item.availableInStock ? ' is-short' : ''}`} aria-hidden="true">
                  <i style={{ width: `${item.requiredQuantity > 0 ? Math.min(100, Math.round((item.availableQuantity / item.requiredQuantity) * 100)) : 100}%` }} />
                </div>
                <span><strong>{item.availableQuantity}</strong> de <strong>{item.requiredQuantity} {item.unitLabel}</strong> em estoque</span>
                {!item.stockItemId
                  ? <strong className="has-warning">Não cadastrado no estoque</strong>
                  : item.availableInStock
                    ? <strong className="is-ready">● Disponível em estoque</strong>
                    : <strong className="has-warning">▲ Estoque insuficiente · faltam {item.shortageQuantity} {item.unitLabel}</strong>}
              </div>
              {item.purchaseRequired && (item.requestedAt || item.purchasedAt) ? <small className="project-workflow-preparation-purchase">Pedido: {item.requestedAt ? displayDateOnly(item.requestedAt) : 'não informado'} · Compra: {item.purchasedAt ? displayDateOnly(item.purchasedAt) : 'pendente'}</small> : null}
              <PreparationChecks workflow={workflow} itemType="MATERIAL" itemId={item.id} checks={item.checks} saving={saving} onPatch={onPatch} />
            </article>
          ))}
        </div>
      )}
    </ProjectWorkflowCategory>
  );
}

export function ProjectWorkflowDefinitiveTeam({ workflow, saving, onPatch, onOpenTeamProgramming, showTeamEditAction = true }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
  onOpenTeamProgramming: () => void;
  showTeamEditAction?: boolean;
}) {
  const progress = sectionProgress(workflow, 'D15_TEAM');
  const members = workflow.teamPreparation.members;
  const periodsFor = (member: typeof members[number]) => member.periods?.length ? member.periods
    : [{ startDate: workflow.plannedMobilizationDate || '', endDate: workflow.demobilizationDate || workflow.plannedMobilizationDate || '' }];
  const complianceRequests = members.flatMap(member => periodsFor(member).map(period => ({ collaboratorId: member.collaboratorId, date: period.startDate, endDate: period.endDate })));
  const complete = members.length > 0 && progress.percentage === 100;
  return (
    <ProjectWorkflowCategory
      title="Equipe definitiva"
      description="Acompanhe a preparação individual de cada colaborador selecionado."
      area="Operações"
      icon="users"
      progress={progress}
      status={members.length ? preparationStatusLabel(progress) : 'Equipe não definida'}
      complete={complete}
      initiallyOpen
      className="project-workflow-definitive-team"
      data-project-workflow-definitive-team
    >
      {!members.length ? (
        <div className="project-workflow-empty-team">
          <div><strong>Aguardando definição da equipe</strong><p>Defina os nomes que participarão do primeiro ciclo da obra.</p></div>
          {showTeamEditAction ? <Button type="button" variant="secondary" onClick={onOpenTeamProgramming}>Definir equipe inicial</Button> : <span className="project-workflow-category-note">Inclua os colaboradores na seção Equipe e ciclos acima.</span>}
        </div>
      ) : (
        <>
          <div className="project-workflow-team-heading">
            <p>{members.length} colaborador(es) definido(s) para o primeiro ciclo.</p>
            {showTeamEditAction ? <Button type="button" variant="secondary" onClick={onOpenTeamProgramming}>Editar equipe inicial</Button> : null}
          </div>
          <ConectaComplianceProvider requests={complianceRequests}>
          <div className="project-workflow-team-members">
            {members.map(member => (
              <article className="project-workflow-team-member" key={member.collaboratorId}>
                <header><span className="project-workflow-avatar is-large" aria-hidden="true">{initialsOf(member.name)}</span><div><strong>{member.name}</strong><span>{member.role}</span><CollaboratorSkillTags skillLevels={member.skillLevels} /></div><span className={member.checks.every(check => check.status === 'DONE') ? 'is-complete' : undefined}>{member.checks.filter(check => check.status === 'DONE').length}/{member.checks.length}</span></header>
                <div className="project-workflow-team-member-checks">
                  {member.checks.map(check => (
                    <label className={`project-workflow-member-check${check.status === 'DONE' ? ' is-done' : ''}`} key={check.key}>
                      <input
                        type="checkbox"
                        checked={check.status === 'DONE'}
                        disabled={saving || !check.canEdit}
                        onChange={event => onPatch({
                          action: 'team_member_check',
                          version: workflow.version,
                          collaboratorId: member.collaboratorId,
                          key: check.key,
                          status: event.target.checked ? 'DONE' : 'PENDING'
                        })}
                      />
                      <span className="project-workflow-check-box" aria-hidden="true"><ProjectWorkflowIcon name="check" /></span>
                      <span>{check.label}</span>
                      {check.source === 'EXTERNAL' ? <small>Sincronizado</small> : null}
                    </label>
                  ))}
                </div>
                <div className="project-workflow-team-rh">{periodsFor(member).map(period => <ConectaCompliancePanel key={period.startDate + ':' + period.endDate} collaboratorId={member.collaboratorId} date={period.startDate} endDate={period.endDate} compact />)}</div>
              </article>
            ))}
          </div>
          </ConectaComplianceProvider>
          <small className="project-workflow-integration-note">Consulte os dados do CONECTA e confirme as exigências do cliente. A conferência documental permanece sob responsabilidade da equipe.</small>
        </>
      )}
    </ProjectWorkflowCategory>
  );
}

type ReleaseItem = ProjectWorkflowClientReleases['items'][number];

function ClientReleaseItem({ workflow, item, saving, onPatch }: {
  workflow: ProjectWorkflow;
  item: ReleaseItem;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const [values, setValues] = useState({
    requested: item.requested,
    requestedAt: item.requestedAt || '',
    completed: item.completed,
    completedAt: item.completedAt || ''
  });
  useEffect(() => setValues({
    requested: item.requested,
    requestedAt: item.requestedAt || '',
    completed: item.completed,
    completedAt: item.completedAt || ''
  }), [item.completed, item.completedAt, item.requested, item.requestedAt]);

  const save = (next: typeof values) => {
    setValues(next);
    onPatch({
      action: 'client_release',
      version: workflow.version,
      key: item.key,
      requested: next.requested,
      requestedAt: next.requestedAt || null,
      completed: next.completed,
      completedAt: next.completedAt || null
    });
  };
  const complete = values.requested && Boolean(values.requestedAt) && values.completed && Boolean(values.completedAt);
  const disabled = saving || !item.canEdit;
  return (
    <article className={`project-workflow-client-release${complete ? ' is-complete' : ''}`}>
      <header><strong>{item.label}</strong><span>{complete ? 'Concluído' : values.requested ? 'Em andamento' : 'Pendente'}</span></header>
      <div className="project-workflow-client-release-fields">
        <ProjectWorkflowStatusToggle
          checked={values.requested}
          disabled={disabled}
          label={`Solicitado${values.requestedAt ? ` em ${displayDateOnly(values.requestedAt)}` : ''}`}
          onChange={requested => save({
            requested,
            requestedAt: requested ? values.requestedAt || todayDateOnly() : '',
            completed: requested ? values.completed : false,
            completedAt: requested ? values.completedAt : ''
          })}
        />
        <ProjectWorkflowStatusToggle
          checked={values.completed}
          disabled={disabled || !values.requested}
          label={`Concluído${values.completedAt ? ` em ${displayDateOnly(values.completedAt)}` : ''}`}
          onChange={completed => save({ ...values, completed, completedAt: completed ? values.completedAt || todayDateOnly() : '' })}
        />
      </div>
      {item.source === 'EXTERNAL' ? <small className="project-workflow-integration-note">Dados sincronizados pela integração externa.</small> : null}
    </article>
  );
}

// Enquanto não existe integração com o CRM, as datas comerciais estimadas são digitadas manualmente na Análise
// inicial; aqui no D-15 pedimos para confirmar se continuam valendo ou corrigir, antes da mobilização.
function CommercialScheduleConfirmationItem({ workflow, field, label, data, saving, onPatch }: {
  workflow: ProjectWorkflow;
  field: 'START' | 'MOBILIZATION';
  label: string;
  data: ProjectWorkflowScheduleConfirmationField;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [newDate, setNewDate] = useState(data.value || '');
  useEffect(() => { setEditing(false); setNewDate(data.value || ''); }, [data.value]);
  const disabled = saving || !workflow.clientReleases.scheduleConfirmation.canEdit;
  const confirm = (date?: string) => {
    onPatch({ action: 'commercial_schedule_confirm', version: workflow.version, field, ...(date !== undefined ? { date } : {}) });
    setEditing(false);
  };
  return (
    <article className={`project-workflow-client-attendance${data.confirmed ? ' is-complete' : ''}`}>
      <header><div><strong>{label}</strong><span>{data.value ? displayDateOnly(data.value) : 'Sem data'}</span></div><span>{data.confirmed ? 'Confirmado' : 'Pendente'}</span></header>
      {editing ? (
        <div className="project-workflow-client-attendance-fields">
          <div className="field-group"><label htmlFor={`commercial-schedule-${field}`}>Nova data</label><DateInput id={`commercial-schedule-${field}`} value={newDate} disabled={disabled} onCommit={setNewDate} /></div>
          <Button type="button" variant="secondary" disabled={disabled || !newDate} onClick={() => confirm(newDate)}>Salvar e confirmar</Button>
          <Button type="button" variant="mini" disabled={disabled} onClick={() => setEditing(false)}>Cancelar</Button>
        </div>
      ) : (
        <div className="project-workflow-commercial-schedule-choice">
          <span>Essa data continua igual?</span>
          <ProjectWorkflowBooleanChoice
            value={data.confirmed ? true : null}
            label={`${label} continua igual?`}
            yesLabel="Sim, continua igual"
            noLabel="Não, mudou"
            disabled={disabled}
            onSelect={value => { if (value) confirm(); else setEditing(true); }}
          />
        </div>
      )}
    </article>
  );
}

export function ProjectWorkflowClientReleasesPanel({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const attendance = workflow.clientReleases.attendance;
  const [attendanceDate, setAttendanceDate] = useState(attendance.date || '');
  useEffect(() => setAttendanceDate(attendance.date || ''), [attendance.date]);
  const progress = sectionProgress(workflow, 'D15_CLIENT');
  const complete = progress.total > 0 && progress.percentage === 100;
  const attendanceChanged = attendanceDate !== (attendance.date || '');
  return (
    <ProjectWorkflowCategory
      title="Cliente e liberações"
      description={workflow.executedAtHeadquarters ? 'Projeto na Sede: confirme apenas a data do atendimento ao cliente.' : 'Confirme o atendimento e acompanhe as solicitações enviadas ao cliente.'}
      area="Administrativo"
      progress={progress}
      status={preparationStatusLabel(progress)}
      complete={complete}
      className="project-workflow-client-releases"
      data-project-workflow-client-releases
    >
      <article className={`project-workflow-client-attendance${attendance.confirmed && !attendanceChanged ? ' is-complete' : ''}`}>
        <header><div><strong>Confirmação do atendimento</strong><span>A previsão comercial de início já aparece preenchida e pode ser ajustada antes da confirmação.</span></div><span>{attendance.confirmed && !attendanceChanged ? 'Confirmado' : 'Pendente'}</span></header>
        <div className="project-workflow-client-attendance-fields">
          <div className="field-group"><label htmlFor="project-workflow-attendance-date">Data do atendimento</label><input id="project-workflow-attendance-date" type="date" value={attendanceDate} disabled={saving || !attendance.canEdit} onChange={event => setAttendanceDate(event.target.value)} /></div>
          <Button type="button" variant="secondary" disabled={saving || !attendance.canEdit || !attendanceDate || (attendance.confirmed && !attendanceChanged)} onClick={() => onPatch({ action: 'client_attendance', version: workflow.version, attendanceDate })}>{attendance.confirmed ? 'Confirmar nova data' : 'Confirmar atendimento'}</Button>
        </div>
      </article>
      {workflow.clientReleases.scheduleConfirmation.mobilization.relevant ? <CommercialScheduleConfirmationItem workflow={workflow} field="MOBILIZATION" label="Mobilização estimada" data={workflow.clientReleases.scheduleConfirmation.mobilization} saving={saving} onPatch={onPatch} /> : null}
      {workflow.clientReleases.scheduleConfirmation.start.relevant ? <CommercialScheduleConfirmationItem workflow={workflow} field="START" label="Início estimado" data={workflow.clientReleases.scheduleConfirmation.start} saving={saving} onPatch={onPatch} /> : null}
      <div className="project-workflow-client-release-list">
        {workflow.clientReleases.items.map(item => <ClientReleaseItem workflow={workflow} item={item} saving={saving} onPatch={onPatch} key={item.key} />)}
      </div>
    </ProjectWorkflowCategory>
  );
}
