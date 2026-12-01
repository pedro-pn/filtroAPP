import { apiClient, rdoApiPath } from './client';
import type { StandbyAnalysisPause, StandbyAnalysisRequest } from '../utils/standbySuggestion';

export interface StandbyAnalysisConfig {
  disponivel: boolean;
}

export async function fetchStandbyAnalysisConfig() {
  const { data } = await apiClient.get<StandbyAnalysisConfig>(rdoApiPath('/standby-analise/config'));
  return data;
}

/** Pausas extraídas pelo GPT das anotações do RDO. As contas de tempo ficam no frontend. */
export async function analyzeStandby(request: StandbyAnalysisRequest, signal?: AbortSignal) {
  const { data } = await apiClient.post<{ pausas: StandbyAnalysisPause[] }>(rdoApiPath('/standby-analise'), request, { signal });
  return Array.isArray(data?.pausas) ? data.pausas : [];
}
