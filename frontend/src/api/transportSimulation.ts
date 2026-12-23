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

export interface TicketTerminal {
  name: string;
  city: string;
  state: string;
  /** Código do aeroporto; null na rodoviária. */
  iata: string | null;
}

export interface TicketLeg {
  departure: TicketTerminal;
  arrival: TicketTerminal;
  /** Página onde a pesquisa viu o trajeto. O preço dela é de outra data: não mostrar. */
  source: { url: string; site: string };
}

/** PURCHASE_SITES: só onde a empresa compra. OTHER_SITES: último recurso, quando a primeira etapa volta vazia. */
export type TicketScope = 'PURCHASE_SITES' | 'OTHER_SITES';

/**
 * De onde saiu o tempo de viagem: linhas de ônibus no Google, tempo de carro com acréscimo (sem linha cadastrada), voo
 * direto da ANAC ou voos da ANAC com uma conexão.
 */
export type TravelEstimateSource = 'BUS_LINE' | 'ROAD' | 'FLIGHT' | 'FLIGHT_CONNECTION';

/** Trajeto encontrado. Vem sem preço: quem simula digita o que viu no site de compra, na data. */
export interface TicketOption {
  /** Tempo de viagem estimado, do primeiro embarque ao último desembarque; null quando não deu para estimar. */
  estimatedMinutes: number | null;
  estimateSource: TravelEstimateSource | null;
  departure: TicketTerminal;
  arrival: TicketTerminal;
  /** Bilhetes em sequência; mais de um quando não há linha direta. */
  legs: TicketLeg[];
  /** Algum trecho visto só fora dos sites onde a empresa compra. */
  otherSite: boolean;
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

export async function searchTransportTickets(mode: TransportMode, trip: TransportTripInput, scope: TicketScope = 'PURCHASE_SITES') {
  const { data } = await apiClient.post<TicketSearchResult>(`${BASE}/passagens`, { mode, scope, ...trip });
  return data;
}

export async function simulateTransportCosts(input: TransportCostInput, signal?: AbortSignal) {
  const { data } = await apiClient.post<TransportCostResult>(`${BASE}/custos`, input, { signal });
  return data;
}
