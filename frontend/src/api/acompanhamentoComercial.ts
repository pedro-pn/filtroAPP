import { apiClient } from './client';
import type { OfficialMissionContext } from './reports';
import type { AdditionalMetricInclusion } from '../../../shared/modules/additional-proposal-metrics.js';

export interface ProjectPresentation {
  id: string;
  sourceProjectId: string;
  sourceCode: string;
  createdAt: string;
  hidePlannedCost: boolean;
  taxAmount?: number;
}

export interface CommercialRevision {
  codBd: number;
  codProp: number;
  parentCodProp?: number | string | null;
  nRev: number;
  proposalDate?: string | null;
  modifiedInAccessAt?: string | null;
  serviceModality?: 'INLOCO' | 'POP_SEDE' | null;
  salePrice?: string | number | null;
  plannedCost?: string | number | null;
  expectedProfit?: string | number | null;
  expectedMargin?: string | number | null;
  taxes?: string | number | null;
  plannedDays?: number | null;
  workedDays?: number | null;
  numOperators?: number | null;
  numSupervisors?: number | null;
  numPerDay?: number | null;
  numPerNight?: number | null;
  mobilizationLeadDays?: number | null;
  isComplete?: boolean;
  plannedHours?: { normal: number; overtime: number; total: number } | null;
}

export interface CommercialRevisionGroup {
  proposalCode: string;
  parentProposalCode?: string | null;
  currentCodBd: number | null;
  metricInclusion?: AdditionalMetricInclusion;
  revisions: CommercialRevision[];
}

export interface BudgetBreakdownSlice {
  source?: 'ACCESS_IMPORT' | 'COMERCIAL_APP';
  contributionKey?: string;
  projectId?: string;
  codBd?: number | null;
  codProp?: number | string | null;
  parentCodProp?: number | string | null;
  nRev?: number | null;
  salePrice?: string | number | null;
  plannedTotalCost?: string | number | null;
  expectedProfit?: string | number | null;
  expectedMargin?: string | number | null;
  taxes?: string | number | null;
}

export interface BudgetBreakdown {
  original?: BudgetBreakdownSlice | null;
  additionals: BudgetBreakdownSlice[];
  additionalCount: number;
  additionalTotals?: BudgetBreakdownSlice | null;
  totals?: BudgetBreakdownSlice | null;
}

export interface ProjectRevisions {
  proposalPercentage?: number;
  proposalCode: string | null;
  currentCodBd: number | null;
  resolved?: boolean;
  approvedAt?: string | null;
  mobilizationLeadDays?: number | null;
  startDate?: string | null;
  mobilizationDate?: string | null;
  demobilizationDate?: string | null;
  /** Fim da contagem do prazo: conclusão de campo (Efetivo) ou último RDO, se posterior. Nulo = em aberto. */
  deadlineEndDate?: string | null;
  manualProgressPct?: string | number | null;
  forceManualProgress?: boolean;
  progressModel?: 'QUANTITIES' | 'WORKED_DAYS';
  plannedCollaborators?: number | null;
  offshore?: boolean;
  laborSleepModeByCollaborator?: Record<string, 'HOME' | 'AWAY'>;
  laborCollaboratorIds?: string[];
  laborCollaborators?: LaborCollaborator[];
  additionalProposals?: CommercialRevisionGroup[];
  currentAdditionalCodBds?: number[];
  additionalSelectionVersions?: Record<string, number>;
  revisions: CommercialRevision[];
}

export type LaborCollaboratorSource = 'LEADER' | 'RDO' | 'MANUAL';

export interface LaborCollaborator {
  id: string;
  name: string;
  role: string | null;
  sources: LaborCollaboratorSource[];
}

export interface ProjectSchedulePayload {
  progressModel?: 'QUANTITIES' | 'WORKED_DAYS';
  plannedCollaborators?: number | null;
  proposalPercentage?: number;
  approvedAt?: string | null;
  startDate?: string | null;
  mobilizationDate?: string | null;
  demobilizationDate?: string | null;
  manualProgressPct?: number | null;
  forceManualProgress?: boolean;
  offshore?: boolean;
  laborSleepModeByCollaborator?: Record<string, 'HOME' | 'AWAY'>;
  laborCollaboratorIds?: string[];
}

export type ProgressMethod = 'RDO' | 'MANUAL' | 'WORKED_DAYS';
export type GroupProgressMethod = 'GROUP_SCOPE' | 'GROUP_WEIGHTED' | 'GROUP_AVERAGE';
export interface ProjectAlert {
  code: string;
  level: 'danger' | 'warn';
  label: string;
}

export interface PresumedProfitTaxEstimate {
  method: 'COMMERCIAL_TAX_SPREADSHEET_2026';
  defaultServiceTaxCode: string;
  supportedServiceTaxCodes: string[];
  projectCostBasis: 'IRPJ_CSLL_OUTSIDE_INVOICE';
  serviceTaxCode: '14.01' | '7.05' | '7.02' | 'MIXED';
  serviceTaxCodes?: Array<'14.01' | '7.05' | '7.02'>;
  omieServiceTaxCodes?: string[];
  equivalentServiceTaxCode: string | null;
  spreadsheetBlock: string;
  basisSource: 'EXPECTED_SALE' | 'OMIE_INVOICED';
  basisAmount: number;
  expectedSalePrice: number | null;
  invoicedAmount: number | null;
  salePrice: number;
  iss: number;
  omieIss: number | null;
  issDelta: number | null;
  pis: number;
  cofins: number;
  inss: number;
  invoiceTaxTotal: number;
  irpjPresumedBasis: number;
  csllPresumedBasis: number;
  presumedBasis: number;
  irpjPresumptionPct: number;
  csllPresumptionPct: number;
  presumptionPct: number;
  issRatePct: number;
  pisRatePct: number;
  cofinsRatePct: number;
  inssRatePct: number;
  serviceInssRatePct: number;
  serviceInssTaxCodes: Array<'14.01' | '7.02'>;
  irpjRatePct: number;
  csllRatePct: number;
  additionalIrpjRatePct: number;
  additionalIrpjThreshold: number;
  minimumEffectivePct: number;
  probableEffectivePct: number;
  effectiveTaxPct: number;
  invoiceTaxEffectivePct: number;
  irpjCsllEffectivePct: number;
  irpjBasic: number;
  csll: number;
  additionalIrpjEstimated: number;
  irpjTotal: number;
  irpjCsllTotal: number;
  outOfInvoiceTaxTotal: number;
  estimatedProjectTaxCost: number;
  totalTax: number;
  netAfterTaxes: number;
  netAfterOutOfInvoiceTaxes: number;
  minimumOutOfInvoiceTaxTotal: number;
  minimumTotal: number;
  probableTotal: number;
  source: string;
}

export async function getProjectRevisions(projectId: string): Promise<ProjectRevisions> {
  const { data } = await apiClient.get<ProjectRevisions>(`/acompanhamento/comercial/projetos/${projectId}/revisoes`);
  return data;
}

export interface CommercialAppQuery { proposalCode: string; revisionNumber: number; status: string; errorMessage?: string | null; }

