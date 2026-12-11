import { PROJECT_WORKFLOW_STAGES } from './project-workflow.js';

// Avisos por e-mail do avanço de etapa no Kanban da Evolução (Efetivo). Nenhum projeto "avança" para o
// Handover: é a coluna de entrada do Kanban. Por isso o cadastro só oferece as etapas seguintes.
export const PROJECT_WORKFLOW_NOTIFIABLE_STAGES = PROJECT_WORKFLOW_STAGES.filter(stage => stage !== 'HANDOVER');

// Coluna do Kanban de um projeto antigo (sem gestão iniciada), a partir da etapa da missão oficial. Espelha
// `projectKanbanStage` do frontend: o que não é mobilização, execução, medição ou encerrado fica no Handover.
export function legacyMissionKanbanStage(missionStage) {
  return ['MOBILIZATION', 'EXECUTION', 'FINAL_MEASUREMENT', 'FINISHED'].includes(missionStage) ? missionStage : 'HANDOVER';
}

// Só avanço dispara aviso: entrar numa etapa posterior do Kanban. Retrocesso (correção) e reabertura não.
export function isProjectWorkflowStageAdvance(fromStage, toStage) {
  if (!toStage || fromStage === toStage) return false;
  const target = PROJECT_WORKFLOW_STAGES.indexOf(toStage);
  if (target < 0) return false;
  if (!fromStage) return true;
  return target > PROJECT_WORKFLOW_STAGES.indexOf(fromStage);
}

export function makeProjectWorkflowStageSubscriptionSchemas(z) {
  const stages = z.array(z.enum(PROJECT_WORKFLOW_NOTIFIABLE_STAGES))
    .min(1, 'Escolha ao menos uma etapa.')
    .max(PROJECT_WORKFLOW_NOTIFIABLE_STAGES.length)
    .transform(items => PROJECT_WORKFLOW_NOTIFIABLE_STAGES.filter(stage => items.includes(stage)));
  // Omitido continua omitido (não apaga o nome numa edição só das etapas); vazio vira null.
  const name = z.string().trim().max(120).nullable().optional()
    .transform(value => (value === undefined ? undefined : value || null));
  const email = z.string().trim().toLowerCase().email('Informe um e-mail válido.').max(160);
  const id = z.string().trim().min(1).max(100);

  const create = z.union([
    z.object({ userId: id, stages }).strict(),
    z.object({ email, name: name.transform(value => value ?? null), stages }).strict()
  ], { error: 'Escolha uma conta do sistema ou informe um e-mail avulso.' });

  const update = z.object({
    stages: stages.optional(),
    name,
    active: z.boolean().optional()
  }).strict().refine(value => Object.values(value).some(item => item !== undefined), 'Informe ao menos uma alteração.');

  return { create, update, id };
}
