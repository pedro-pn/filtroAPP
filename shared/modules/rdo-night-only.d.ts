export const RDO_NIGHT_ONLY_KEY: 'somenteNoturno';
export interface RdoMainShiftLabels {
  shift: 'Diurno' | 'Noturno';
  turno: string;
  team: string;
  breakLabel: string;
}
export function isNightOnlyRdo(specialConditions: unknown): boolean;
export function rdoMainShiftLabels(specialConditionsOrNightOnly: unknown): RdoMainShiftLabels;
export function normalizeNightOnlySpecialConditions<T extends Record<string, unknown>>(specialConditions: T | null | undefined): T;