export interface CommercialAppRevision {
  id: string;
  externalId: string;
  proposalCode: string;
  revisionNumber: number;
  proposalKind: 'MAIN' | 'ADDITIONAL';
  parentProposalCode: string | null;
  additionalProposalId: string | null;
  selectionVersion: number;
  metricInclusion: Partial<AdditionalMetricInclusion>;
  scopeImport?: { status?: string; issues?: string[]; pendingExternalId?: string } | null;
  documents: Array<{ id: string; kind: string; fileName: string; byteSize: number }>;
  estimateSummary?: { hours: { normal: number; overtime: number; total: number } } | null;
  title: string;
  clientName: string;
  salePrice: string | number;
  plannedTotalCost: string | number | null;
  selectionStatus: 'STAGED' | 'SELECTED';
  approvedAt: string | null;
  receivedAt: string;
}

export async function getCommercialAppRevisions(projectId: string): Promise<{
  items: CommercialAppRevision[]; budgetSource: string | null; queries?: CommercialAppQuery[];
}> {
  const { data } = await apiClient.get<{
    items: CommercialAppRevision[]; budgetSource: string | null; queries?: CommercialAppQuery[];
  }>(
    `/acompanhamento/comercial/projetos/${projectId}/comercialapp/revisoes`);
  return data;
}

export async function selectCommercialAppRevision(projectId: string, externalId: string,
  replaceLegacy = false, options: { expectedSelectionVersion?: number; allowOlderRevision?: boolean; reason?: string; metricInclusion?: AdditionalMetricInclusion } = {}) {
  const { data } = await apiClient.post<{ budgetStatus: string; scopeImport?: {
    status: string; issues: string[];
  } }>(
    `/acompanhamento/comercial/projetos/${projectId}/comercialapp/selecionar`,
    { externalId, replaceLegacy, ...options });
  return data;
}

export interface ProjectAptCollaborators {
  date: string;
  /** Sem fluxo de gestão no Efetivo, não há documentação exigida cadastrada. */
  hasWorkflow: boolean;
  requirements: { typeCode: string; title: string; category: string | null }[];
  sync: { status: 'NOT_CONFIGURED' | 'ERROR' | 'UNKNOWN' | 'STALE' | 'OK'; lastSuccessfulAt: string | null; lastAttemptAt: string | null } | null;
  evaluatedCount: number;
  unmappedCount: number;
  collaborators: { collaboratorId: string; name: string; role: string | null }[];
}

/** Colaboradores operacionais ativos com toda a documentação exigida pelo projeto em dia na data. */
export async function getProjectAptCollaborators(projectId: string, date?: string): Promise<ProjectAptCollaborators> {
  const { data } = await apiClient.get<ProjectAptCollaborators>(`/acompanhamento/comercial/projetos/${projectId}/colaboradores-aptos`, { params: date ? { date } : undefined });
  return data;
}

export async function getProjectPlanningContext(projectId: string, date: string): Promise<OfficialMissionContext | null> {
  const { data } = await apiClient.get<OfficialMissionContext | null>(`/acompanhamento/comercial/projetos/${projectId}/planning-context`, { params: { date } });
  return data;
}

export interface CommercialPendencia {
  projectId: string;
  proposalCode: string;
  revisionCount: number;
  originalRevisionCount?: number;
  additionalProposalCount?: number;
  additionalRevisionCount?: number;
  pendingCount?: number;
  pendingAdditionalProposalCount?: number;
  originalPending?: boolean;
  resolved: boolean;
}

export async function getCommercialPendencias(): Promise<CommercialPendencia[]> {
  const { data } = await apiClient.get<CommercialPendencia[]>('/acompanhamento/comercial/pendencias');
  return data;
}

export interface MissionGroupMemberSummary {
  projectId: string;
  code: string;
  name: string;
  clientName: string;
  clientCnpj?: string | null;
  order?: number;
  category?: ProjectCardCategory;
  progressPct?: number | null;
  visible?: boolean;
  plannedCost?: number | null;
  fullPlannedCost?: number | null;
  proposalPercentage?: number | null;
}

export interface MissionGroupResponse {
  id: string;
  name: string;
  status: 'ACTIVE' | 'DISSOLVED';
  laborAllocationMode: MissionGroupLaborAllocationMode;
  primaryLaborProjectId: string | null;
  createdAt: string;
  updatedAt: string;
  dissolvedAt: string | null;
  warning?: string;
  members: MissionGroupMemberSummary[];
}

export type MissionGroupLaborAllocationMode = 'VISUAL_ONLY' | 'SHARED_EXECUTION' | 'CONSOLIDATE_PRIMARY';

export interface CreateMissionGroupRequest {
  name?: string;
  projectIds: string[];
}

export interface DashboardRow {
  canViewProjectFinancials?: boolean;
  kind?: 'PROJECT';
  projectId: string;
  code: string;
  name: string;
  clientName: string;
  clientCnpj?: string | null;
  proposalCode: string;
  resolved: boolean;
  archived: boolean;
  startDate?: string | null;
  approvedAt?: string | null;
  mobilizationLeadDays?: number | null;
  salePrice?: string | number | null;
  originalSalePrice?: string | number | null;
  additionalSalePrice?: string | number | null;
  invoicedRevenue?: string | number | null;
  invoicedIss?: string | number | null;
  invoiceCount?: number | null;
  fullPlannedTotalCost?: number | null;
  fullSalePrice?: number | null;
  proposalPercentage?: number | null;
  plannedTotalCost?: string | number | null;
  originalPlannedTotalCost?: string | number | null;
  additionalPlannedTotalCost?: string | number | null;
  expectedProfit?: string | number | null;
  originalExpectedProfit?: string | number | null;
  additionalExpectedProfit?: string | number | null;
  expectedMargin?: string | number | null;
  taxes?: string | number | null;
  originalTaxes?: string | number | null;
  additionalTaxes?: string | number | null;
  budgetBreakdown?: BudgetBreakdown | null;
  plannedDays?: number | null;
  workedDays?: number | null;
  numOperators?: number | null;
  numSupervisors?: number | null;
  numPerDay?: number | null;
  numPerNight?: number | null;
  serviceModality?: 'INLOCO' | 'POP_SEDE' | null;
  components?: Record<string, number | null>;
  rdoCount: number;
  realizedOmieCost?: string | number | null;
  realizedCost?: string | number | null;
  realizedPaid?: string | number | null;
  stockCost?: string | number | null;
  manualCost?: string | number | null;
  presumedProfitTaxes?: PresumedProfitTaxEstimate | null;
  progressPct?: number | null;
  progressMethod?: ProgressMethod | null;
  progressWeight?: number | null;
}

export interface DashboardGroupRow extends Omit<DashboardRow, 'kind' | 'projectId' | 'progressMethod'> {
  kind: 'GROUP';
  groupId: string;
  members: MissionGroupMemberSummary[];
  progressMethod?: GroupProgressMethod | null;
}

export type DashboardItem = DashboardRow | DashboardGroupRow;

export async function getCommercialDashboard(categoryCode?: string): Promise<DashboardItem[]> {
  const { data } = await apiClient.get<DashboardItem[]>('/acompanhamento/comercial/dashboard', {
    params: categoryCode ? { category: categoryCode } : undefined
  });
  return data;
}

