import { apiClient, rdoApiPath } from './client';
import type { EquipmentOption, RdoEquipmentCategory } from '../utils/rdoEquipmentCategories';
import type { InhibitionOptions } from './inhibitionOptions';
import type { SurveyListItem, SurveyQuestion } from './surveys';
import type { ClientSegment, Collaborator, CollaboratorIdentity, Equipment, Manometer, ParticleCounter, Project, ReportDraft, ReportType, Unit } from '../types/domain';

export interface NewReportBootstrap {
  projects: Project[];
  collaborators: CollaboratorIdentity[];
  units: Unit[];
  manometers: Manometer[];
  counters: ParticleCounter[];
  equipments: EquipmentOption[];
  romaneioEquipmentByProject?: Record<string, string[]>;
  rdoSlotMap: Record<string, string[]>;
  rdoSecondarySlotMap?: Record<string, string[]>;
  rdoEquipmentCategories?: RdoEquipmentCategory[];
  inhibitionOptions: InhibitionOptions;
  drafts: ReportDraft[];
}

export interface ReportDetailSequenceReport {
  id: string;
  projectId: string;
  reportType: ReportType;
  sequenceNumber?: number | null;
}

export interface ReportDetailBootstrap extends NewReportBootstrap {
  equipment: Equipment[];
  sequenceReports: ReportDetailSequenceReport[];
}

export interface GestorBootstrap {
  activeProjects: Project[];
  archivedProjects: Project[];
  collaborators: Collaborator[];
  surveys: SurveyListItem[];
  projectSegments: ClientSegment[];
  surveyQuestions: SurveyQuestion[];
}

export type GestorBootstrapSection = 'projetos' | 'arquivados' | 'equipe' | 'usuarios' | 'nps' | 'relatorios';

export async function getNewReportBootstrap() {
  const response = await apiClient.get<NewReportBootstrap>(rdoApiPath('/bootstrap/new-report'));
  return response.data;
}

export async function getReportDetailBootstrap(reportId: string) {
  const response = await apiClient.get<ReportDetailBootstrap>(rdoApiPath(`/bootstrap/report-detail/${reportId}`));
  return response.data;
}

export async function getGestorBootstrap(section?: GestorBootstrapSection) {
  const response = await apiClient.get<GestorBootstrap>(rdoApiPath('/bootstrap/gestor'), { params: section ? { section } : undefined });
  return response.data;
}
