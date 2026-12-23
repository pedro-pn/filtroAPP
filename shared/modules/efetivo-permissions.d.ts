export type EfetivoExtraPermission = 'TRANSPORT_SIMULATION';
export const TRANSPORT_SIMULATION: EfetivoExtraPermission;

export interface EfetivoAccount {
  accountType?: string | null;
  moduleRoles?: readonly string[];
  efetivoExtraPermissions?: readonly string[];
}

export function canReceiveEfetivoExtraPermissions(user: EfetivoAccount | null | undefined): boolean;

export function canSimulateTransport(user: EfetivoAccount | null | undefined): boolean;

export function normalizeEfetivoExtraPermissions(value: readonly string[] | null | undefined, user: EfetivoAccount): EfetivoExtraPermission[];

export function canSeeTransportRates(user: EfetivoAccount | null | undefined): boolean;
