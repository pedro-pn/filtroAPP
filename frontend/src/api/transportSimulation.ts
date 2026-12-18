import { apiClient } from './client';
import type { TransportMode, TransportPath, TransportTeamSimulation } from '../../../shared/modules/transport-simulation.js';

// Simulador de transporte do Efetivo (feature 044). Contrato em specs/044-simulador-transporte/spec.md.
const BASE = '/efetivo/simulador-transporte';

export interface TransportAddress {
  address: string;
  placeId: string;
}

export interface TransportTripInput {
  origin: TransportAddress;
  destination: TransportAddress;
}

export interface TransportLocation extends TransportAddress {
  city: string | null;
  state: string | null;
  confidence: 'EXACT' | 'PARTIAL' | 'REGION';
  warning: string | null;
}

export interface RoadLeg {
  km: number;
  minutes: number;
}

export interface TransportTripLocation {
  origin: TransportLocation;
  destination: TransportLocation;
  road: RoadLeg | null;
}

export interface SimulationCollaborator {
  id: string;
  name: string;
  role: string | null;
  /** O cargo tem parâmetros de custo na data. */
  hasRate: boolean;
  /** Custo por hora em viagem. Só vem para administradores e o Gestor do Efetivo. */
  hourlyCost?: number | null;
}

interface Terminal {
  name: string;
  city: string;
  state: string;
}

export interface TicketLeg {
  company: string;
  fare: number;
  travelMinutes: number;
  connections: number | null;
  departure: Terminal;
  arrival: Terminal;
  source: { url: string; site: string };
}

/** PURCHASE_SITES: só onde a empresa compra. OTHER_SITES: último recurso, quando a primeira etapa volta vazia. */
export type TicketScope = 'PURCHASE_SITES' | 'OTHER_SITES';

export interface TicketOption {
  /** Empresas dos trechos, separadas por " + ". */
  company: string;
  fare: number;
  fareKind: 'ON_DATE' | 'REFERENCE';
  travelMinutes: number;
  stops: number | null;
  departure: Terminal;
  arrival: Terminal;
  source: { url: string; site: string };
  note: string | null;
  /** Bilhetes em sequência; mais de um quando não há linha direta. */
  legs?: TicketLeg[];
  /** Algum trecho fora dos sites onde a empresa compra (só na busca em outros sites). */
  otherSite?: boolean;
  transfers: { toTerminal: RoadLeg | null; fromTerminal: RoadLeg | null };
  transferMinutes: number | null;
}

export interface TicketSearchResult {
  mode: TransportMode;
  scope: TicketScope;
  searchedAt: string;
  options: TicketOption[];
}

export interface TransportCostInput {
  date: string;
  collaboratorIds: string[];
  paths: TransportPath[];
}

/** Custos calculados no servidor. Sem "showRates", as opções vêm sem o custo das horas. */
export type TransportCostResult = TransportTeamSimulation & { showRates: boolean };

export async function getTransportSimulationConfig() {
  const { data } = await apiClient.get<{ maps: boolean; tickets: boolean }>(`${BASE}/config`);
  return data;
}

export async function listSimulationCollaborators(date: string) {
  const { data } = await apiClient.get<SimulationCollaborator[]>(`${BASE}/colaboradores`, { params: { date } });
  return data;
}

export async function suggestTransportAddresses(term: string, signal?: AbortSignal) {
  const { data } = await apiClient.post<{ items: Array<{ placeId: string; text: string }> }>(`${BASE}/enderecos`, { term }, { signal });
  return data.items;
}

export async function locateTransportTrip(trip: TransportTripInput) {
  const { data } = await apiClient.post<TransportTripLocation>(`${BASE}/trajeto`, trip);
  return data;
}

export async function searchTransportTickets(mode: TransportMode, date: string, trip: TransportTripInput, scope: TicketScope = 'PURCHASE_SITES') {
  const { data } = await apiClient.post<TicketSearchResult>(`${BASE}/passagens`, { mode, date, scope, ...trip });
  return data;
}

export async function simulateTransportCosts(input: TransportCostInput, signal?: AbortSignal) {
  const { data } = await apiClient.post<TransportCostResult>(`${BASE}/custos`, input, { signal });
  return data;
}
