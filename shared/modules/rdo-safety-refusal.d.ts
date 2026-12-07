export type SafetyRefusalServiceType = 'limpeza' | 'pressao' | 'flushing' | 'filtragem' | 'mecanica' | 'inibicao' | 'outro';

export interface SafetyRefusalCollaborator {
  id: string;
  name: string;
}

export interface SafetyRefusalItem {
  id: string;
  serviceType: SafetyRefusalServiceType;
  serviceName: string;
  collaborators: SafetyRefusalCollaborator[];
  reason: string;
}

export interface SafetyRefusalIssue {
  index: number;
  field: 'items' | 'serviceType' | 'serviceName' | 'collaborators' | 'reason';
  message: string;
}

export const SAFETY_REFUSAL_SERVICE_TYPES: readonly SafetyRefusalServiceType[];
export const SAFETY_REFUSAL_SERVICE_LABELS: Readonly<Record<SafetyRefusalServiceType, string>>;
export const SAFETY_REFUSAL_LIMITS: Readonly<{ items: number; serviceName: number; reason: number }>;
export function isSafetyRefusalServiceType(value: unknown): value is SafetyRefusalServiceType;
export function safetyRefusalServiceLabel(item: unknown): string;
export function safetyRefusalCollaboratorIds(item: unknown): string[];
export function safetyRefusalTeamIds(collaboratorIds: unknown, specialConditions: unknown): string[];
export function readSafetyRefusals(specialConditions: unknown): SafetyRefusalItem[];
export function safetyRefusalIssue(items: unknown, options?: { teamIds?: string[] }): SafetyRefusalIssue | null;
