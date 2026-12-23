import { apiClient, rdoApiPath } from './client';
import type { ReportAuditLog, ReportPayload, ReportServiceClosure, ReportStatus, ReportSummary, ReportType, ServiceOnlyReportPayload } from '../types/domain';

export interface ReportFilters {
  status?: string;
  statuses?: string[];
  projectId?: string;
  reportDateFrom?: string;
  createdBy?: string;
  createdByUserId?: string;
  mine?: boolean;
  reportType?: ReportType | string;
  summary?: boolean;
  projectActive?: boolean;
  search?: string;
  reviewQueue?: boolean;
  reportSort?: 'asc' | 'desc';
  projectSort?: 'asc' | 'desc';
}

export interface ReportPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ReportGroupTotal {
  projectId: string;
  reportType: ReportType | string;
  total: number;
}

export interface ClientReportTypeTab {
  projectId: string;
  reportType: ReportType | string;
  available: boolean;
}

export async function listClientReportTypeTabs() {
  return (await apiClient.get<ClientReportTypeTab[]>(rdoApiPath('/reports/client-tabs'))).data;
}

export interface OfficialMissionContext {
  missionId: string;
  missionVersion: number;
  planRevision: number;
  calendarRevision: number;
  projectId: string;
  needsReplanning: boolean;
  replanningReason?: string | null;
  dates: { mobilizationDate: string; executionStartDate: string; executionEndDate: string; returnDate: string | null };
  collaborators: Array<{ id: string; name: string; jobRole: { id: string; name: string; isActive: boolean } }>;
}

export interface WorkforceAvailabilityConflict {
  code: 'ABSENCE' | 'MISSION' | 'WORK_DURING_ABSENCE' | 'WORK_ON_HOLIDAY';
  collaboratorId: string;
  sourceId: string;
  startDate: string;
  endDate: string;
  policy: 'BLOCK' | 'REQUIRE_JUSTIFICATION' | 'WARN';
}

export async function getReportPlanningContext(projectId: string, date: string) {
  return (await apiClient.get<OfficialMissionContext | null>(rdoApiPath('/reports/planning-context'), {
    params: { projectId, date }
  })).data;
}

export interface ReportCollaboratorPrefill {
  collaboratorIds: string[];
  nightCollaboratorIds: string[];
}

export async function getReportCollaboratorPrefill(projectId: string, date: string) {
  return (await apiClient.get<ReportCollaboratorPrefill | null>(rdoApiPath('/reports/collaborator-prefill'), {
    params: { projectId, date }
  })).data;
}

export async function checkReportWorkforceAvailability(collaboratorIds: string[], date: string) {
  return (await apiClient.post<{
    calendarRevision: number;
    holidays: Array<{ id?: string; date: string; name?: string }>;
    conflicts: WorkforceAvailabilityConflict[];
  }>('/workforce/availability/check', {
    collaboratorIds, startDate: date, endDate: date, context: 'ACTUAL_REPORT'
  })).data;
}

export interface PaginatedReports {
  items: ReportSummary[];
  pagination: ReportPagination;
  groups?: ReportGroupTotal[];
  meta?: {
    projectTotal?: number;
  };
}

export interface ReportPageFilters extends ReportFilters {
  page?: number;
  pageSize?: number;
  summary?: boolean;
}

export async function listReports(filters?: ReportFilters, signal?: AbortSignal) {
  const params = {
    ...(filters ?? {}),
    ...(filters?.statuses?.length ? { statuses: filters.statuses.join(',') } : {}),
    ...(filters?.mine !== undefined ? { mine: String(filters.mine) } : {}),
    ...(filters?.summary !== undefined ? { summary: String(filters.summary) } : {}),
    ...(filters?.projectActive !== undefined ? { projectActive: String(filters.projectActive) } : {}),
    ...(filters?.reviewQueue !== undefined ? { reviewQueue: String(filters.reviewQueue) } : {})
  };
  const response = await apiClient.get<ReportSummary[]>(rdoApiPath('/reports'), {
    params,
    signal
  });
  return response.data;
}

export async function getReport(id: string) {
  const response = await apiClient.get<ReportSummary>(rdoApiPath(`/reports/${id}`));
  return response.data;
}

export async function createReport(payload: ReportPayload) {
  const response = await apiClient.post<ReportSummary>(rdoApiPath('/reports'), payload);
  return response.data;
}

export async function listReportsPage(filters?: ReportPageFilters, signal?: AbortSignal) {
  const params = {
    ...(filters ?? {}),
    ...(filters?.statuses?.length ? { statuses: filters.statuses.join(',') } : {}),
    ...(filters?.mine !== undefined ? { mine: String(filters.mine) } : {}),
    ...(filters?.summary !== undefined ? { summary: String(filters.summary) } : {}),
    ...(filters?.projectActive !== undefined ? { projectActive: String(filters.projectActive) } : {}),
    ...(filters?.reviewQueue !== undefined ? { reviewQueue: String(filters.reviewQueue) } : {})
  };
  const response = await apiClient.get<PaginatedReports>(rdoApiPath('/reports'), {
    params,
    signal
  });
  return response.data;
}

