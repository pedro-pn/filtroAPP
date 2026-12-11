import type { PROJECT_WORKFLOW_STAGES } from './project-workflow.js';

type ProjectWorkflowStage = (typeof PROJECT_WORKFLOW_STAGES)[number];

export type ProjectWorkflowNotifiableStage = Exclude<ProjectWorkflowStage, 'HANDOVER'>;

export const PROJECT_WORKFLOW_NOTIFIABLE_STAGES: readonly ProjectWorkflowNotifiableStage[];
export function legacyMissionKanbanStage(missionStage: string | null | undefined): ProjectWorkflowStage;
export function isProjectWorkflowStageAdvance(fromStage: ProjectWorkflowStage | null | undefined, toStage: ProjectWorkflowStage | null | undefined): boolean;

export type ProjectWorkflowStageSubscriptionCreateInput =
  | { userId: string; stages: ProjectWorkflowNotifiableStage[] }
  | { email: string; name?: string | null; stages: ProjectWorkflowNotifiableStage[] };

export interface ProjectWorkflowStageSubscriptionUpdateInput {
  stages?: ProjectWorkflowNotifiableStage[];
  name?: string | null;
  active?: boolean;
}

export function makeProjectWorkflowStageSubscriptionSchemas(z: typeof import('zod').z): {
  create: import('zod').ZodType<ProjectWorkflowStageSubscriptionCreateInput>;
  update: import('zod').ZodType<ProjectWorkflowStageSubscriptionUpdateInput>;
  id: import('zod').ZodType<string>;
};