export async function listMissionGroups(status?: 'ACTIVE' | 'DISSOLVED' | 'ALL'): Promise<MissionGroupResponse[]> {
  const { data } = await apiClient.get<MissionGroupResponse[]>('/acompanhamento/comercial/grupos-missoes', {
    params: status ? { status } : undefined
  });
  return data;
}

export async function createMissionGroup(payload: CreateMissionGroupRequest): Promise<MissionGroupResponse> {
  const { data } = await apiClient.post<MissionGroupResponse>('/acompanhamento/comercial/grupos-missoes', payload);
  return data;
}

export async function renameMissionGroup(groupId: string, name: string): Promise<MissionGroupResponse> {
  const { data } = await apiClient.patch<MissionGroupResponse>(`/acompanhamento/comercial/grupos-missoes/${groupId}`, { name });
  return data;
}

export async function renameProjectCard(projectId: string, name: string): Promise<{ projectId: string; cardName: string | null }> {
  const { data } = await apiClient.patch<{ projectId: string; cardName: string | null }>(
    `/acompanhamento/comercial/projetos/${projectId}/card-name`, { name }
  );
  return data;
}

export async function updateMissionGroupLaborPolicy(
  groupId: string,
  payload: {
    laborAllocationMode: MissionGroupLaborAllocationMode;
    primaryLaborProjectId?: string | null;
  }
): Promise<MissionGroupResponse> {
  const { data } = await apiClient.patch<MissionGroupResponse>(`/acompanhamento/comercial/grupos-missoes/${groupId}`, payload);
  return data;
}

export async function dissolveMissionGroup(groupId: string): Promise<{ ok: true; groupId: string; dissolvedAt: string }> {
  const { data } = await apiClient.post<{
    ok: true;
    groupId: string;
    dissolvedAt: string;
  }>(`/acompanhamento/comercial/grupos-missoes/${groupId}/desmesclar`);
  return data;
}

export interface RealizedCategory {
  categoriaCodigo: string | null;
  categoria: string;
  total: string | number | null;
  count: number;
}

export async function getRealizedByCategory(projectId?: string): Promise<RealizedCategory[]> {
  const { data } = await apiClient.get<RealizedCategory[]>('/acompanhamento/comercial/realizado-categorias', {
    params: projectId ? { projectId } : undefined
  });
  return data;
}

export interface SedeMonthlyCost {
  month: string;
  label: string;
  total: number;
  paidTotal: number;
  openTotal: number;
  count: number;
}

export interface SedeCostCategory {
  categoria: string;
  total: number;
  count: number;
}

export interface SedeCostCard {
  code: string;
  label: string;
  shortLabel: string;
  total: number;
  paidTotal: number;
  openTotal: number;
  currentMonthTotal: number;
  count: number;
  lastPurchaseDate?: string | null;
  monthly: SedeMonthlyCost[];
  topCategories: SedeCostCategory[];
}

export interface SedeCostsResponse {
  codes: string[];
  currentMonth: string;
  currentMonthLabel: string;
  availableMonths: string[];
  summary: {
    total: number;
    paidTotal: number;
    openTotal: number;
    currentMonthTotal: number;
    count: number;
  };
  cards: SedeCostCard[];
  operational: SedeOperationalMetrics;
}

export interface SedeOperationalMetrics {
  range: { fromMonth: string; toMonth: string } | null;
  maintenance: {
    summary: {
      reportCount: number;
      maintenanceCount: number;
      workedMinutes: number;
      overtimeMinutes: number;
      collaboratorCount: number;
    };
    byProfile: Array<{ profileName: string; maintenanceCount: number }>;
    byEquipment: Array<{
      equipmentId: string;
      equipmentCode: string;
      equipmentName: string;
      maintenanceCount: number;
    }>;
  };
  production: {
    summary: {
      reportCount: number;
      totalKg: number;
      workedMinutes: number;
      overtimeMinutes: number;
      collaboratorCount: number;
    };
    byMaterial: Array<{
      material: 'CARBON_STEEL' | 'STAINLESS_STEEL' | 'CUNIFE' | 'OTHER';
      totalKg: number;
      cleaningCount: number;
    }>;
  };
}

export async function getSedeCosts(params?: { from: string; to: string }): Promise<SedeCostsResponse> {
  const { data } = await apiClient.get<SedeCostsResponse>('/acompanhamento/comercial/sede', {
    params: params ? { from: params.from, to: params.to } : undefined
  });
  return data;
}

export async function setProjectRevision(projectId: string, codBd: number) {
  const { data } = await apiClient.post(`/acompanhamento/comercial/projetos/${projectId}/revisao`, { codBd });
  return data;
}

export async function setProjectAdditionalRevision(projectId: string, codBd: number, metricInclusion?: AdditionalMetricInclusion, options: { expectedSelectionVersion?: number; allowOlderRevision?: boolean; reason?: string } = {}) {
  const { data } = await apiClient.post(`/acompanhamento/comercial/projetos/${projectId}/propostas-adicionais/revisao`, { codBd, metricInclusion, ...options });
  return data;
}

export async function removeProjectAdditionalRevision(projectId: string, codProp: number, expectedSelectionVersion: number, reason: string) {
  const { data } = await apiClient.delete(`/acompanhamento/comercial/projetos/${projectId}/propostas-adicionais/${codProp}`, { data: { expectedSelectionVersion, reason } });
  return data;
}

export async function setProjectSchedule(projectId: string, payload: ProjectSchedulePayload) {
  const { data } = await apiClient.patch(`/acompanhamento/comercial/projetos/${projectId}/cronograma`, payload);
  return data;
}

// --- Escopo previsto: quantitativo de serviços vendidos + previsão de hora extra ---

export type PlannedMeasureUnit = 'M' | 'KG' | 'T' | 'UN' | 'L' | 'DIA';
export type PlannedSystemType = 'TUBULACAO' | 'OLEO' | 'SISTEMA' | 'MANGOTE' | 'MECANICA_M' | 'MECANICA_UN' | 'MECANICA_KG' | 'MECANICA_T' | 'MECANICA_L' | 'LOCACAO';
export type PlannedDiameterUnit = 'pol' | 'mm';

export interface PlannedServiceSystem {
  projectSystemId?: string | null;
  equipment?: string | null;
  systemName?: string | null;
  systemType: PlannedSystemType;
  description?: string | null;
  diameter?: string | null;
  diameterUnit?: PlannedDiameterUnit | null;
  quantity?: string | number | null;
  unit?: PlannedMeasureUnit | null;
}

export interface PlannedService {
  contributionKey?: string | null;
  id?: string;
  serviceType: string;
  scopeName?: string | null;
  weight?: string | number | null;
  note?: string | null;
  systems: PlannedServiceSystem[];
}

export interface PlannedOvertime {
  id?: string;
  jobRoleId?: string | null;
  roleName?: string | null;
  collaboratorCount?: number;
  hours: string | number;
}

export interface PlannedScope {
  contributionsFingerprint?: string;
  services: PlannedService[];
  normalHours: PlannedOvertime[];
  overtime: PlannedOvertime[];
  hoursPlan?: PlannedHoursPlan;
  commercialScopeImport?: { externalId?: string; pendingExternalId?: string;
    fingerprint?: string; issues?: string[];
    status?: 'MANUAL_OVERRIDE' } | null;
}

