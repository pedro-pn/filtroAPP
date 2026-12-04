import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { ProjectWorkflow, ProjectWorkflowCycle, ProjectWorkflowPatch } from '../../../api/projectWorkflow';
import { makeProjectWorkflowSchemas } from '../../../../../shared/schemas/project-workflow.js';
import { Button } from '../../../components/ui/Button';
import { displayDateOnly } from '../../../utils/calendarGrid';
import { WORKFLOW_STAGE_LABELS } from '../../../utils/projectWorkflow';
import './ProjectWorkflowCycles.css';

type RemobilizationValues = Extract<ProjectWorkflowPatch, { action: 'remobilize' }>;
const schema = makeProjectWorkflowSchemas(z).remobilize;
const statusLabel = (status: string) => ({ DONE: 'Concluído', NOT_APPLICABLE: 'Não se aplica', PENDING: 'Pendente', CONFIRMED: 'Confirmado', REQUESTED: 'Solicitado' }[status] || status);
const date = (value?: string | null) => value ? displayDateOnly(value.slice(0, 10)) : 'Não informado';

function ArchivedCycle({ cycle }: { cycle: ProjectWorkflowCycle }) {
  const { project, workflow } = cycle.snapshot.detail;
  if (!workflow) return null;
  const mission = cycle.snapshot.mission;
  return <details className="project-workflow-cycle-history-item">
    <summary>Ciclo {cycle.number} · {date(workflow.actualMobilizationDate || project.mobilizationDate)} a {date(project.demobilizationDate)}</summary>
    <p>{cycle.reason}</p>
    <p>Arquivado em {date(cycle.archivedAt)} · {WORKFLOW_STAGE_LABELS[workflow.stage]} · Consulta</p>
    <dl className="project-workflow-cycle-dates">
      <div><dt>Líder</dt><dd>{workflow.leader.name}</dd></div>
      <div><dt>Gestor de Contrato</dt><dd>{workflow.planner?.name || 'Não informado'}</dd></div>
      <div><dt>Mobilização prevista</dt><dd>{date(workflow.plannedMobilizationDate)}</dd></div>
      <div><dt>Mobilização efetiva</dt><dd>{date(workflow.actualMobilizationDate)}</dd></div>
      <div><dt>Início real</dt><dd>{date(project.startDate)}</dd></div>
      <div><dt>Conclusão de campo</dt><dd>{date(workflow.fieldCompletionDate)}</dd></div>
      <div><dt>Desmobilização</dt><dd>{date(project.demobilizationDate)}</dd></div>
    </dl>
    <h5>Equipe e preparação</h5>
    {workflow.teamPreparation.members.map(member => <div key={member.collaboratorId}>
      <strong>{member.name} · {member.role}</strong>
      <ul>{member.periods?.map((period, index) => <li key={index}>{date(period.startDate)} a {date(period.endDate)}</li>)}</ul>
      <ul>{member.checks.map(check => <li key={check.key}>{check.label}: {statusLabel(check.status)}</li>)}</ul>
    </div>)}
    <h5>Ciclos de mobilização registrados</h5>
    <ul>{mission.cycles?.map(cycle => <li key={cycle.id}>{date(cycle.mobilizationDate)} a {date(cycle.demobilizationDate)}</li>)}</ul>
    <h5>Controles</h5>
    <ul>{workflow.checklists.map(item => <li key={item.key}>{item.label}: {statusLabel(item.status)}{item.note ? ` · ${item.note}` : ''}</li>)}</ul>
    <h5>Pré-job e QSMS</h5>
    <p>Pré-job: {workflow.preJob.notApplicable ? 'Não se aplica' : `agendado em ${date(workflow.preJob.scheduledDate)}, concluído em ${date(workflow.preJob.completedDate)}`}.</p>
    <p>QSMS: {workflow.qsms.verified === true ? 'Verificado' : workflow.qsms.verified === false ? 'Não verificado' : 'Pendente'}{workflow.qsms.verificationNote ? ` · ${workflow.qsms.verificationNote}` : ''}</p>
    <h5>Liberações do cliente</h5>
    <ul>{workflow.clientReleases.items.map(item => <li key={item.key}>{item.label}: {item.completed ? `concluída em ${date(item.completedAt)}` : item.requested ? `solicitada em ${date(item.requestedAt)}` : 'Pendente'}</li>)}</ul>
    <h5>Equipamentos e materiais</h5>
    {[...workflow.preparationResources.equipment.items, ...workflow.preparationResources.materials.items].map(item => <div key={item.id}>
      <strong>{item.name}</strong><ul>{item.checks.map(check => <li key={check.key}>{check.label}: {statusLabel(check.status)}</li>)}</ul>
    </div>)}
    <h5>Documentação</h5>
    {workflow.documentationCategories.map(category => <div key={category.type}>
      <strong>{category.label}</strong><ul>{category.requirements.map(item => <li key={item.id}>{item.name}: {statusLabel(item.status)} · Solicitação: {date(item.requestedAt)} · Confirmação: {date(item.confirmedAt)}</li>)}</ul>
    </div>)}
    <h5>Pós-job</h5>
    <p>Reunião: {date(workflow.postJob.meetingDate)}</p>
    {([
      ['Feedback do responsável de campo', workflow.postJob.fieldLeaderFeedback], ['Feedback da equipe', workflow.postJob.teamFeedback],
      ['Problemas encontrados', workflow.postJob.problemsFound], ['Soluções adotadas', workflow.postJob.solutionsAdopted],
      ['Oportunidades de melhoria', workflow.postJob.improvementOpportunities], ['Lições aprendidas', workflow.postJob.lessonsLearned],
      ['Equipamentos', workflow.postJob.equipmentFeedback], ['Planejamento', workflow.postJob.planningFeedback]
    ] as const).map(([label, value]) => value ? <p key={label}><strong>{label}:</strong> {value}</p> : null)}
    <h5>Medição</h5>
    <p>{workflow.measurement.quantitiesSummary || 'Sem quantitativos registrados'}</p>
    <p>{workflow.measurement.additionalServicesNote}</p><p>{workflow.measurement.evidenceNote}</p>
    <dl className="project-workflow-cycle-dates">{([
      ['Executado', workflow.measurement.executedAmount], ['Medido', workflow.measurement.measuredAmount], ['Aprovado', workflow.measurement.approvedAmount]
    ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value == null ? 'Não informado' : value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</dd></div>)}</dl>
  </details>;
}

function ProjectWorkflowCycleHistory({ workflow }: { workflow: ProjectWorkflow }) {
  return <section className="project-workflow-cycles" aria-label="Ciclos do projeto">
    <strong>Ciclo atual: {workflow.cycleNumber || 1}</strong>
    {workflow.cycleHistory?.length ? <details><summary>Histórico dos ciclos anteriores ({workflow.cycleHistory.length})</summary>
      {workflow.cycleHistory.map(cycle => <ArchivedCycle cycle={cycle} key={cycle.id} />)}
    </details> : null}
  </section>;
}

function ProjectRemobilizationForm({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow; saving: boolean; onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const { register, handleSubmit, formState: { errors } } = useForm<RemobilizationValues>({
    resolver: zodResolver(schema), defaultValues: { action: 'remobilize', version: workflow.version,
      reason: '', plannedMobilizationDate: '', plannedExecutionStartDate: '', plannedExecutionEndDate: '' }
  });
  return <details className="project-workflow-cycles" data-project-workflow-remobilization>
    <summary>Nova mobilização</summary>
    <p>O ciclo {workflow.cycleNumber || 1} ficará disponível no histórico. O projeto voltará à preparação no ciclo {(workflow.cycleNumber || 1) + 1}, com novas verificações de prontidão. Revise a equipe, os equipamentos e os materiais previstos.</p>
    <p>Saídas individuais pendentes serão encerradas com a desmobilização efetiva já registrada para o projeto. As datas individuais preenchidas serão preservadas.</p>
    <form className="project-workflow-form" noValidate onSubmit={handleSubmit(values => onPatch({ ...values, version: workflow.version }))}>
      <label htmlFor="remobilization-reason">Motivo da nova mobilização *</label>
      <textarea id="remobilization-reason" rows={3} disabled={saving} aria-invalid={Boolean(errors.reason)} {...register('reason')} />
      {errors.reason ? <p role="alert">{errors.reason.message}</p> : null}
      {([
        ['plannedMobilizationDate', 'Nova mobilização prevista'], ['plannedExecutionStartDate', 'Início previsto da execução'], ['plannedExecutionEndDate', 'Fim previsto da execução']
      ] as const).map(([field, label]) => <div key={field}>
        <label htmlFor={`remobilization-${field}`}>{label} *</label>
        <input id={`remobilization-${field}`} type="date" disabled={saving} aria-invalid={Boolean(errors[field])} {...register(field)} />
        {errors[field] ? <p role="alert">{errors[field]?.message}</p> : null}
      </div>)}
      <Button type="submit" disabled={saving}>Abrir novo ciclo de preparação</Button>
    </form>
  </details>;
}

export default function ProjectWorkflowCycles({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow; saving: boolean; onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  return <div className="project-workflow-cycles-bar">
    <ProjectWorkflowCycleHistory workflow={workflow} />
    {workflow.permissions.canRemobilize ? <ProjectRemobilizationForm key={workflow.cycleNumber || 1} workflow={workflow} saving={saving} onPatch={onPatch} /> : null}
  </div>;
}
