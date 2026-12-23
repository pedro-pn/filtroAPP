import { apiClient, type ApiClientError } from './client';
import type { CollaboratorSkillLevels } from '../../../shared/modules/collaborator-skills.js';
import type { CollaboratorDocumentCategory, CollaboratorDocumentRequirement } from '../../../shared/modules/collaborator-documents.js';
import type { ProjectReportRecipients } from '../../../shared/schemas/project-report-recipients.js';

export type DateOnly = string;
export type MissionScheduleStatus = 'DRAFT' | 'CONFIRMED' | 'CANCELLED';
export type MissionStage = 'STANDBY' | 'MOBILIZATION' | 'EXECUTION' | 'FINAL_MEASUREMENT' | 'FINISHED';
export type AbsenceType = 'FERIAS' | 'FOLGA' | 'AFASTAMENTO' | 'FADIGA_OFFSHORE';
export type CollaboratorPlanningStatus = 'ALLOCATED' | 'UNAVAILABLE' | 'FREE' | 'OUTSIDE_EMPLOYMENT';

export interface PlanningConflict {
  code: string;
  collaboratorId?: string | null;
  collaboratorName?: string;
  startDate: DateOnly;
  endDate: DateOnly;
  sourceType: string;
  sourceId: string;
  entityPath?: string | null;
}

export interface ProjectOption {
  id: string;
  code: string;
  name: string;
  clientName: string | null;
  location: string | null;
  mobilizationDate: string | null;
  demobilizationDate: string | null;
  workflow?: { stage?: string; actualMobilizationDate: DateOnly | null; cycleNumber?: number } | null;
}

export interface PendingMissionProject extends ProjectOption {
  startDate: string | null;
  registrationPending: boolean;
}

export interface PlanningJobRole {
  id: string;
  name: string;
  isOperational: boolean;
  hasOperationalCollaborators?: boolean;
  isAvailableInWorkforce?: boolean;
  isDefaultVisibleInWorkforce?: boolean;
  calendarColor: string;
  continuousWorkLimitDays: number | null;
  order?: number;
  familyKey?: string;
  familyName?: string;
  familyRoleIds?: string[];
}

export interface PlanningCoordinator {
  id: string;
  name: string;
  collaborator: { id: string; name: string; role: string; isActive: boolean } | null;
}

export interface RoleCapacity {
  jobRoleId: string;
  jobRoleName: string;
  calendarColor?: string;
  active: number;
  allocated: number;
  unavailable: number;
  free: number;
  demand: number;
  deficit: number;
  plannedUtilization90d?: number | null;
  plannedHires?: number;
  projectedFree?: number;
  projectedDeficit?: number;
  projectedUtilization90d?: number | null;
  jobRoleIds?: string[];
}

export interface MissionDemand {
  id?: string;
  jobRoleId: string;
  requiredCount: number;
  jobRole?: Pick<PlanningJobRole, 'id' | 'name' | 'calendarColor'>;
}

export interface MobilizationCycle {
  workflowCycleNumber?: number;
  isDefault?: boolean;
  id: string;
  mobilizationDate: DateOnly;
  demobilizationDate: DateOnly | null;
}

export interface MissionAllocation {
  inheritedFromCycleNumber?: number;
  id: string;
  collaboratorId: string;
  jobRoleId: string;
  mobilizationDate: DateOnly | null;
  demobilizationDate: DateOnly | null;
  allowMissionOverlap: boolean;
  cycles?: MobilizationCycle[];
  collaborator?: { id: string; name: string; isActive?: boolean; rhStatus?: 'PRE_ADMISSION' | 'ACTIVE' | 'TERMINATED' | 'CANCELLED' | null; role: string; jobRoleId: string | null; skillLevels?: CollaboratorSkillLevels };
  jobRole?: { id: string; name: string };
}

export interface EligibleMissionCollaborator {
  id: string;
  name: string;
  jobRoleId: string;
  admissionDate: DateOnly | null;
  missionConflicts: PlanningConflict[];
  requiresMissionOverlapConfirmation: boolean;
  isActive: boolean;
  requiresInactiveConfirmation: boolean;
}