export interface PlannedHoursPlan {
  proposalPercentage?: number;
  source: 'COMMERCIAL' | 'MANUAL' | 'NONE';
  pending: boolean;
  thresholdPct: number;
  manual: { normal: number; overtime: number; total: number } | null;
  commercial: { normal: number; overtime: number; total: number } | null;
  differences: Array<{ kind: 'normal' | 'overtime' | 'total'; hours: number; percent: number | null; significant: boolean }>;
  issues: string[];
  decision: 'COMMERCIAL' | 'MANUAL' | null;
  resolvedAt: string | null;
  fingerprint: string;
  proposals: Array<{ codBd?: number; codProp?: number; proposalCode?: string;
    source?: 'COMERCIAL_APP'; nRev?: number; status: string }>;
}

export type PlannedScopeInput = Partial<Pick<PlannedScope, 'services' | 'normalHours' | 'overtime'>> & {
  hoursFingerprint?: string;
  commercialScopeFingerprint?: string | null;
  contributionsFingerprint?: string;
};

export async function getPlannedScope(projectId: string): Promise<PlannedScope> {
  const { data } = await apiClient.get<PlannedScope>(`/acompanhamento/comercial/projetos/${projectId}/escopo-previsto`);
  return data;
}

export async function setPlannedScope(projectId: string, payload: PlannedScopeInput): Promise<PlannedScope> {
  const { data } = await apiClient.put<PlannedScope>(`/acompanhamento/comercial/projetos/${projectId}/escopo-previsto`, payload);
  return data;
}

export async function resolvePlannedHours(projectId: string, choice: 'COMMERCIAL' | 'MANUAL', fingerprint: string): Promise<PlannedScope> {
  const { data } = await apiClient.post<PlannedScope>(`/acompanhamento/comercial/projetos/${projectId}/horas-previstas/resolver`, { choice, fingerprint });
  return data;
}

// --- Avanço físico (RDO ponderado por serviço) ---

export interface ProgressSystemIdentity {
  projectSystemId?: string | null;
  equipment?: string | null;
  systemName?: string | null;
  diameter?: string | null;
  diameterUnit?: string | null;
}
export interface ProgressSystem extends ProgressSystemIdentity {
  systemType: PlannedSystemType | 'DIAS_TRABALHADOS';
  unit: PlannedMeasureUnit | 'PESSOA_DIA' | null;
  plannedQty: number | null;
  realizedQty: number | null;
  pct: number | null;
}

export interface ProgressService {
  serviceType: string;
  weight: number;
  executionPct: number | null;
  systems: ProgressSystem[];
  totals?: ProgressSystem[];
  // Realizado por equipamento, inclusive medições atribuídas por escopo/UG sem conciliação.
  equipmentTotals?: Array<ProgressSystem & { equipment: string }>;
}

export interface ProjectProgress {
  workedDays?: {
    plannedDays: number | null;
    plannedCollaborators: number | null;
    plannedPersonDays: number | null;
    realizedPersonDays: number;
    equivalentWorkedDays: number | null;
    rdoCount: number;
  };
  hasScope: boolean;
  progressPct: number | null;
  progressMethod?: ProgressMethod | GroupProgressMethod | null;
  services: ProgressService[];
  pendingMeasurements?: PendingSystemMeasurement[];
  scopeGroups?: Array<{ scopeName: string | null; services: ProgressService[] }>;
}

export interface PendingSystemMeasurement {
  serviceType: string; equipment: string; system: string; systemType: string;
  unit: string; diameter: string | null; diameterUnit: string | null; quantity: number;
  projectSystemId?: string | null;
  matchedSystem?: { id: string; equipment: string; name: string } | null;
  attributedScope?: { scopeName: string | null; equipment: string };
}

export type RequiredWeeklyProgressStatus = 'REQUIRED' | 'COMPLETED' | 'DUE_TODAY' | 'OVERDUE' | 'UNAVAILABLE';

export interface RequiredWeeklyProgressSystem extends ProgressSystemIdentity {
  systemType: PlannedSystemType | 'DIAS_TRABALHADOS';
  unit: PlannedMeasureUnit | 'PESSOA_DIA' | null;
  plannedQty: number | null;
  realizedQty: number | null;
  remainingQty: number | null;
  status: RequiredWeeklyProgressStatus;
  requiredQtyPerWeek: number | null;
}

export interface RequiredWeeklyProgress {
  status: RequiredWeeklyProgressStatus;
  remainingDays: number | null;
  remainingPctPoints: number | null;
  requiredPctPointsPerWeek: number | null;
  services: Array<{
    serviceType: string;
    executionPct: number | null;
    systems: RequiredWeeklyProgressSystem[];
    totals?: RequiredWeeklyProgressSystem[];
    equipmentTotals?: Array<RequiredWeeklyProgressSystem & { equipment: string }>;
  }>;
  scopeGroups?: Array<{ scopeName: string | null; services: RequiredWeeklyProgress['services'] }>;
}

// Avanço de um recorte do projeto (escopo e/ou equipamento do cliente).
export interface ProgressSlice {
  avancoPct: number | null;
  progressHistory: ProgressHistoryPoint[];
  dailyProgressHistory?: DailyProgressPoint[];
  requiredWeeklyProgress: RequiredWeeklyProgress;
}

// Filtros do avanço: `lookup["escopo|equipamento"]` ('' = todos) aponta para `slices`; null = igual
// ao projeto inteiro; ausente = combinação sem escopo medível.
export interface ProgressFilters {
  scopes: Array<{ key: string; name: string }>;
  equipments: Array<{ key: string; name: string }>;
  slices: ProgressSlice[];
  lookup: Record<string, number | null>;
}

export async function getProjectProgress(projectId: string, divisionKey?: string): Promise<ProjectProgress> {
  const { data } = await apiClient.get<ProjectProgress>(`/acompanhamento/comercial/projetos/${projectId}/avanco`, {
    params: divisionKey ? { division: divisionKey } : undefined
  });
  return data;
}

export type TubeCorrectionService = 'TESTE_PRESSAO' | 'LIMPEZA_QUIMICA' | 'FLUSHING';

export interface RealizedCorrectionRevision {
  revision: number;
  sourceQuantityM: number;
  quantityM: number | null;
  reason: string;
  reference: string | null;
  createdAt: string;
  createdByUserId: string | null;
}

export interface RealizedCorrectionRow {
  date: string;
  serviceType: TubeCorrectionService;
  sourceMeters: number;
  correctedMeters: number | null;
  effectiveMeters: number;
  sourceChanged: boolean;
  revision: number;
  reason: string | null;
  reference: string | null;
  createdAt: string | null;
  createdByUserId: string | null;
  history: RealizedCorrectionRevision[];
}

export interface RealizedCorrectionPayload {
  date: string;
  serviceType: TubeCorrectionService;
  quantityM: number | null;
  reason: string;
  reference?: string | null;
  expectedRevision: number;
  expectedSourceMeters: number;
}

export async function listRealizedCorrections(projectId: string): Promise<{ rows: RealizedCorrectionRow[] }> {
  const { data } = await apiClient.get<{ rows: RealizedCorrectionRow[] }>(`/acompanhamento/comercial/projetos/${projectId}/correcoes-realizado`);
  return data;
}

