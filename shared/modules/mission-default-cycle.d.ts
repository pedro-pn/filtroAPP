type CycleDate = string | Date;

interface MissionDefaultCycleContext {
  stage?: string;
  mobilizationDate: CycleDate;
  executionEndDate?: CycleDate;
  returnDate?: CycleDate | null;
  project?: { workflow?: { actualMobilizationDate?: CycleDate | null; cycleNumber?: number } | null };
  cycles?: Array<{
    id?: string;
    workflowCycleNumber?: number;
    isDefault?: boolean;
    mobilizationDate: CycleDate;
    demobilizationDate?: CycleDate | null;
  }>;
}

export function hasEditableDefaultMissionCycle(mission: MissionDefaultCycleContext): boolean;
export function workflowMissionDefaultCycle(mission: MissionDefaultCycleContext): NonNullable<MissionDefaultCycleContext['cycles']>[number] | undefined;
