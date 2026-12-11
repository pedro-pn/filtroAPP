import { apiClient } from './client';
import type {
  ProjectWorkflowNotifiableStage,
  ProjectWorkflowStageSubscriptionCreateInput,
  ProjectWorkflowStageSubscriptionUpdateInput
} from '../../../shared/schemas/project-workflow-stage-notifications.js';

export type { ProjectWorkflowNotifiableStage, ProjectWorkflowStageSubscriptionCreateInput, ProjectWorkflowStageSubscriptionUpdateInput };

export type ProjectWorkflowStageSubscriptionDisabledBy = 'RECIPIENT' | 'MANAGER';

export interface ProjectWorkflowStageSubscription {
  id: string;
  kind: 'USER' | 'EMAIL';
  userId: string | null;
  name: string | null;
  email: string | null;
  userInactive: boolean;
  stages: ProjectWorkflowNotifiableStage[];
  active: boolean;
  disabledAt: string | null;
  disabledSource: ProjectWorkflowStageSubscriptionDisabledBy | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectWorkflowStageSubscriptionList {
  subscriptions: ProjectWorkflowStageSubscription[];
  users: Array<{ id: string; name: string; email: string }>;
}

const base = '/efetivo/project-workflow/stage-notifications';

export async function listProjectWorkflowStageSubscriptions() {
  return (await apiClient.get<ProjectWorkflowStageSubscriptionList>(base)).data;
}

export async function createProjectWorkflowStageSubscription(input: ProjectWorkflowStageSubscriptionCreateInput) {
  return (await apiClient.post<ProjectWorkflowStageSubscription>(base, input)).data;
}

export async function updateProjectWorkflowStageSubscription(id: string, input: ProjectWorkflowStageSubscriptionUpdateInput) {
  return (await apiClient.patch<ProjectWorkflowStageSubscription>(`${base}/${encodeURIComponent(id)}`, input)).data;
}

export async function deleteProjectWorkflowStageSubscription(id: string) {
  return (await apiClient.delete<{ deleted: true }>(`${base}/${encodeURIComponent(id)}`)).data;
}

// Página pública do link "Desativar estas notificações" do e-mail (sem login).
export interface PublicProjectWorkflowStageSubscription {
  valid: boolean;
  name: string | null;
  email: string | null;
  stages: Array<{ key: ProjectWorkflowNotifiableStage; label: string }>;
  active: boolean;
  disabledAt: string | null;
  disabledSource: ProjectWorkflowStageSubscriptionDisabledBy | null;
}

const publicBase = '/efetivo/notificacoes-evolucao';

export async function getPublicProjectWorkflowStageSubscription(token: string) {
  return (await apiClient.get<PublicProjectWorkflowStageSubscription>(`${publicBase}/${encodeURIComponent(token)}`)).data;
}

export async function setPublicProjectWorkflowStageSubscriptionActive(token: string, active: boolean) {
  const action = active ? 'reativar' : 'desativar';
  return (await apiClient.post<PublicProjectWorkflowStageSubscription>(`${publicBase}/${encodeURIComponent(token)}/${action}`)).data;
}