export async function saveRealizedCorrection(projectId: string, payload: RealizedCorrectionPayload): Promise<void> {
  await apiClient.put(`/acompanhamento/comercial/projetos/${projectId}/correcoes-realizado`, payload);
}

// --- Cards da aba Projetos ---

export type LastDayStatus = 'TRABALHADO' | 'PARADO' | 'SEM_RDO';
export type ProjectCardCategory = 'ANDAMENTO' | 'FUTURO' | 'ARQUIVADO';

export interface WorkedHoursProgress {
  normalWorkedHours: number;
  overtimeWorkedHours: number;
  totalWorkedHours: number;
  plannedNormalHours: number;
  plannedOvertimeHours: number;
  plannedTotalHours: number | null;
  normalPct: number | null;
  overtimePct: number | null;
  totalPct: number | null;
  roleCounts?: Array<{
    roleName: string;
    collaboratorCount: number;
    usedHours: number;
    pctOfPlannedTotal: number | null;
  }>;
}

export interface ProgressHistoryPoint {
  date: string;
  progressPct: number;
}

export interface DailyProgressPoint extends ProgressHistoryPoint {
  services?: Array<{
    serviceType: string;
    progressPct: number | null;
    quantities: Array<{ unit: string; realizedQty: number }>;
  }>;
}

export interface RentalTracking { startDate: string | null; endDate: string | null; plannedDays: number | null; elapsedDays: number | null; remainingDays: number | null; status: string }

export interface ProjectCard {
  rentalTracking?: RentalTracking | null;
  presentation?: ProjectPresentation;
  canViewProjectFinancials?: boolean;
  kind?: 'PROJECT';
  projectId: string;
  crmOpportunity?: { id: string; externalId: string; externalUrl: string | null } | null;
  crmOpportunities?: Array<{ id: string; externalId: string; externalUrl: string | null; scopeKind: string }>;
  awaitingCommercialBudget?: boolean;
  code: string;
  name: string;
  cardName?: string | null;
  clientName: string;
  clientCnpj?: string | null;
  archived: boolean;
  archivedInReports: boolean;
  archivedInAcompanhamento: boolean;
  reviewed: boolean;
  reviewedAt: string | null;
  reportArchivedAt: string | null;
  category: ProjectCardCategory;
  workedDays: number;
  elapsedDays?: number | null;
  businessDays?: number | null;
  stoppedDays?: number | null;
  totalDays: number | null;
  daysConsumedPct: number | null;
  workedHours: WorkedHoursProgress;
  progressPct: number | null;
  progressMethod?: ProgressMethod | null;
  progressWeight?: number | null;
  plannedCost: number | null;
  fullPlannedCost?: number | null;
  proposalPercentage?: number | null;
  originalPlannedCost?: number | null;
  additionalPlannedCost?: number | null;
  originalSalePrice?: number | null;
  additionalSalePrice?: number | null;
  budgetBreakdown?: BudgetBreakdown | null;
  invoicedRevenue?: number | null;
  invoiceCount?: number;
  presumedProfitTaxes?: PresumedProfitTaxEstimate | null;
  realizedCost: number;
  costConsumedPct: number | null;
  lastDay: { date: string | null; status: LastDayStatus };
  collaboratorsCount: number;
  collaboratorIds?: string[];
  startDate: string | null;
  expectedEndDate: string | null;
  laborCost: number | null; // custo de mão de obra COM adicional offshore (do ponto), somado ao realizado
  laborCostBase: number | null; // custo de mão de obra SEM offshore (comparação)
  laborHours: number | null; // jornada analítica do Ponto Mais apropriada ao projeto
  stockCost: number; // consumo líquido de produtos químicos/filtros via romaneio
  manualCost: number; // custos lançados manualmente no acompanhamento
  equipment: Array<{ code: string | null; name: string; days: number; since: string }>; // equipamentos (módulo Equipamentos) em obra
  alerts: ProjectAlert[];
}

export interface MissionGroupCard extends Omit<ProjectCard, 'kind' | 'projectId' | 'progressMethod'> {
  kind: 'GROUP';
  groupId: string;
  laborAllocationMode: MissionGroupLaborAllocationMode;
  primaryLaborProjectId: string | null;
  members: MissionGroupMemberSummary[];
  progressMethod?: GroupProgressMethod | null;
}

export type ProjectCardItem = ProjectCard | MissionGroupCard;

export interface CrmOpportunityCard {
  kind: 'OPPORTUNITY';
  category: 'FUTURO' | 'PAUSADA';
  id: string;
  externalId: string;
  name: string;
  clientName: string | null;
  clientCnpj: string | null;
  location: string | null;
  proposalCode: string | null;
  revision: number | null;
  estimatedValue: number | null;
  expectedCloseDate: string | null;
  expectedStartDate: string | null;
  externalUrl: string | null;
  sourceUpdatedAt: string;
  description?: string | null;
  commercialStatus: 'OPEN' | 'WON' | 'LOST' | 'DISCARDED' | 'CANCELLED' | 'POSTPONED';
  planningRequested: boolean;
  projectLinkStatus: 'NOT_REQUESTED' | 'PENDING_DATA' | 'PENDING_LINK' | 'LINKED' | 'NEEDS_REVIEW';
  scopeKind: 'PRIMARY' | 'ADDITIONAL' | 'UNCLASSIFIED';
  targetProject: { id: string; code: string } | null;
}

export interface ProjectStandbyHistoryEntry {
  date: string;
  /** Standby por conta do cliente (aparece no RDO). */
  standbyMinutes: number;
  /** Pausas por nossa conta (uso interno). Ausente em respostas antigas. */
  internalStandbyMinutes?: number;
  collaboratorCount: number | null;
  reason: string | null;
  internalReason?: string | null;
}

export interface ProjectStandbyHistory {
  project: {
    id: string;
    code: string;
    name: string;
  };
  entries: ProjectStandbyHistoryEntry[];
}

export interface ProjectManagementNote {
  id: string;
  projectId: string;
  content: string;
  author: { id: string | null; name: string };
  createdAt: string;
}

export async function getProjectCards(): Promise<Array<ProjectCardItem | CrmOpportunityCard>> {
  const { data } = await apiClient.get<Array<ProjectCardItem | CrmOpportunityCard>>('/acompanhamento/comercial/projetos-cards');
  return data;
}

export async function getProjectStandbyHistory(projectId: string): Promise<ProjectStandbyHistory> {
  const { data } = await apiClient.get<ProjectStandbyHistory>(`/acompanhamento/comercial/projetos/${encodeURIComponent(projectId)}/standby-historico`);
  return data;
}

export async function listProjectManagementNotes(projectId: string): Promise<ProjectManagementNote[]> {
  const { data } = await apiClient.get<ProjectManagementNote[]>(`/acompanhamento/comercial/projetos/${encodeURIComponent(projectId)}/notas-gestao`);
  return data;
}

export async function createProjectManagementNote(projectId: string, content: string): Promise<ProjectManagementNote> {
  const { data } = await apiClient.post<ProjectManagementNote>(`/acompanhamento/comercial/projetos/${encodeURIComponent(projectId)}/notas-gestao`, { content });
  return data;
}

