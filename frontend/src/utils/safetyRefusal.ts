import {
  readSafetyRefusals,
  safetyRefusalIssue,
  type SafetyRefusalCollaborator
} from '../../../shared/modules/rdo-safety-refusal.js';

/**
 * Recusa de serviço por segurança no RDO (direito de recusa). Fica em
 * specialConditions.safetyRefusal/safetyRefusals e aparece no documento do RDO.
 * As regras estão em shared/modules/rdo-safety-refusal.js, as mesmas do servidor.
 */
export interface SafetyRefusalDraftItem {
  id: string;
  // '' enquanto o serviço não foi escolhido.
  serviceType: string;
  // Só usado quando serviceType é 'outro'.
  serviceName: string;
  collaborators: SafetyRefusalCollaborator[];
  reason: string;
}

export interface SafetyRefusalForm {
  enabled: boolean;
  items: SafetyRefusalDraftItem[];
}

export const EMPTY_SAFETY_REFUSAL: SafetyRefusalForm = { enabled: false, items: [] };

export function newSafetyRefusalItem(): SafetyRefusalDraftItem {
  return { id: `recusa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, serviceType: '', serviceName: '', collaborators: [], reason: '' };
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function safetyRefusalFromSpecialConditions(specialConditions: unknown): SafetyRefusalForm {
  const items = readSafetyRefusals(specialConditions);
  if (!items.length) return EMPTY_SAFETY_REFUSAL;
  return {
    enabled: true,
    items: items.map(item => ({ ...item, id: item.id || newSafetyRefusalItem().id, serviceName: item.serviceType === 'outro' ? item.serviceName : '' }))
  };
}

// Rascunho salvo pelo autosave: leitura defensiva, sem validar (o usuário ainda está preenchendo).
export function safetyRefusalFromDraft(value: unknown): SafetyRefusalForm {
  const draft = record(value);
  const items = (Array.isArray(draft.items) ? draft.items : []).map(record).map(item => ({
    id: text(item.id) || newSafetyRefusalItem().id,
    serviceType: text(item.serviceType),
    serviceName: text(item.serviceName),
    collaborators: (Array.isArray(item.collaborators) ? item.collaborators : []).map(record)
      .map(collaborator => ({ id: text(collaborator.id), name: text(collaborator.name) }))
      .filter(collaborator => collaborator.id),
    reason: text(item.reason)
  }));
  return { enabled: draft.enabled === true, items };
}

export function safetyRefusalSpecialConditions(form: SafetyRefusalForm) {
  if (!form.enabled) return { safetyRefusal: false, safetyRefusals: [] };
  return {
    safetyRefusal: true,
    safetyRefusals: form.items.map(item => ({
      id: item.id,
      serviceType: item.serviceType,
      serviceName: item.serviceType === 'outro' ? item.serviceName.trim() : '',
      collaborators: item.collaborators,
      reason: item.reason.trim()
    }))
  };
}

export function safetyRefusalTargetId(itemId: string, field: string) {
  return `header:safetyRefusal:${itemId}:${field}`;
}

// Primeiro campo a corrigir, com o alvo usado para destacar e rolar até ele.
export function safetyRefusalFormIssue(form: SafetyRefusalForm, dayCollaboratorIds: string[], nightCollaboratorIds: string[] = []) {
  if (!form.enabled) return null;
  const issue = safetyRefusalIssue(form.items, { teamIds: Array.from(new Set([...dayCollaboratorIds, ...nightCollaboratorIds])) });
  if (!issue) return null;
  const item = form.items[issue.index];
  return { message: issue.message, target: item ? safetyRefusalTargetId(item.id, issue.field) : 'header:safetyRefusal' };
}

// Rola até o campo apontado pela validação, depois do re-render que o destaca.
export function revealSafetyRefusalTarget(target: string) {
  window.setTimeout(() => {
    document.querySelector<HTMLElement>(`[data-invalid-target="${CSS.escape(target)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 120);
}