export type ReportCountQuery = Pick<
  ReportFilters,
  'status' | 'statuses' | 'projectId' | 'createdByUserId' | 'mine' | 'reportType' | 'projectActive' | 'reviewQueue'
>;

// Serializa um filtro de contagem no mesmo formato (strings) que `GET /reports` recebe, para que
// o backend reaproveite exatamente a mesma construção de `where` da listagem.
function serializeCountQuery(query: ReportCountQuery) {
  return {
    ...(query.status !== undefined ? { status: query.status } : {}),
    ...(query.statuses?.length ? { statuses: query.statuses.join(',') } : {}),
    ...(query.projectId !== undefined ? { projectId: query.projectId } : {}),
    ...(query.createdByUserId !== undefined ? { createdByUserId: query.createdByUserId } : {}),
    ...(query.reportType !== undefined ? { reportType: query.reportType } : {}),
    ...(query.mine !== undefined ? { mine: String(query.mine) } : {}),
    ...(query.projectActive !== undefined ? { projectActive: String(query.projectActive) } : {}),
    ...(query.reviewQueue !== undefined ? { reviewQueue: String(query.reviewQueue) } : {})
  };
}

// P7 — um único round-trip para os totais de badges. Devolve os totais na mesma ordem das queries.
export async function fetchReportCounts(queries: ReportCountQuery[]) {
  const response = await apiClient.post<{ totals: number[] }>(rdoApiPath('/reports/counts'), {
    queries: queries.map(serializeCountQuery)
  });
  return response.data.totals;
}

export async function createServiceOnlyReports(payload: ServiceOnlyReportPayload) {
  const response = await apiClient.post<ReportSummary[]>(rdoApiPath('/reports/service-only'), payload);
  return response.data;
}

export type ManualReportSignatureMode = 'APPROVED' | 'SIGNED' | 'REQUIRES_SIGNATURE';

export interface ManualReportOperationalData {
  reportDate?: string;
  arrivalTime?: string;
  departureTime?: string;
  lunchBreak?: string;
  collaboratorIds?: string[];
  noturno?: {
    enabled?: boolean;
    inicio?: string;
    termino?: string;
    intervalo?: string;
    collaboratorIds?: string[];
  };
  standby?: {
    enabled?: boolean;
    total?: string;
    motivo?: string;
  };
}

export interface ManualReportUploadPayload {
  projectId: string;
  reportType: ReportType;
  sequenceNumber?: number | null;
  reportDate: string;
  fileName?: string;
  serviceEquipment?: string;
  serviceSystem?: string;
  pdfDataUrl: string;
  signatureMode: ManualReportSignatureMode;
  operationalData?: ManualReportOperationalData;
}

export interface ManualReportPdfReplacePayload {
  projectId?: string;
  fileName?: string;
  serviceEquipment?: string;
  serviceSystem?: string;
  pdfDataUrl?: string;
  signatureMode?: ManualReportSignatureMode;
}

export interface ManualReportPdfExtraction {
  fields: Partial<{
    arrivalTime: string;
    departureTime: string;
    lunchBreak: string;
    noturno: boolean;
    noturnoStart: string;
    noturnoEnd: string;
    noturnoInterval: string;
    standby: boolean;
    standbyDuration: string;
    standbyMotivo: string;
  }>;
  source: 'text' | 'ocr';
  warnings: string[];
}

// Upload manual: o PDF vai como arquivo (parte `pdf`) e os demais campos como
// JSON (parte `payload`) em multipart/form-data, sem base64 no corpo (spec 042,
// D3). As telas continuam guardando o PDF como data URL; a conversão é só aqui.
export function pdfDataUrlToBlob(pdfDataUrl: string): Blob {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(pdfDataUrl);
  if (!match) throw new Error('PDF inválido.');
  const binary = match[2] ? atob(match[3].replace(/\s/g, '')) : decodeURIComponent(match[3]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: match[1] || 'application/pdf' });
}

export function manualReportFormData(payload: Record<string, unknown>, pdfDataUrl?: string, fileName?: string): FormData {
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  if (pdfDataUrl) form.append('pdf', pdfDataUrlToBlob(pdfDataUrl), fileName || 'relatorio.pdf');
  return form;
}

export async function extractManualReportPdf(pdfDataUrl: string): Promise<ManualReportPdfExtraction> {
  const response = await apiClient.post<ManualReportPdfExtraction>(rdoApiPath('/reports/manual-extract'), manualReportFormData({}, pdfDataUrl));
  return response.data;
}