export type CrmCommercialStatusCode = 'WON' | 'LOST' | 'DISCARDED' | 'REOPENED' | 'POSTPONED' | 'CANCELLED' | 'DELETED';

// Situação da venda no Prisma depois da criação do projeto (perdida, descartada, reaberta...).
export interface ProjectCrmCommercialStatus {
  status: CrmCommercialStatusCode;
  label: string;
  reason: string | null;
  changedAt: string | null;
  missionNumber: string | null;
  externalUrl: string | null;
  receivedAt: string | null;
  pendingReview: boolean;
  acknowledged: { at: string | null; by: string | null } | null;
}

export interface ProjectCrmCommercialStatusState {
  commercialStatus: ProjectCrmCommercialStatus | null;
  archived: boolean;
}

export async function getProjectCrmCommercialStatus(projectId: string) {
  const { data } = await apiClient.get<ProjectCrmCommercialStatusState>(`/acompanhamento/comercial/projetos/${encodeURIComponent(projectId)}/situacao-crm`);
  return data;
}

export async function acknowledgeProjectCrmCommercialStatus(projectId: string, status: Exclude<CrmCommercialStatusCode, 'WON'>) {
  const { data } = await apiClient.post<{ commercialStatus: ProjectCrmCommercialStatus | null }>(
    `/acompanhamento/comercial/projetos/${encodeURIComponent(projectId)}/situacao-crm/ciencia`, { status });
  return data;
}

export async function setProjectTrackingState(projectId: string, payload: { archived: boolean } | { reviewed: boolean }) {
  const { data } = await apiClient.patch(`/acompanhamento/comercial/projetos/${projectId}/acompanhamento-status`, payload);
  return data;
}

// --- Dashboard detalhado de um projeto ---

export type DayStatus = 'TRABALHADO' | 'STANDBY' | 'PARADO';

export interface ManualProjectCost {
  id: string;
  projectId: string;
  projectCode?: string | null;
  description: string;
  amount: number;
  costDate?: string | null;
  note?: string | null;
  createdAt?: string | null;
  createdBy?: { id: string; name: string } | null;
}

export interface ManualProjectCostPayload {
  description: string;
  amount: number;
  costDate?: string | null;
  note?: string | null;
}

export interface ProjectDetailCollaborator {
  collaboratorId?: string | null;
  name: string;
  role: string;
  /** Indica que a pessoa veio do planejamento do Efetivo, antes do primeiro RDO. */
  planned?: boolean;
  /** Jornada dos RDOs; em grupos, usa o maior lançamento por data para evitar duplicidade entre missões. */
  horas: number;
  /** Soma bruta das jornadas de todas as missões, inclusive quando elas se sobrepõem. */
  horasLancadas: number;
  /** Horas de custo do ponto e do Efetivo apropriadas ao projeto; podem repetir em execução compartilhada. */
  horasApropriadas: number | null;
  /** Parte das horas apropriadas registrada em dias marcados como viagem/deslocamento. */
  horasDeslocamento: number;
  /** Trilha diária das horas de custo que formam a apropriação deste projeto. */
  diasApropriados: Array<{
    data: string;
    horas: number;
    horasNormais: number;
    horasExtras: number;
    emViagem: boolean;
    /** Alocação do Efetivo sem relatório de atividade; não presume viagem. */
    semAtividade?: boolean;
    rdos: Array<{
      numero: number | null;
      projetoId: string | null;
      projetoCodigo: string | null;
    }>;
  }>;
  sobreposicaoHoras: number;
  horasRelatoriosPorData: Array<{
    data: string;
    horas: number;
    /** Estimativa pelo custo/hora do cargo vigente na data; somente para gestores. */
    custoEstimado?: number | null;
    /** Relatórios-fonte, preservados mesmo quando o grupo deduplica a jornada por data. */
    relatorios?: Array<{
      id: string;
      tipo: string;
      numero: number | null;
      projetoId: string;
      projetoCodigo: string | null;
      horas: number;
    }>;
  }>;
  custo: number | null;
  custoHora: number | null;
  /** Estimativa dos RDOs quando não há horas apropriadas pelo ponto. */
  custoEstimadoRdo: number | null;
  custoHoraEstimadoRdo: number | null;
  /** Parcela proporcional do custo apropriado correspondente às horas de deslocamento. */
  custoDeslocamento: number | null;
}

export interface ProjectInvoice {
  id: string;
  type: 'NFSE' | 'NFE' | 'ND';
  number: string;
  series: string | null;
  issuedAt: string;
  amount: number;
  customerName: string | null;
  customerCnpj: string | null;
  customerDiffers: boolean;
  receiptStatus: 'RECEIVED' | 'PARTIAL' | 'OVERDUE' | 'OPEN' | 'UNKNOWN';
  installmentCount: number;
  project: { id: string; code: string; name: string };
}

export interface ProjectInvoices {
  invoices: ProjectInvoice[];
  total: number;
  count: number;
  linkedProjectCount: number;
  projectCount: number;
  lastSyncedAt: string | null;
  syncStatus: 'READY' | 'WAITING' | 'UPDATING' | 'STALE' | 'ERROR';
}

export async function getProjectInvoices(projectId: string) {
  const { data } = await apiClient.get<ProjectInvoices>(`/acompanhamento/comercial/projetos/${projectId}/faturamentos`);
  return data;
}

export async function getMissionGroupInvoices(groupId: string) {
  const { data } = await apiClient.get<ProjectInvoices>(`/acompanhamento/comercial/grupos-missoes/${groupId}/faturamentos`);
  return data;
}