export interface PlanningMission {
  id: string;
  planId: string;
  plan?: { kind: 'OFFICIAL' | 'SCENARIO' };
  projectId: string;
  project: ProjectOption;
  scheduleStatus: MissionScheduleStatus;
  stage: MissionStage;
  headquartersResponsibleUserId: string;
  headquartersResponsibleName: string;
  headquartersResponsibleRole: string;
  headquartersResponsibleCollaboratorId: string | null;
  mobilizationDate: DateOnly;
  executionStartDate: DateOnly;
  executionEndDate: DateOnly;
  returnDate: DateOnly | null;
  version: number;
  kanbanOrder: number;
  cycles?: MobilizationCycle[];
  demands: MissionDemand[];
  allocations: MissionAllocation[];
}

export interface MissionExecutionComparison {
  missionId: string;
  projectId: string;
  freshness: { observedUpdatedAt: string | null; missionUpdatedAt: string | null };
  planned: {
    dates: { mobilizationDate: DateOnly; executionStartDate: DateOnly; executionEndDate: DateOnly; returnDate: DateOnly | null };
    collaborators: Array<{ id: string; name: string; role: string }>;
  };
  observed: {
    firstReportDate: DateOnly | null;
    lastReportDate: DateOnly | null;
    reportCount: number;
    collaborators: Array<{ id: string; name: string; role: string }>;
    totalWorkedMinutes: number;
    totalOvertimeMinutes: number;
    progressPct: number | null;
  };
  divergences: {
    missingPlannedCollaboratorIds: string[];
    unplannedObservedCollaboratorIds: string[];
    executionStartedOnDifferentDate: boolean;
    workforceConflicts: Array<{ code?: string; collaboratorId?: string }>;
  };
  suggestion: { stage: MissionStage; reason: string } | null;
}

export interface MissionInput {
  planId?: string;
  projectId: string;
  scheduleStatus: Exclude<MissionScheduleStatus, 'DRAFT'>;
  headquartersResponsibleUserId: string;
  mobilizationDate: DateOnly;
  executionStartDate: DateOnly;
  executionEndDate: DateOnly;
  returnDate?: DateOnly | null;
  collaboratorIds: string[];
  allocationPeriods: Array<{
    collaboratorId: string;
    mobilizationDate: DateOnly;
    demobilizationDate: DateOnly;
  }>;
  confirmedMissionOverlapCollaboratorIds?: string[];
  confirmedInactiveCollaboratorIds?: string[];
  confirmedPreAdmissionCollaboratorIds?: string[];
}

export interface ContinuousStayAlert {
  collaboratorId: string;
  collaboratorName: string;
  jobRoleName: string;
  missionIds: string[];
  missions?: Array<{ id: string; code: string; name: string }>;
  projectedDays: number;
  limitDays: number;
  restDueDate: DateOnly;
}

export interface PlanningOverview {
  date: DateOnly;
  returnDate?: DateOnly;
  plan: { id: string; revision: number; calendarRevision: number };
  totals: RoleCapacity;
  byRole: RoleCapacity[];
  upcomingMobilizations: PlanningMission[];
  plannedUtilization90d: number | null;
  projectedUtilization90d: number | null;
  target: number;
  continuousStayAlerts: ContinuousStayAlert[];
  plannedHires: Array<{ id: string; quantity: number; availableFrom: DateOnly; jobRole: { id: string; name: string } }>;
}

export type PeriodAvailabilityStatus = 'AVAILABLE' | 'AWAITING_MOBILIZATION' | 'MOBILIZED' | 'ON_VACATION' | 'OFFSHORE_FATIGUE' | 'OTHER_UNAVAILABLE';

