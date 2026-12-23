import { useEffect, useRef } from 'react';

import type { CollaboratorIdentity, ReportSummary } from '../types/domain';
import { reportNightCollaboratorIds, resolveRdoNightPrefill, type RdoLastReportStatus } from '../utils/rdoPlanningPrefill';
import { useRdoPlanningPrefill } from './useRdoPlanningPrefill';
import { useReportWorkforcePlanning } from './useReportWorkforcePlanning';

export function useReportWorkforcePrefill({
  projectId,
  reportDate,
  collaboratorIds,
  effectiveServiceOnly,
  historicalLastReport,
  historyLoaded,
  collaborators,
  noturno,
  nightCollaboratorIds,
  setCollaborators,
  setNightCollaborators
}: {
  projectId: string | null;
  reportDate: string;
  collaboratorIds: string[];
  effectiveServiceOnly: boolean;
  historicalLastReport: ReportSummary | null;
  historyLoaded: boolean;
  collaborators: CollaboratorIdentity[];
  noturno: boolean;
  nightCollaboratorIds: string[];
  setCollaborators: (ids: string[]) => void;
  setNightCollaborators: (ids: string[]) => void;
}) {
  const workforce = useReportWorkforcePlanning({
    projectId,
    reportDate,
    collaboratorIds,
    enabled: !effectiveServiceOnly
  });
  const historyStatus: RdoLastReportStatus = historyLoaded
    ? (historicalLastReport ? 'FOUND' : 'EMPTY')
    : 'PENDING';
  const lastReportStatus: RdoLastReportStatus = (
    effectiveServiceOnly || workforce.lastReportPrefillStatus === 'ERROR'
  )
    ? historyStatus
    : workforce.lastReportPrefillStatus;
  // O servidor confere o desligamento pela data do relatório. No histórico local só dá
  // para saber quem está ativo hoje.
  const activeIds = new Set(collaborators.filter(item => item.isActive).map(item => item.id));
  const serverPrefill = workforce.lastReportPrefillStatus === 'FOUND' ? workforce.lastReportPrefill : null;
  const lastReportCollaboratorIds = serverPrefill
    ? serverPrefill.collaboratorIds
    : (historicalLastReport?.collaborators || []).map(link => link.collaboratorId).filter(id => activeIds.has(id));
  const lastReportNightKey = (serverPrefill
    ? serverPrefill.nightCollaboratorIds || []
    : reportNightCollaboratorIds(historicalLastReport?.specialConditions).filter(id => activeIds.has(id))
  ).join(',');
  const prefill = useRdoPlanningPrefill({
    projectId,
    reportDate,
    currentCollaboratorIds: collaboratorIds,
    missionCollaboratorIds: workforce.planningContext?.collaborators.map(item => item.id) || [],
    lastReportCollaboratorIds,
    lastReportStatus,
    setCollaborators
  });

  const automaticNightIds = useRef<string[]>([]);
  useEffect(() => {
    if (!projectId || !noturno) return;
    const ids = resolveRdoNightPrefill({
      currentCollaboratorIds: nightCollaboratorIds,
      automaticCollaboratorIds: automaticNightIds.current,
      lastReportStatus,
      lastReportCollaboratorIds: lastReportNightKey ? lastReportNightKey.split(',') : []
    });
    if (!ids) return;
    automaticNightIds.current = ids;
    if (ids.join(',') !== nightCollaboratorIds.join(',')) setNightCollaborators(ids);
  }, [projectId, noturno, nightCollaboratorIds, lastReportStatus, lastReportNightKey, setNightCollaborators]);

  return {
    planningContext: workforce.planningContext,
    absenceConflicts: workforce.absenceConflicts,
    serverHoliday: workforce.serverHoliday,
    collaboratorPrefillSource: prefill.source,
    missionSuggestionCollaboratorIds: prefill.missionSuggestionCollaboratorIds,
    canApplyMissionSuggestion: prefill.canApplyMissionSuggestion,
    markCollaboratorsTouched: prefill.markTouched,
    applyMissionSuggestion: prefill.applyMissionSuggestion,
    dismissMissionSuggestion: prefill.dismissMissionSuggestion
  };
}
