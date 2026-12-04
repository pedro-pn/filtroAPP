import type { MissionAllocation, PlanningMission } from '../api/efetivoPlanning';
import { todayDateOnly } from './calendarGrid';

export function dateKey(value: string) {
  return value.slice(0, 10);
}

export function defaultNewAllocationPeriod(mission: Pick<PlanningMission, 'mobilizationDate' | 'executionEndDate' | 'returnDate' | 'stage'>, allowCycleChanges: boolean, today = todayDateOnly()) {
  const startDate = dateKey(mission.mobilizationDate);
  const endDate = dateKey(mission.returnDate || mission.executionEndDate);
  if (!allowCycleChanges || mission.stage !== 'EXECUTION') return { mobilizationDate: startDate, demobilizationDate: endDate };
  // A entrada é hoje mesmo com a previsão de término vencida: o modal de equipe mostra a
  // inconsistência e pede a nova previsão, em vez de esconder quem entrou depois dela.
  return {
    mobilizationDate: today < startDate ? startDate : today,
    demobilizationDate: ''
  };
}

/** Etapas da missão em que a previsão de término ainda pode ser estendida pelo modal de equipe. */
export const FORECAST_EXTENSION_MISSION_STAGES = ['STANDBY', 'MOBILIZATION', 'EXECUTION'] as const;
const FORECAST_EXTENSION_BLOCKED_WORKFLOW_STAGES = ['DEMOBILIZATION', 'POST_JOB', 'FINAL_MEASUREMENT', 'FINISHED'];

export function canExtendMissionForecast(mission: Pick<PlanningMission, 'stage' | 'project'>) {
  return (FORECAST_EXTENSION_MISSION_STAGES as readonly string[]).includes(mission.stage)
    && !FORECAST_EXTENSION_BLOCKED_WORKFLOW_STAGES.includes(mission.project?.workflow?.stage || '');
}

/** Término usado pelo backend para validar alocações (mission-period.js › missionEndDate). */
export function missionForecastEnd(mission: Pick<PlanningMission, 'executionEndDate' | 'returnDate' | 'cycles'>) {
  const forecast = dateKey(mission.returnDate || mission.executionEndDate);
  if (!mission.cycles?.some(cycle => cycle.isDefault)) return forecast;
  return mission.cycles.reduce((end, cycle) => {
    const date = dateKey(cycle.demobilizationDate || cycle.mobilizationDate);
    return date > end ? date : end;
  }, forecast);
}

export function missionCyclePeriods(mission: PlanningMission) {
  if (mission.cycles?.length) return mission.cycles.map(cycle => ({
    id: cycle.id,
    startDate: dateKey(cycle.mobilizationDate),
    endDate: dateKey(cycle.demobilizationDate || mission.returnDate || mission.executionEndDate),
    isOpen: !cycle.demobilizationDate
  }));
  return [{
    id: null,
    startDate: dateKey(mission.mobilizationDate),
    endDate: dateKey(mission.returnDate || mission.executionEndDate),
    isOpen: false
  }];
}

export function missionAllocationPeriods(allocation: Pick<MissionAllocation, 'mobilizationDate' | 'demobilizationDate' | 'cycles' | 'inheritedFromCycleNumber'>, mission: PlanningMission) {
  const inheritedFrom = allocation.inheritedFromCycleNumber || 1;
  const currentNumber = Math.max(1, ...(mission.cycles || []).map(cycle => cycle.workflowCycleNumber || 1));
  const inheritsCurrent = currentNumber > 1 && !allocation.cycles?.some(cycle => cycle.workflowCycleNumber === currentNumber);
  const cycles = allocation.cycles?.length ? [...allocation.cycles, ...(inheritsCurrent
    ? (mission.cycles || []).filter(cycle => cycle.workflowCycleNumber === currentNumber && currentNumber >= inheritedFrom) : [])] : [];
  if (cycles.length) return cycles.map(cycle => ({
    id: cycle.id,
    startDate: dateKey(cycle.mobilizationDate),
    endDate: dateKey(cycle.demobilizationDate || mission.returnDate || mission.executionEndDate),
    isOpen: !cycle.demobilizationDate
  })).sort((left, right) => left.startDate.localeCompare(right.startDate));
  if (allocation.mobilizationDate || allocation.demobilizationDate) return [{
    id: null,
    startDate: dateKey(allocation.mobilizationDate || mission.mobilizationDate),
    endDate: dateKey(allocation.demobilizationDate || mission.returnDate || mission.executionEndDate),
    isOpen: false
  }];
  const allowedIds = new Set(mission.cycles?.filter(cycle => (cycle.workflowCycleNumber || 1) >= inheritedFrom).map(cycle => cycle.id));
  return inheritedFrom > 1 ? missionCyclePeriods(mission).filter(period => period.id && allowedIds.has(period.id)) : missionCyclePeriods(mission);
}

export function missionAllocationPeriod(allocation: MissionAllocation, mission: PlanningMission) {
  const periods = missionAllocationPeriods(allocation, mission);
  return {
    startDate: periods[0].startDate,
    endDate: periods.reduce((latest, period) => period.endDate > latest ? period.endDate : latest, periods[0].endDate)
  };
}

export function allocationIncludesDate(allocation: MissionAllocation, mission: PlanningMission, date: string) {
  return missionAllocationPeriods(allocation, mission)
    .some(period => period.startDate <= date && period.endDate >= date);
}

export function allocationOverlapsPeriod(
  allocation: MissionAllocation,
  mission: PlanningMission,
  startDate: string,
  endDate: string
) {
  return missionAllocationPeriods(allocation, mission)
    .some(period => period.startDate <= endDate && period.endDate >= startDate);
}

export function missionAllocationsOn(mission: PlanningMission, date: string) {
  return mission.allocations.filter(allocation => allocationIncludesDate(allocation, mission, date));
}

export function missionFinalAllocations(mission: PlanningMission) {
  return mission.allocations;
}

export function missionRolePeakCount(mission: PlanningMission, jobRoleId: string) {
  const roleAllocations = mission.allocations.filter(allocation => allocation.jobRoleId === jobRoleId);
  if (!roleAllocations.length
    && mission.demands.length === 1
    && mission.allocations.every(allocation => !allocation.jobRoleId)) {
    return mission.allocations.length;
  }
  const dates = [...new Set(roleAllocations.flatMap(allocation => missionAllocationPeriods(allocation, mission)
    .map(period => period.startDate)))];
  return dates.reduce((maximum, date) => Math.max(
    maximum,
    roleAllocations.filter(allocation => allocationIncludesDate(allocation, mission, date)).length
  ), 0);
}

export function missionCoveredDemand(mission: PlanningMission) {
  return mission.demands.reduce((covered, demand) => (
    covered + Math.min(demand.requiredCount, missionRolePeakCount(mission, demand.jobRoleId))
  ), 0);
}