export async function uploadManualReport(payload: ManualReportUploadPayload) {
  const { pdfDataUrl, ...fields } = payload;
  const response = await apiClient.post<ReportSummary>(rdoApiPath('/reports/manual-upload'), manualReportFormData(fields, pdfDataUrl, payload.fileName));
  return response.data;
}

export async function updateManualReportData(id: string, payload: ManualReportOperationalData) {
  const response = await apiClient.put<ReportSummary>(rdoApiPath(`/reports/${id}/manual-data`), payload);
  return response.data;
}

export async function replaceManualReportPdf(id: string, payload: ManualReportPdfReplacePayload) {
  const { pdfDataUrl, ...fields } = payload;
  const response = await apiClient.put<ReportSummary>(rdoApiPath(`/reports/${id}/manual-pdf`), manualReportFormData(fields, pdfDataUrl, payload.fileName));
  return response.data;
}

export async function setServiceReportClientRelease(id: string, release: boolean) {
  const response = await apiClient.patch<ReportSummary>(rdoApiPath(`/reports/${id}/client-release`), { release });
  return response.data;
}

export async function uploadPhysicalSignedReport(id: string, payload: { fileName: string; pdfDataUrl: string }) {
  const response = await apiClient.post<{ report: ReportSummary; releasedServiceReports: ReleasedServiceReportNotification[] }>(
    rdoApiPath(`/reports/${id}/physical-signature`), payload
  );
  return response.data;
}

export async function updateReport(id: string, payload: Omit<ReportPayload, 'createdByUserId' | 'status'>) {
  const response = await apiClient.put<ReportSummary>(rdoApiPath(`/reports/${id}`), payload);
  return response.data;
}

export async function updateReportStatus(id: string, payload: { status: ReportStatus; reviewNotes?: string | null; acceptOvertime?: boolean }) {
  const response = await apiClient.patch<ReportSummary>(rdoApiPath(`/reports/${id}/status`), payload);
  return response.data;
}

export async function updateReportSequence(id: string, payload: { sequenceNumber: number }) {
  const response = await apiClient.patch<ReportSummary>(rdoApiPath(`/reports/${id}/sequence`), payload);
  return response.data;
}

export interface ReleasedServiceReportNotification {
  id: string;
  projectId: string;
  reportType: ReportType;
  sequenceNumber?: number | null;
  reportDate?: string | null;
  project?: {
    id?: string;
    code?: string | null;
    name?: string | null;
  } | null;
}

export interface RequestReportSignatureResponse {
  ok: boolean;
  signed?: boolean;
  completed?: boolean;
  report: ReportSummary;
  releasedServiceReports?: ReleasedServiceReportNotification[];
}

export async function requestReportSignature(
  id: string,
  payload: {
    comment?: string | null;
    signerName: string;
    signatureImageDataUrl: string;
    privacyNoticeAccepted: true;
    privacyNoticeVersion: string;
  }
) {
  const response = await apiClient.post<RequestReportSignatureResponse>(
    rdoApiPath(`/reports/${id}/request-signature`),
    payload
  );
  return response.data;
}

export async function getReportAudit(id: string) {
  const response = await apiClient.get<ReportAuditLog[]>(rdoApiPath(`/reports/${id}/audit`));
  return response.data;
}

export async function createClientReportReview(
  id: string,
  payload: { action: 'APPROVED' | 'REJECTED'; comment?: string | null }
) {
  const response = await apiClient.post<ReportSummary>(rdoApiPath(`/reports/${id}/client-review`), payload);
  return response.data;
}

export async function downloadReportsBatch(ids: string[], format: 'pdf' | 'docx') {
  const response = await apiClient.post<Blob>(
    rdoApiPath('/reports/batch-download'),
    { ids, format },
    { responseType: 'blob' }
  );
  return response.data;
}

export async function regenerateReport(id: string) {
  return (await apiClient.post<{ id: string; warning?: string }>(rdoApiPath(`/reports/${id}/regenerate`))).data;
}

export async function downloadReportPdf(id: string) {
  const response = await apiClient.get<Blob>(rdoApiPath(`/reports/${id}/pdf`), {
    params: { _ts: Date.now() },
    responseType: 'blob'
  });
  return response.data;
}

export async function downloadReportDocx(id: string) {
  const response = await apiClient.get<Blob>(rdoApiPath(`/reports/${id}/docx`), {
    params: { _ts: Date.now() },
    responseType: 'blob'
  });
  return response.data;
}

export async function deleteReport(id: string): Promise<void> {
  await apiClient.delete(rdoApiPath(`/reports/${id}`));
}

export async function deleteReportService(reportId: string, serviceId: string) {
  const response = await apiClient.delete<ReportSummary>(rdoApiPath(`/reports/${reportId}/services/${serviceId}`));
  return response.data;
}

export async function closePendingReportService(reportId: string, serviceId: string, reason: string) {
  const response = await apiClient.post<ReportServiceClosure>(rdoApiPath(`/reports/${reportId}/services/${serviceId}/closure`), { reason });
  return response.data;
}
