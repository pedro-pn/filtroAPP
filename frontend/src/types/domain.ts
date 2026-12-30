import type { ProjectDistributionSettings } from '../../../shared/modules/project-distribution.js';
import type { AccountType, AcompanhamentoExtraPermission, EfetivoExtraPermission, ModuleRole, RdoExtraPermission, ReportEmissionPermission, UserRole } from './auth';

export type UnitCategory = string;
export type ReportType = 'RDO' | 'RDO_MAINTENANCE' | 'RDO_PRODUCTION' | 'RTP' | 'RLQ' | 'RCPU' | 'RLM' | 'RLF' | 'RLI';
export type ReportStatus = 'PENDING' | 'APPROVED' | 'RETURNED' | 'SIGNED';

export interface Collaborator {
  id: string;
  code: string;
  name: string;
  jobRoleId: string;
  jobRole: { id: string; name: string; isActive?: boolean };
  jobRoleHistory?: CollaboratorJobRoleHistory[];
  /** Alias derivado de jobRole.name para consumidores visuais existentes. */
  role: string;
  email: string | null;
  cpf?: string | null;
  registrationNumber?: string | null;
  admissionDate?: string | null;
  terminationDate?: string | null;
  signatureImage: string | null;
  signatureNoticeAcceptedAt?: string | null;
  signatureNoticeVersion?: string | null;
  isActive: boolean;
}

/** O que relatórios e projetos trazem do colaborador; o cadastro completo é do painel do gestor. */
export type CollaboratorIdentity = Pick<Collaborator, 'id' | 'code' | 'name' | 'jobRoleId' | 'jobRole' | 'role' | 'isActive'>;

