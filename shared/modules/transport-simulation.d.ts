export type TransportMode = 'BUS' | 'PLANE';

export interface TransportTrip {
  /** Passagem por pessoa, em reais. */
  fare: number | null;
  travelMinutes: number | null;
  transferMinutes: number | null;
  waitMinutes: number | null;
  /** Custo dos traslados para o grupo inteiro, em reais. */
  transferCost: number | null;
}

export interface TransportCollaborator {
  id: string;
  hourlyCost: number | null;
}

export interface TransportPersonCost {
  id: string;
  fare: number;
  transfer: number;
  labor: number | null;
  total: number | null;
}

export interface TransportModeCost {
  minutes: number;
  people: TransportPersonCost[];
  fare: number;
  transfer: number;
  labor: number;
  total: number | null;
  missingRates: number;
}

export interface TransportVerdict {
  cheaper: TransportMode | 'TIE' | null;
  difference: number | null;
}

export interface TransportComparison extends TransportVerdict {
  modes: Record<TransportMode, TransportModeCost | null>;
  people: Array<TransportVerdict & { id: string; bus: number | null; plane: number | null }>;
}

export const TRANSPORT_MODES: readonly TransportMode[];
export const DEFAULT_WAIT_MINUTES: Record<TransportMode, number>;
export function journeyMinutes(trip: TransportTrip | null | undefined): number | null;
export function transportModeCost(trip: TransportTrip, collaborators: readonly TransportCollaborator[]): TransportModeCost | null;
export function compareTransport(input: {
  collaborators: readonly TransportCollaborator[];
  trips: Record<TransportMode, TransportTrip>;
}): TransportComparison;
export function bestTicketIndex(
  options: ReadonlyArray<{ fare: number; travelMinutes: number; transferMinutes?: number | null }>,
  collaborators: readonly TransportCollaborator[],
  waitMinutes?: number
): number;
