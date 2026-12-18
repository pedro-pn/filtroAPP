import { apiClient } from './client';
import type { TransportMode } from '../../../shared/modules/transport-simulation.js';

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
  /** Custo por hora em viagem, vigente na data. Null quando o cargo não tem parâmetros de custo. */
  hourlyCost: number | null;
}

interface Terminal {
  name: string;
  city: string;
  state: string;
}

export interface TicketOption {
  company: string;
  fare: number;
  fareKind: 'ON_DATE' | 'REFERENCE';
  travelMinutes: number;
  stops: number | null;
  departure: Terminal;
  arrival: Terminal;
  source: { url: string; site: string };
  note: string | null;
  transfers: { toTerminal: RoadLeg | null; fromTerminal: RoadLeg | null };
  transferMinutes: number | null;
}

export interface TicketSearchResult {
  mode: TransportMode;
  searchedAt: string;
  options: TicketOption[];
}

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

export async function searchTransportTickets(mode: TransportMode, date: string, trip: TransportTripInput) {
  const { data } = await apiClient.post<TicketSearchResult>(`${BASE}/passagens`, { mode, date, ...trip });
  return data;
}