export interface ProjectDetail {
  rentalTracking?: RentalTracking | null;
  presentation?: ProjectPresentation;
  proposalPercentage?: number | null;
  fullPlannedDays?: number | null;
  fullWorkedDays?: number | null;
  canViewProjectFinancials?: boolean;
  group?: {
    id: string;
    name: string;
    laborAllocationMode: MissionGroupLaborAllocationMode;
    primaryLaborProjectId: string | null;
    members: MissionGroupMemberSummary[];
  };
  header: {
    code: string;
    name: string;
    clientName: string;
    clientCnpj?: string | null;
    proposalCode: string | null;
    lastRdoDate: string | null;
    segment: string | null;
  };
  alerts: ProjectAlert[];
  avancoMethod?: ProgressMethod | GroupProgressMethod | null;
  diasCorridos: {
    elapsed: number | null;
    planned: number | null;
    pct: number | null;
  };
  businessDays?: number | null;
  stoppedDays?: number | null;
  rdoSignatures?: {
    signed: number;
    total: number;
  };
  diasTrabalhados: {
    worked: number;
    planned: number | null;
    pct: number | null;
    /**
     * Origem dos dias de trabalho previstos. PROPOSAL: proposta do Access (`n_dias_trabalhados`);
     * DIVISION: cronograma da divisão; CALENDAR_DAYS: sem previsão própria, repete os dias corridos
     * (o Precifica não envia o total por projeto); MIXED: grupo com fontes diferentes.
     */
    plannedSource?: 'PROPOSAL' | 'DIVISION' | 'CALENDAR_DAYS' | 'MIXED' | null;
  };
  consumo: {
    gasto: number;
    omie: number;
    pago: number;
    previstoPagar: number;
    estoque: number;
    manual: number;
    previsto: number | null;
    previstoIntegral?: number | null;
    percentualPrevisto?: number | null;
    previstoOriginal?: number | null;
    previstoAdicional?: number | null;
    pct: number | null;
  };
  faturamento: {
    previstoIntegral?: string | number | null;
    previsto: string | number | null;
    previstoOriginal?: string | number | null;
    previstoAdicional?: string | number | null;
    realizado?: string | number | null;
    notas?: number;
  };
  budgetBreakdown?: BudgetBreakdown | null;
  maoDeObra: {
    custo: number | null;
    custoBase: number | null;
    horas: number | null;
    periodStart: string | null;
    periodEnd: string | null;
  };
  presumedProfitTaxes?: PresumedProfitTaxEstimate | null;
  workedHours: WorkedHoursProgress;
  maioresGastos: Array<{ categoria: string; total: number }>;
  manualCosts?: ManualProjectCost[];
  avancoPct: number | null;
  progressBreakdown?: ProjectProgress | null;
  progressReadMode?: ProjectProgressReadMode;
  progressRevision?: string;
  progressHistory?: ProgressHistoryPoint[];
  dailyProgressHistory?: DailyProgressPoint[];
  requiredWeeklyProgress?: RequiredWeeklyProgress;
  progressFilters?: ProgressFilters | null;
  /** Standby por conta do cliente. */
  standby: { count: number; minutes: number };
  /** Pausas por nossa conta (falha de equipamento, acidente...), só controle interno. */
  internalStandby?: { count: number; minutes: number };
  ultimosDias: Array<{
    date: string;
    status: DayStatus;
    workedMinutes: number;
    standbyMinutes: number;
    internalStandbyMinutes?: number;
  }>;
  overtimeMinutes: number;
  colaboradores: ProjectDetailCollaborator[];
  equipamentos: Array<{ code: string | null; name: string; days: number; since: string }>;
  plannedScope?: PlannedScope;
  division?: TrackingDivision | null;
  footer: {
    mobilizationDate: string | null;
    startDate: string | null;
    expectedEndDate: string | null;
    projectedEndByPace: string | null;
  };
}

export type ProjectProgressReadMode = 'current' | 'history' | 'full';
export type ProjectDetailProgress = Pick<ProjectDetail,
  'avancoPct' | 'avancoMethod' | 'progressBreakdown' | 'progressReadMode' | 'progressRevision'
  | 'progressHistory' | 'dailyProgressHistory' | 'requiredWeeklyProgress' | 'progressFilters'>;

export async function getProjectDetailProgress(projectId: string, divisionKey: string, progress: ProjectProgressReadMode): Promise<ProjectDetailProgress> {
  return (await apiClient.get<ProjectDetailProgress>(`/acompanhamento/comercial/projetos/${projectId}/detalhe`, {
    params: { ...(divisionKey ? { division: divisionKey } : {}), progress, fields: 'progress' }
  })).data;
}

export async function getMissionGroupDetailProgress(groupId: string, progress: ProjectProgressReadMode): Promise<ProjectDetailProgress> {
  return (await apiClient.get<ProjectDetailProgress>(`/acompanhamento/comercial/grupos-missoes/${groupId}/detalhe`, {
    params: { progress, fields: 'progress' }
  })).data;
}

export interface ProjectCostHistory {
  points: Array<{ date: string; weekCost: number; cumulativeCost: number }>;
  undatedCost: number;
}

export async function getProjectCostHistory(projectId: string, divisionKey: string): Promise<ProjectCostHistory> {
  return (await apiClient.get<ProjectCostHistory>(`/acompanhamento/comercial/projetos/${projectId}/detalhe`, {
    params: { ...(divisionKey ? { division: divisionKey } : {}), fields: 'cost-history' }
  })).data;
}

export async function getMissionGroupCostHistory(groupId: string): Promise<ProjectCostHistory> {
  return (await apiClient.get<ProjectCostHistory>(`/acompanhamento/comercial/grupos-missoes/${groupId}/detalhe`, {
    params: { fields: 'cost-history' }
  })).data;
}

/** Título de contas a pagar do Omie que compõe o custo do projeto. */
export interface ProjectOmieCostEntry {
  id: string;
  projectId: string | null;
  projectCode: string | null;
  supplierCode: string | null;
  supplierName: string;
  supplierLegalName: string | null;
  supplierCnpj: string | null;
  /** false quando o nome do fornecedor ainda não foi sincronizado do Omie. */
  supplierNamed: boolean;
  category: string;
  document: string | null;
  fiscalDocument: string | null;
  installment: string | null;
  issueDate: string | null;
  dueDate: string | null;
  status: string | null;
  paid: boolean;
  amount: number;
}

/** Movimento de estoque (químicos/filtros) que compõe o custo; devolução vem negativa. */
export interface ProjectStockCostEntry {
  id: string;
  projectId: string;
  projectCode: string | null;
  date: string | null;
  category: string;
  itemCode: string | null;
  itemName: string | null;
  unitLabel: string | null;
  reason: 'USO_EM_PROJETO' | 'DEVOLUCAO_OBRA' | 'ESTORNO';
  quantity: number;
  unitCost: number;
  amount: number;
  supplier: string | null;
  nfNumber: string | null;
}

export interface ProjectCostEntries {
  total: number;
  omie: { total: number; paid: number; pending: number; entries: ProjectOmieCostEntry[] };
  stock: { total: number; entries: ProjectStockCostEntry[] };
  manual: { total: number; entries: ManualProjectCost[] };
}

export async function getProjectCostEntries(projectId: string, divisionKey: string): Promise<ProjectCostEntries> {
  return (await apiClient.get<ProjectCostEntries>(`/acompanhamento/comercial/projetos/${projectId}/detalhe`, {
    params: { ...(divisionKey ? { division: divisionKey } : {}), fields: 'cost-entries' }
  })).data;
}

export async function getMissionGroupCostEntries(groupId: string): Promise<ProjectCostEntries> {
  return (await apiClient.get<ProjectCostEntries>(`/acompanhamento/comercial/grupos-missoes/${groupId}/detalhe`, {
    params: { fields: 'cost-entries' }
  })).data;
}

export async function getProjectDetail(projectId: string, divisionKey?: string, progress?: ProjectProgressReadMode): Promise<ProjectDetail> {
  const { data } = await apiClient.get<ProjectDetail>(`/acompanhamento/comercial/projetos/${projectId}/detalhe`, {
    params: { ...(divisionKey ? { division: divisionKey } : {}), ...(progress ? { progress } : {}) }
  });
  return data;
}

export interface TrackingDivision {
  key: string;
  label?: string;
  startDate: string;
  endDate: string | null;
  mobilizationDate?: string | null;
  plannedCost: number | null;
  plannedRevenue: number | null;
  plannedHours: number | null;
  plannedDays: number | null;
  manualProgressPct?: number | null;
  forceManualProgress?: boolean;
}

export type TrackingDivisionInput = TrackingDivision;

export interface TrackingDivisionCandidate {
  key: string;
  kind: 'SCOPE' | 'EQUIPMENT' | 'DATE';
  scopeName: string | null;
  equipmentKey?: string;
  systemCount?: number;
  label: string;
  equipments?: TrackingDivisionCandidate[];
}

