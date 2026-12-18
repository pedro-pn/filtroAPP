export type TransportMode = 'BUS' | 'PLANE';

/** Uma opção de passagem com os ajustes da tela. */
export interface TransportPath {
  /** "BUS:0", "PLANE:2": modal e posição da opção na lista. */
  key: string;
  mode: TransportMode;
  /** Passagem por pessoa, em reais. */
  fare: number | null;
  travelMinutes: number | null;
  transferMinutes: number | null;
  waitMinutes: number | null;
  /** Traslado por pessoa (táxi, carro ou van nas duas pontas), em reais. */
  transferCost: number | null;
}

export interface TransportCollaborator {
  id: string;
  hourlyCost: number | null;
}

export interface TransportPathCost {
  key: string;
  mode: TransportMode;
  minutes: number;
  fare: number;
  transfer: number;
  /** Custo das horas em deslocamento. Ausente para quem não pode ver o valor-hora. */
  labor?: number | null;
  total: number | null;
}

export interface TransportPersonSimulation {
  id: string;
  options: TransportPathCost[];
  best: string | null;
  total: number | null;
  /** Melhor opção do outro modal e quanto ela custa a mais. */
  alternative: { key: string; mode: TransportMode; total: number; difference: number } | null;
}

export interface TransportTeamSimulation {
  people: TransportPersonSimulation[];
  total: number | null;
  /** Quantos colaboradores ficam com cada opção. */
  choices: Record<string, number>;
  /** Todos na passagem mais barata, sem contar as horas. */
  baseline: { key: string; total: number | null } | null;
  savings: number | null;
  missingRates: number;
}

export const TRANSPORT_MODES: readonly TransportMode[];
export const DEFAULT_WAIT_MINUTES: Record<TransportMode, number>;
export function journeyMinutes(path: Pick<TransportPath, 'travelMinutes' | 'transferMinutes' | 'waitMinutes'> | null | undefined): number | null;
export function isCompletePath(path: TransportPath): boolean;
export function pathCost(path: TransportPath, hourlyCost: number | null): TransportPathCost;
export function simulateTeam(input: { collaborators: readonly TransportCollaborator[]; paths: readonly TransportPath[] }): TransportTeamSimulation;
export function withoutLabor(simulation: TransportTeamSimulation): TransportTeamSimulation;