export interface PlanningAvailabilityPeriod {
  startDate: DateOnly;
  endDate: DateOnly;
  days: Array<{ date: DateOnly; deficit: number; shortage: number }>;
  people: Array<{
    id: string;
    name: string;
    role: string;
    jobRoleId: string;
    skillLevels?: CollaboratorSkillLevels;
    days: Array<{ date: DateOnly; status: PeriodAvailabilityStatus; detail: string | null }>;
  }>;
  roles: Array<{
    jobRoleId: string;
    jobRoleName: string;
    calendarColor: string;
    peakDeficit: number;
    deficitDays: number;
    totalOpenPositions: number;
    peakShortage: number;
    shortageDays: number;
    daily: Array<{ date: DateOnly; demand: number; allocated: number; free: number; deficit: number; shortage: number }>;
  }>;
  plannedRisks: Array<{
    date: DateOnly;
    jobRoleId: string;
    jobRoleName: string;
    required: number;
    free: number;
    deficit: number;
    projects: Array<{ id: string; code: string; name: string }>;
  }>;
}

export interface VacationAlert {
  type: 'OVERDUE' | 'SCHEDULE';
  label: string;
  acquisitionEnd: DateOnly;
  concessionStart: DateOnly;
  concessionDeadline: DateOnly;
}

export interface PlanningCollaborator {
  id: string;
  name: string;
  role: string;
  jobRoleId: string | null;
  admissionDate: DateOnly | null;
  terminationDate: DateOnly | null;
  isActive: boolean;
  rhStatus?: 'PRE_ADMISSION' | 'ACTIVE' | 'TERMINATED' | 'CANCELLED' | null;
  admissionDateProvisional?: boolean;
  skillLevels?: CollaboratorSkillLevels;
  status: CollaboratorPlanningStatus;
  plannedUtilization90d: number | null;
  vacationAlert: VacationAlert | null;
}

export interface CollaboratorInput {
  name: string;
  jobRoleId: string;
  jobRoleEffectiveDate?: DateOnly;
  admissionDate: DateOnly;
  terminationDate?: DateOnly | null;
  note?: string | null;
  skillLevels?: CollaboratorSkillLevels;
}

export interface PlanningAbsence {
  id: string;
  version: number;
  collaboratorId: string;
  type: AbsenceType;
  startDate: DateOnly;
  endDate: DateOnly;
  note: string | null;
  collaborator: { id: string; name: string; role: string; jobRoleId: string | null };
}

export interface CalendarEvent {
  id: string;
  type: 'MISSION' | AbsenceType;
  title: string;
  startDate: DateOnly;
  endDate: DateOnly;
  jobRoleIds: string[];
  entityPath: string;
  demand?: number;
  allocated?: number;
  people?: Array<{ id: string; name: string; periods?: Array<{ startDate: DateOnly; endDate: DateOnly }> }>;
}

export interface PlanningScenario {
  id: string;
  kind: 'SCENARIO';
  status: 'DRAFT' | 'APPLIED' | 'DISCARDED' | 'SUPERSEDED';
  name: string;
  objective: string | null;
  simulationPositionDate: string | null;
  simulationReturnDate: string | null;
  revision: number;
  baseOfficialRevision: number;
  appliedPlanId: string | null;
  createdAt: string;
  _count?: { missions: number; plannedHires: number };
}

export interface Holiday {
  id: string;
  holidayDate: DateOnly;
  name: string;
}

export interface AuditEvent {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorName: string | null;
  createdAt: string;
}

const base = '/efetivo/planning';

export function planningErrorConflicts(error: unknown) {
  return (error as ApiClientError)?.conflicts as PlanningConflict[] | undefined;
}

