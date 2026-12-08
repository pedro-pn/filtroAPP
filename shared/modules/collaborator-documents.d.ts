export type CollaboratorDocumentCategory = 'DOCUMENT' | 'EXAM' | 'TRAINING' | 'CERTIFICATE';

export type CollaboratorDocumentRequirement = {
  typeCode: string;
  title: string;
  category: CollaboratorDocumentCategory | null;
};

export const COLLABORATOR_DOCUMENT_CATEGORIES: readonly CollaboratorDocumentCategory[];
export const COLLABORATOR_DOCUMENT_CATEGORY_LABELS: Readonly<Record<CollaboratorDocumentCategory, string>>;
export const MAX_COLLABORATOR_DOCUMENT_REQUIREMENTS: 60;

export function normalizeDocumentTypeCode(value: unknown): string;
export function normalizeCollaboratorDocumentRequirements(value: unknown): CollaboratorDocumentRequirement[] | null;