export interface CollaboratorJobRoleHistory {
  id: string;
  collaboratorId: string;
  jobRoleId: string;
  effectiveDate: string;
  note: string | null;
  jobRole: {
    id: string;
    name: string;
    isActive?: boolean;
    isOperational?: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ProjectReportSequence {
  id: string;
  projectId: string;
  reportType: ReportType;
  nextNumber: number;
}

export interface ClientSigner {
  name: string;
  firstName?: string;
  lastName?: string;
  email: string;
  signsServiceReports?: boolean;
}

export type SurveyStatus = 'ACTIVE' | 'RESPONDED' | 'EXPIRED' | 'UNKNOWN';

export interface SatisfactionSurveySummary {
  id: string;
  projectId: string;
  emailTo: string;
  expiresAt: string;
  respondedAt?: string | null;
  sentAt: string;
  lastReminderAt?: string | null;
  reminderCount: number;
  reminderOptOutAt?: string | null;
  expirationNotifiedAt?: string | null;
  followUpStatus?: 'OPEN' | 'CONTACTED' | 'RESOLVED' | 'NOT_APPLICABLE' | null;
  followUpNotes?: string | null;
  followUpUpdatedAt?: string | null;
  createdAt: string;
  status?: SurveyStatus;
}

export interface ClientSegment {
  id: string;
  label: string;
  slug: string;
  isActive: boolean;
  order: number;
}

export interface Project {
  serviceCategory?: 'SERVICE' | 'RENTAL';
  startDate?: string | null;
  endDate?: string | null;
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  visibleToCollaborators: boolean;
  managerOnly: boolean;
  distributionSettings?: ProjectDistributionSettings | null;
  registrationPending?: boolean;
  commercialProposalCode?: string | null;
  inhibitionServiceEnabled: boolean;
  requireServiceReportSignatures: boolean;
  clientName: string;
  clientCnpj: string;
  clientEmailPrimary: string;
  clientSignerFirstName?: string;
  clientSignerLastName?: string;
  clientSignerSignsServiceReports?: boolean;
  clientEmailCc: string[];
  clientSigners: ClientSigner[];
  contractCode: string;
  location: string;
  additionalWorkLocations?: string[];
  plannedServices?: Array<{ id: string; scopeName?: string | null; contributionKey?: string | null }>;
  workdayHours: string;
  weekendWorkdayHours: string;
  includesSaturday: boolean;
  includesSunday: boolean;
  operatorId: string | null;
  clientSegment?: string | null;
  operator?: CollaboratorIdentity | null;
  defaultReportResponsibleUser?: { id: string; name: string } | null;
  authorizedUsers?: Array<{
    projectId?: string;
    userId: string;
    user?: { id: string; name: string };
  }>;
  efetivoMissionPlans?: Array<{ allocations: Array<{ collaboratorId: string }> }>;
  reportSequences?: ProjectReportSequence[];
  surveys?: SatisfactionSurveySummary[];
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface Equipment {
  id: string;
  code: string;
  name: string;
  serviceTags: string[];
  isActive: boolean;
}

export interface Unit {
  id: string;
  code: string;
  name: string;
  category: UnitCategory;
}

export interface Manometer {
  id: string;
  code: string;
  scale: string;
  calibrationCertCode: string;
  calibratedAt: string;
  expiresAt: string;
  isActive: boolean;
  currentCalibrationCertificate?: CalibrationCertificate | null;
}

export interface ParticleCounter {
  id: string;
  code: string;
  serialNumber: string;
  category: UnitCategory;
  calibratedAt: string;
  expiresAt: string;
  isActive: boolean;
  currentCalibrationCertificate?: CalibrationCertificate | null;
}

export interface CalibrationCertificate {
  id: string;
  fileName: string;
  mimeType: string;
  publicToken: string;
  publicUrl: string;
  createdAt: string;
}

export interface LinkedClientProject {
  clientCnpj: string;
  code: string;
  name: string;
  contractCode: string;
  isActive: boolean;
}

export interface InternalUserSummary {
  id: string;
  username: string;
  name: string;
  email: string | null;
  role: UserRole;
  accountType?: AccountType;
  moduleRoles?: ModuleRole[];
  reportEmissionPermissions?: ReportEmissionPermission[];
  acompanhamentoExtraPermissions?: AcompanhamentoExtraPermission[];
  rdoExtraPermissions?: RdoExtraPermission[];
  efetivoExtraPermissions?: EfetivoExtraPermission[];
  isActive: boolean;
  collaboratorId?: string | null;
  collaborator?: Collaborator | null;
  linkedProjects?: LinkedClientProject[];
  clientCnpj?: string | null;
  twoFactor?: { required: boolean; enabled: boolean };
}

export interface ReportSummary {
  id: string;
  _count?: { pdfAttachments: number };
  projectId: string;
  createdByUserId?: string | null;
  createdBy?: {
    id?: string;
    name?: string | null;
    collaborator?: { name?: string | null } | null;
  } | null;
  reviewedByUserId?: string | null;
  reportType: ReportType;
  sequenceNumber?: number | null;
  status: ReportStatus;
  clientReleasedAt?: string | null;
  clientReleasedByUserId?: string | null;
  /** Só na lista paginada do gestor: o cliente já recebeu pela assinatura dos RDOs. */
  releasedBySignature?: boolean;
  physicalSignedAt?: string | null;
  physicalSignedByUserId?: string | null;
  reportSignatures?: Array<{
    id: string;
    signerName: string;
    declaredSignerName?: string | null;
    signerEmail: string;
    status: 'PENDING' | 'SIGNED' | 'REJECTED' | 'INVALIDATED' | 'EXPIRED';
    isRequired?: boolean;
    signedAt?: string | null;
    rejectedAt?: string | null;
  }>;
  clientReviews?: Array<{
    id: string;
    action: 'APPROVED' | 'REJECTED';
    comment?: string | null;
    createdAt?: string | null;
    clientUser?: {
      id?: string;
      name?: string | null;
      email?: string | null;
      username?: string | null;
    } | null;
  }>;
  reportDate: string;
  arrivalTime: string;
  departureTime: string;
  lunchBreak: string;
  daytimeCount?: number;
  daytimeWorkedMinutes?: number;
  nighttimeWorkedMinutes?: number;
  daytimeOvertimeMinutes?: number;
  nighttimeOvertimeMinutes?: number;
  totalOvertimeMinutes?: number;
  overtimeReason?: string | null;
  dailyDescription?: string | null;
  reviewNotes?: string | null;
  specialConditions?: Record<string, unknown> | null;
  approvedAt?: string | null;
  returnedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  parentRdoStatus?: ReportStatus | null;
  project: Project;
  collaborators?: Array<{
    collaboratorId: string;
    collaborator?: CollaboratorIdentity | null;
  }>;
  services?: Array<{
    id: string;
    serviceType: string;
    equipmentId?: string | null;
    equipment?: Equipment | null;
    system?: string | null;
    material?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    finalized?: boolean | null;
    extraData?: Record<string, unknown> | null;
    // Pendência encerrada pelo administrador (só em RDO já assinado).
    closure?: ReportServiceClosure | null;
  }>;
}

export interface ReportServiceClosure {
  reportServiceId: string;
  reason: string;
  closedAt: string;
  closedBy?: { id: string; name: string } | null;
}

export interface ReportServiceInput {
  id?: string;
  serviceType: string;
  equipmentId?: string | null;
  system?: string | null;
  material?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  finalized?: boolean | null;
  extraData?: Record<string, unknown>;
}

export interface ReportPayload {
  draftId?: string | null;
  projectId: string;
  createdByUserId: string;
  reportType: ReportType;
  sequenceNumber?: number | null;
  status: ReportStatus;
  deleteUnfinalizedDerivedReports?: boolean;
  reportDate: string;
  arrivalTime: string;
  departureTime: string;
  lunchBreak: string;
  daytimeCount: number;
  overtimeReason?: string | null;
  dailyDescription?: string | null;
  specialConditions?: Record<string, unknown>;
  collaboratorIds: string[];
  services: ReportServiceInput[];
}

export interface ReportAuditLog {
  id: string;
  reportId: string;
  versionId?: string | null;
  userId?: string | null;
  action: string;
  description?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  user?: {
    id: string;
    name?: string | null;
    email?: string | null;
    role?: UserRole;
  } | null;
  version?: {
    id: string;
    versionNumber: number;
    status: string;
    sourceDocumentHash: string;
    finalDocumentHash?: string | null;
  } | null;
}

export interface ServiceOnlyReportPayload {
  draftId?: string | null;
  projectId: string;
  createdByUserId: string;
  reportDate: string;
  collaboratorIds: string[];
  services: ReportServiceInput[];
}

export interface ReportDraft {
  id: string;
  projectId?: string | null;
  project?: Project | null;
  title?: string | null;
  reportDate?: string | null;
  payload: Record<string, unknown>;
  updatedAt?: string;
  createdAt?: string;
}