export async function listPlanningProjects(search = '') {
  return (await apiClient.get<ProjectOption[]>(`${base}/projects`, { params: search ? { search } : {} })).data;
}
export async function listPlanningJobRoles() {
  return (await apiClient.get<PlanningJobRole[]>(`${base}/job-roles`)).data;
}
export async function listPlanningCoordinators() {
  return (await apiClient.get<PlanningCoordinator[]>(`${base}/coordinators`)).data;
}
export async function getPlanningOverview(date: DateOnly, jobRoleId?: string) {
  return (await apiClient.get<PlanningOverview>(`${base}/overview`, { params: { date, jobRoleId } })).data;
}
export async function getPlanningAvailability(startDate: DateOnly, endDate: DateOnly, jobRoleId?: string) {
  return (await apiClient.get<PlanningAvailabilityPeriod>(`${base}/availability`, { params: { startDate, endDate, jobRoleId } })).data;
}
export async function getPlanningCalendar(startDate: DateOnly, endDate: DateOnly, jobRoleId?: string) {
  return (await apiClient.get<{ events: CalendarEvent[]; conflicts: PlanningConflict[] }>(`${base}/calendar`, { params: { startDate, endDate, jobRoleId } })).data;
}
export async function listPlanningCollaborators(params: { date: DateOnly; jobRoleId?: string; search?: string; includeInactive?: boolean; offshoreOnly?: boolean }, signal?: AbortSignal) {
  return (await apiClient.get<PlanningCollaborator[]>(`${base}/collaborators`, { params, signal })).data;
}
export async function createPlanningCollaborator(payload: CollaboratorInput) {
  return (await apiClient.post<PlanningCollaborator>(`${base}/collaborators`, payload)).data;
}
export async function updatePlanningCollaborator(id: string, payload: CollaboratorInput) {
  return (await apiClient.patch<PlanningCollaborator>(`${base}/collaborators/${encodeURIComponent(id)}`, payload)).data;
}
export async function updatePlanningCollaboratorSkills(id: string, skillLevels: CollaboratorSkillLevels) {
  return (await apiClient.patch<{ id: string; skillLevels: CollaboratorSkillLevels }>(`${base}/collaborators/${encodeURIComponent(id)}/skills`, { skillLevels })).data;
}
export async function listPlanningAbsences(params: { collaboratorId?: string; startDate?: string; endDate?: string } = {}) {
  return (await apiClient.get<PlanningAbsence[]>('/workforce/absences', {
    params: { collaboratorId: params.collaboratorId, from: params.startDate, to: params.endDate }
  })).data;
}
export async function createPlanningAbsence(payload: Omit<PlanningAbsence, 'id' | 'version' | 'collaborator'>) {
  return (await apiClient.post<{ absence: PlanningAbsence; affectedMissionIds: string[]; calendarRevision: number }>('/workforce/absences', payload)).data;
}
export async function updatePlanningAbsence(id: string, version: number, payload: Partial<Omit<PlanningAbsence, 'id' | 'version' | 'collaborator' | 'collaboratorId'>>) {
  return (await apiClient.patch<{ absence: PlanningAbsence; affectedMissionIds: string[]; calendarRevision: number }>(`/workforce/absences/${encodeURIComponent(id)}`, payload, { headers: { 'If-Match-Version': version } })).data;
}
export async function deletePlanningAbsence(id: string, version: number) {
  await apiClient.delete(`/workforce/absences/${encodeURIComponent(id)}`, { headers: { 'If-Match-Version': version } });
}
export async function listPlanningMissions(params: { planId?: string; status?: MissionScheduleStatus; stage?: MissionStage } = {}) {
  return (await apiClient.get<PlanningMission[]>(`${base}/missions`, { params })).data;
}
export async function getMissionExecutionComparison(missionId: string) {
  return (await apiClient.get<MissionExecutionComparison>(`${base}/missions/${encodeURIComponent(missionId)}/execution`)).data;
}
export async function listPendingMissionProjects(params: { planId?: string } = {}) {
  return (await apiClient.get<PendingMissionProject[]>(`${base}/missions/pending`, { params })).data;
}
export async function createPlanningMission(payload: MissionInput) {
  return (await apiClient.post<PlanningMission>(`${base}/missions`, payload)).data;
}
export async function updatePlanningMission(id: string, version: number, payload: MissionInput) {
  return (await apiClient.patch<PlanningMission>(`${base}/missions/${encodeURIComponent(id)}`, payload, { headers: { 'If-Match-Version': version } })).data;
}
/** Estende a previsão de término (fim da execução e retorno previsto) sem mexer nos ciclos. */
export async function extendPlanningMissionForecastEnd(id: string, version: number, executionEndDate: DateOnly) {
  return (await apiClient.patch<PlanningMission>(`${base}/missions/${encodeURIComponent(id)}/forecast-end`, { executionEndDate }, { headers: { 'If-Match-Version': version } })).data;
}
export async function deletePlanningMission(id: string) {
  await apiClient.delete(`${base}/missions/${encodeURIComponent(id)}`);
}
export async function listEligibleCollaborators(missionId: string, jobRoleId: string, period: { mobilizationDate?: DateOnly; demobilizationDate?: DateOnly; includeInactive?: boolean } = {}) {
  return (await apiClient.get<EligibleMissionCollaborator[]>(`${base}/missions/${encodeURIComponent(missionId)}/eligible-collaborators`, { params: { jobRoleId, ...period } })).data;
}
export async function addMissionAllocation(missionId: string, payload: { collaboratorId: string; jobRoleId: string; mobilizationDate?: DateOnly; demobilizationDate?: DateOnly; allowMissionOverlap?: boolean; allowPreAdmissionCollaborator?: boolean; allowInactiveCollaborator?: boolean }) {
  return (await apiClient.post<MissionAllocation>(`${base}/missions/${encodeURIComponent(missionId)}/allocations`, payload)).data;
}
export async function updateMissionAllocationPeriod(missionId: string, allocationId: string, payload: { mobilizationDate: DateOnly; demobilizationDate: DateOnly; allowMissionOverlap?: boolean; allowPreAdmissionCollaborator?: boolean; allowInactiveCollaborator?: boolean }) {
  return (await apiClient.patch<MissionAllocation>(`${base}/missions/${encodeURIComponent(missionId)}/allocations/${encodeURIComponent(allocationId)}`, payload)).data;
}
export async function removeMissionAllocation(missionId: string, allocationId: string) {
  await apiClient.delete(`${base}/missions/${encodeURIComponent(missionId)}/allocations/${encodeURIComponent(allocationId)}`);
}
export async function createMissionCycle(missionId: string, payload: { mobilizationDate: DateOnly; demobilizationDate?: DateOnly | null; allowPreAdmissionCollaborator?: boolean; allowInactiveCollaborator?: boolean }) {
  return (await apiClient.post<MobilizationCycle>(`${base}/missions/${encodeURIComponent(missionId)}/cycles`, payload)).data;
}
export async function updateMissionCycle(missionId: string, cycleId: string, payload: { mobilizationDate: DateOnly; demobilizationDate?: DateOnly | null; allowPreAdmissionCollaborator?: boolean; allowInactiveCollaborator?: boolean }) {
  return (await apiClient.patch<MobilizationCycle>(`${base}/missions/${encodeURIComponent(missionId)}/cycles/${encodeURIComponent(cycleId)}`, payload)).data;
}
export async function initializeMissionAllocationCycles(missionId: string, allocationId: string) {
  return (await apiClient.post<MobilizationCycle[]>(`${base}/missions/${encodeURIComponent(missionId)}/allocations/${encodeURIComponent(allocationId)}/cycles/inherit`)).data;
}
export async function createMissionAllocationCycle(missionId: string, allocationId: string, payload: { mobilizationDate: DateOnly; demobilizationDate?: DateOnly | null; allowPreAdmissionCollaborator?: boolean; allowInactiveCollaborator?: boolean }) {
  return (await apiClient.post<MobilizationCycle>(`${base}/missions/${encodeURIComponent(missionId)}/allocations/${encodeURIComponent(allocationId)}/cycles`, payload)).data;
}
export async function updateMissionAllocationCycle(missionId: string, allocationId: string, cycleId: string, payload: { mobilizationDate: DateOnly; demobilizationDate?: DateOnly | null; allowPreAdmissionCollaborator?: boolean; allowInactiveCollaborator?: boolean }) {
  return (await apiClient.patch<MobilizationCycle>(`${base}/missions/${encodeURIComponent(missionId)}/allocations/${encodeURIComponent(allocationId)}/cycles/${encodeURIComponent(cycleId)}`, payload)).data;
}
export async function deleteMissionAllocationCycle(missionId: string, allocationId: string, cycleId: string) {
  await apiClient.delete(`${base}/missions/${encodeURIComponent(missionId)}/allocations/${encodeURIComponent(allocationId)}/cycles/${encodeURIComponent(cycleId)}`);
}
export async function autoAllocateMission(missionId: string) {
  return (await apiClient.post<{ created: MissionAllocation[]; remainingDeficits: Array<{ jobRoleId: string; jobRoleName: string; deficit: number }> }>(`${base}/missions/${encodeURIComponent(missionId)}/auto-allocate`)).data;
}
export async function movePlanningMission(id: string, version: number, stage: MissionStage, order: number, returnDate?: DateOnly | null, executionStart?: { startDate: string; operatorId?: string; reportRecipients?: ProjectReportRecipients }) {
  return (await apiClient.patch<PlanningMission>(`${base}/missions/${encodeURIComponent(id)}/stage`, {
    stage,
    order,
    ...executionStart,
    ...(returnDate !== undefined ? { returnDate } : {})
  }, { headers: { 'If-Match-Version': version } })).data;
}
export async function listPlanningScenarios() {
  return (await apiClient.get<PlanningScenario[]>(`${base}/scenarios`)).data;
}
export interface ScenarioInput {
  name: string;
  objective?: string | null;
  simulationPositionDate: string;
  simulationReturnDate: string;
  initialHire?: { jobRoleId: string; quantity: number; availableFrom: string } | null;
}
export async function createPlanningScenario(payload: ScenarioInput) {
  return (await apiClient.post<PlanningScenario>(`${base}/scenarios`, payload)).data;
}
export async function comparePlanningScenario(id: string, date: string, returnDate?: string, jobRoleId?: string) {
  return (await apiClient.get<{ official: PlanningOverview; scenario: PlanningOverview & { projectedHireCapacity: number }; isStale: boolean }>(`${base}/scenarios/${encodeURIComponent(id)}/compare`, { params: { date, returnDate, jobRoleId } })).data;
}
export async function savePlanningScenarioHire(id: string, payload: { jobRoleId: string; quantity: number; availableFrom: string }) {
  return (await apiClient.post(`${base}/scenarios/${encodeURIComponent(id)}/hires`, payload)).data;
}
export async function applyPlanningScenario(id: string) {
  return (await apiClient.post<{ scenarioId: string; officialPlanId: string; revision: number; idempotentRetry: boolean }>(`${base}/scenarios/${encodeURIComponent(id)}/apply`)).data;
}
export async function discardPlanningScenario(id: string) {
  return (await apiClient.post<PlanningScenario>(`${base}/scenarios/${encodeURIComponent(id)}/discard`)).data;
}
export async function listPlanningHolidays() {
  return (await apiClient.get<Holiday[]>(`${base}/admin/holidays`)).data;
}
export async function savePlanningHoliday(payload: { holidayDate: string; name: string }, id?: string) {
  return id
    ? (await apiClient.patch<Holiday>(`${base}/admin/holidays/${encodeURIComponent(id)}`, payload)).data
    : (await apiClient.post<Holiday>(`${base}/admin/holidays`, payload)).data;
}
export async function deletePlanningHoliday(id: string) {
  await apiClient.delete(`${base}/admin/holidays/${encodeURIComponent(id)}`);
}
export async function updatePlanningJobRole(id: string, payload: Partial<Pick<PlanningJobRole, 'isOperational' | 'calendarColor' | 'continuousWorkLimitDays'>>) {
  return (await apiClient.patch<PlanningJobRole>(`${base}/admin/job-roles/${encodeURIComponent(id)}`, payload)).data;
}
export async function getPlanningSettings() {
  return (await apiClient.get<{ plannedUtilizationTarget: number }>(`${base}/admin/settings`)).data;
}
export async function updatePlanningSettings(plannedUtilizationTarget: number) {
  return (await apiClient.patch(`${base}/admin/settings`, { plannedUtilizationTarget })).data;
}
export async function getPlanningActivity(cursor?: string) {
  return (await apiClient.get<{ items: AuditEvent[]; nextCursor: string | null }>(`${base}/admin/activity`, { params: { cursor } })).data;
}
export async function listEfetivoRoleUsers() {
  return (await apiClient.get<Array<{ id: string; name: string; accountType: string; efetivoExtraPermissions?: string[]; moduleRoles: Array<{ role: string }> }>>(`${base}/admin/users`)).data;
}