export interface TrackingDivisionsResponse {
  candidates: TrackingDivisionCandidate[];
  divisions: TrackingDivision[];
}

export async function getTrackingDivisions(projectId: string): Promise<TrackingDivisionsResponse> {
  const { data } = await apiClient.get<TrackingDivisionsResponse>(`/acompanhamento/comercial/projetos/${projectId}/divisoes`);
  return data;
}

export async function saveTrackingDivisions(projectId: string, divisions: TrackingDivisionInput[]): Promise<TrackingDivisionsResponse> {
  const { data } = await apiClient.put<TrackingDivisionsResponse>(`/acompanhamento/comercial/projetos/${projectId}/divisoes`, { divisions });
  return data;
}

export async function saveTrackingDivision(projectId: string, division: TrackingDivisionInput): Promise<TrackingDivisionsResponse> {
  const { data } = await apiClient.patch<TrackingDivisionsResponse>(`/acompanhamento/comercial/projetos/${projectId}/divisoes`, { division });
  return data;
}

export async function getMissionGroupDetail(groupId: string, progress?: ProjectProgressReadMode): Promise<ProjectDetail> {
  const { data } = await apiClient.get<ProjectDetail>(`/acompanhamento/comercial/grupos-missoes/${groupId}/detalhe`, {
    params: progress ? { progress } : undefined
  });
  return data;
}

export interface ProjectRomaneio {
  id: string;
  type: 'OUTBOUND' | 'INBOUND';
  romaneioDate: string;
  vehiclePlate: string;
  project: { id: string; code: string; name: string | null };
  items: Array<{
    id: string;
    itemCode: string | null;
    itemName: string;
    categoryName: string;
    quantity: string | number;
    unitLabel: string;
    isCustom: boolean;
    isExtra: boolean;
  }>;
}

export interface ProjectRomaneiosResponse {
  romaneios: ProjectRomaneio[];
}

export async function getProjectRomaneios(projectId: string): Promise<ProjectRomaneiosResponse> {
  const { data } = await apiClient.get<ProjectRomaneiosResponse>(`/acompanhamento/comercial/projetos/${projectId}/romaneios`);
  return data;
}

export async function getMissionGroupRomaneios(groupId: string): Promise<ProjectRomaneiosResponse> {
  const { data } = await apiClient.get<ProjectRomaneiosResponse>(`/acompanhamento/comercial/grupos-missoes/${groupId}/romaneios`);
  return data;
}

export async function createManualProjectCost(projectId: string, payload: ManualProjectCostPayload): Promise<ManualProjectCost> {
  const { data } = await apiClient.post<ManualProjectCost>(`/acompanhamento/comercial/projetos/${projectId}/custos-manuais`, payload);
  return data;
}

export async function deleteManualProjectCost(projectId: string, costId: string): Promise<{ ok: true; id: string }> {
  const { data } = await apiClient.delete<{ ok: true; id: string }>(`/acompanhamento/comercial/projetos/${projectId}/custos-manuais/${costId}`);
  return data;
}

export async function queryCommercialAppAdditional(projectId: string, proposalCode: string, revisionNumber: number) {
  const { data } = await apiClient.post(`/acompanhamento/comercial/projetos/${projectId}/comercialapp/consultar-adicional`,
    { proposalCode, revisionNumber });
  return data;
}
export async function removeCommercialAppAdditional(projectId: string, proposalCode: string, expectedSelectionVersion: number, reason: string) {
  const { data } = await apiClient.post(`/acompanhamento/comercial/projetos/${projectId}/comercialapp/remover-adicional`,
    { proposalCode, expectedSelectionVersion, reason });
  return data;
}
export async function downloadCommercialAppDocument(projectId: string, proposalId: string, documentId: string) {
  const { data } = await apiClient.get<Blob>(`/acompanhamento/comercial/projetos/${projectId}/comercialapp/documentos`,
    { params: { proposalId, documentId }, responseType: 'blob' });
  return data;
}

/** Propostas do projeto e os PDFs que o FiltroAPP já tem (ComercialAPP/Precifica, PrismaCRM, anexos e Access). */
export interface ProjectProposalsResponse {
  projectId: string;
  proposalCode: string | null;
  commercialApp: Array<{
    externalId: string;
    proposalCode: string;
    revisionNumber: number;
    kind: 'MAIN' | 'ADDITIONAL';
    parentProposalCode: string | null;
    title: string;
    salePrice: number | null;
    selected: boolean;
    approvedAt: string | null;
    receivedAt: string;
    documents: Array<{ id: string; kind: 'COMMERCIAL' | 'TECHNICAL' | 'OTHER'; fileName: string; available: boolean }>;
  }>;
  documents: Array<{
    documentId: string;
    versionId: string;
    type: 'COMMERCIAL' | 'TECHNICAL';
    title: string;
    source: 'MANUAL' | 'CRM' | 'SYSTEM';
    fileName: string | null;
    versionLabel: string | null;
    createdAt: string;
    file: { mimeType: string | null } | null;
    externalUrl: string | null;
  }>;
  access: Array<{ proposalCode: string; revisionNumber: number; kind: 'MAIN' | 'ADDITIONAL'; salePrice: number | null; proposalDate: string | null }>;
}

export async function getProjectProposals(projectId: string) {
  return (await apiClient.get<ProjectProposalsResponse>(`/acompanhamento/comercial/projetos/${projectId}/propostas`)).data;
}

export async function downloadProjectProposalDocument(projectId: string, documentId: string, versionId: string) {
  const { data } = await apiClient.get<Blob>(
    `/acompanhamento/comercial/projetos/${projectId}/propostas/documentos/${documentId}/versoes/${versionId}/arquivo`,
    { responseType: 'blob' });
  return data;
}

/** Propostas na pasta do projeto no SharePoint (pasta informada pelo PrismaCRM). */
export interface ProjectSharePointProposals {
  status: 'NOT_CONFIGURED' | 'NO_FOLDER' | 'OK' | 'UNAVAILABLE';
  message?: string;
  folders: Array<{ webUrl: string | null; source: 'mission' | 'opportunity' }>;
  files: Array<{
    key: string;
    name: string;
    path: string;
    revision: number;
    latest: boolean;
    pdf: boolean;
    size: number | null;
    modifiedAt: string | null;
    webUrl: string | null;
    source: 'mission' | 'opportunity';
  }>;
}

export async function getProjectSharePointProposals(projectId: string) {
  return (await apiClient.get<ProjectSharePointProposals>(`/acompanhamento/comercial/projetos/${projectId}/propostas/sharepoint`)).data;
}

export async function downloadProjectSharePointProposal(projectId: string, fileKey: string) {
  const { data } = await apiClient.get<Blob>(
    `/acompanhamento/comercial/projetos/${projectId}/propostas/sharepoint/arquivos/${fileKey}`,
    { responseType: 'blob', timeout: 90_000 });
  return data;
}

export async function resolveCommercialAppAdditionalScope(projectId: string, proposalCode: string,
  expectedSelectionVersion: number, choice: 'MANUAL' | 'COMMERCIAL', reason: string) {
  const { data } = await apiClient.post(`/acompanhamento/comercial/projetos/${projectId}/comercialapp/resolver-escopo`,
    { proposalCode, expectedSelectionVersion, choice, reason });
  return data;
}