export interface NotificationEmailSetting {
  key: string;
  label: string;
  description: string;
  email: string | null;
  updatedAt: string | null;
  updatedByUserId: string | null;
}
export async function listNotificationEmailSettings() {
  return (await apiClient.get<NotificationEmailSetting[]>(`${base}/admin/notification-emails`)).data;
}
export async function updateNotificationEmailSetting(purpose: string, email: string) {
  return (await apiClient.patch<Pick<NotificationEmailSetting, 'email' | 'updatedAt' | 'updatedByUserId'>>(`${base}/admin/notification-emails`, { purpose, email })).data;
}

export interface RhComplianceItem {
  id: string;
  category: string;
  typeCode: string;
  title: string;
  status: string;
  issuedOn: DateOnly | null;
  expiresOn: DateOnly | null;
  hasNoExpiry: boolean;
}

export async function getPlanningRhCompliance(collaboratorId: string, date: DateOnly) {
  return (await apiClient.get<RhComplianceItem[]>(`${base}/collaborators/${encodeURIComponent(collaboratorId)}/rh`, { params: { date } })).data;
}

export interface RhComplianceRequest { collaboratorId: string; date: string; endDate: string }
export interface RhMissionComplianceItem extends RhComplianceItem {
  expiresDuringMission: boolean;
  revision: number;
  sourceUpdatedAt: string;
  synchronizedAt: string | null;
  evidence: { fileName: string; contentType: string } | null;
}
export interface RhComplianceSync {
  status: 'OK' | 'ERROR' | 'STALE' | 'UNKNOWN' | 'NOT_CONFIGURED';
  lastSuccessfulAt: string | null;
  lastAttemptAt: string | null;
}
export interface RhComplianceReport extends RhComplianceRequest {
  state: 'AVAILABLE' | 'EMPTY' | 'UNMAPPED' | 'NOT_CONFIGURED';
  items: RhMissionComplianceItem[];
  sync: RhComplianceSync;
}
interface RhComplianceBatch {
  source: 'CONECTA'; date: string; endDate: string; sync: RhComplianceSync;
  collaborators: Array<Pick<RhComplianceReport, 'collaboratorId' | 'state' | 'items'>>;
}

export function rhComplianceKey(request: RhComplianceRequest) {
  return `${request.collaboratorId}:${request.date}:${request.endDate}`;
}

export async function getPlanningRhComplianceBatch(requests: RhComplianceRequest[]): Promise<RhComplianceReport[]> {
  const groups = new Map<string, { date: string; endDate: string; ids: Set<string> }>();
  for (const request of requests) {
    const key = `${request.date}:${request.endDate}`;
    if (!groups.has(key)) groups.set(key, { date: request.date, endDate: request.endDate, ids: new Set() });
    groups.get(key)!.ids.add(request.collaboratorId);
  }
  const batches = [...groups.values()].flatMap(group => {
    const ids = [...group.ids].sort();
    return Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) => ({ date: group.date, endDate: group.endDate, ids: ids.slice(index * 100, (index + 1) * 100).join(',') }));
  });
  const responses = await Promise.all(batches.map(params => apiClient.get<RhComplianceBatch>(`${base}/collaborators/rh`, { params })));
  return responses.flatMap(({ data }) => data.collaborators.map(person => ({ ...person, date: data.date, endDate: data.endDate, sync: data.sync })));
}

// Documentação dos colaboradores exigida pelo projeto (catálogo do Conecta RH).
export interface CollaboratorDocumentType {
  typeCode: string;
  title: string;
  category: CollaboratorDocumentCategory | null;
  collaboratorCount: number;
}
export type CollaboratorDocumentSituation = 'VALID' | 'EXPIRES_DURING' | 'PENDING' | 'UNKNOWN' | 'EXPIRED' | 'REVOKED' | 'MISSING';
export interface ProjectDocumentationFitRow {
  collaboratorId: string;
  name: string;
  role: string | null;
  isActive: boolean;
  state: 'MAPPED' | 'UNMAPPED' | 'NOT_CONFIGURED';
  /** null quando o projeto não tem exigência cadastrada. */
  fit: boolean | null;
  unmet: Array<{ typeCode: string; title: string; situation: CollaboratorDocumentSituation }>;
}
export interface ProjectDocumentationFit {
  source: 'CONECTA';
  projectId: string;
  project: { code: string; name: string };
  date: DateOnly;
  endDate: DateOnly;
  requirements: CollaboratorDocumentRequirement[];
  sync: RhComplianceSync;
  collaborators: ProjectDocumentationFitRow[];
}
export interface DocumentationProjectOption { projectId: string; code: string; name: string; requirements: CollaboratorDocumentRequirement[] }

export const COLLABORATOR_DOCUMENT_SITUATION_LABELS: Record<CollaboratorDocumentSituation, string> = {
  VALID: 'Em dia',
  EXPIRES_DURING: 'Vence no período',
  PENDING: 'Pendente',
  UNKNOWN: 'Validade desconhecida',
  EXPIRED: 'Vencido',
  REVOKED: 'Revogado',
  MISSING: 'Não possui'
};

export async function listCollaboratorDocumentTypes() {
  return (await apiClient.get<{ configured: boolean; items: CollaboratorDocumentType[] }>(`${base}/documentation/types`)).data;
}

export async function listDocumentationProjects() {
  return (await apiClient.get<DocumentationProjectOption[]>(`${base}/documentation/projects`)).data;
}

export async function getProjectDocumentationFit(params: { projectId: string; date: DateOnly; endDate?: DateOnly; includeInactive?: boolean }) {
  return (await apiClient.get<ProjectDocumentationFit>(`${base}/documentation/fit`, {
    params: { projectId: params.projectId, date: params.date, ...(params.endDate ? { endDate: params.endDate } : {}), ...(params.includeInactive ? { includeInactive: 'true' } : {}) }
  })).data;
}

/** Resumo curto do que falta para o colaborador atender ao projeto (ex.: "NR-35 vencido · ASO não possui"). */
export function documentationUnmetSummary(row: Pick<ProjectDocumentationFitRow, 'state' | 'unmet'> | undefined) {
  if (!row) return 'Sem dados de documentação';
  if (row.state === 'UNMAPPED') return 'Sem vínculo com o CONECTA';
  if (row.state === 'NOT_CONFIGURED') return 'Integração de RH não configurada';
  return row.unmet.map(item => `${item.typeCode} ${COLLABORATOR_DOCUMENT_SITUATION_LABELS[item.situation].toLocaleLowerCase('pt-BR')}`).join(' · ');
}

export async function getPlanningRhEvidence(collaboratorId: string, item: Pick<RhMissionComplianceItem, 'id' | 'revision'>) {
  return (await apiClient.get<{ url: string; expiresAt: string; fileName: string }>(`${base}/collaborators/${encodeURIComponent(collaboratorId)}/rh/${encodeURIComponent(item.id)}/evidence`, { params: { revision: item.revision } })).data;
}
