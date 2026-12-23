// Simulador de transporte (Efetivo) com o painel real e API simulada. Dados fictícios.
// ?semRotaAviao=1: traslado do avião não calculado. ?falhaOnibus=1: busca de ônibus falha. ?desligado=1: servidor sem mapa.
// ?semEstimativa=1: tempo de viagem não calculado. ?comum=1: conta sem permissão de ver o valor-hora (o servidor não manda o valor nem o custo das horas).
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../../src/api/client';
import { TransportSimulationBoard } from '../../src/pages/efetivo/components/TransportSimulationBoard';
import { simulateTeam, withoutLabor } from '../../../shared/modules/transport-simulation.js';
import '../../src/styles/variables.css';
import '../../src/styles/base.css';
import '../../src/pages/efetivo/efetivo.css';
import '../../src/pages/efetivo/EfetivoPage.ds.css';
import '../../src/pages/efetivo/EfetivoTheme.css';

const params = new URLSearchParams(location.search);
if (params.has('dark')) document.documentElement.classList.add('dark');
const requests: Array<{ path: string; body: unknown }> = [];
(window as unknown as { requests: typeof requests }).requests = requests;

const showRates = !params.has('comum');
const collaborators = [
  { id: 'c1', name: 'Ana Exemplo', role: 'Supervisor de Limpeza Química', hourlyCost: 92.4 },
  { id: 'c2', name: 'Bruno Modelo', role: 'Operador de Filtragem', hourlyCost: 61.75 },
  { id: 'c3', name: 'Carla Fictícia', role: 'Auxiliar Operacional', hourlyCost: 34.1 },
  { id: 'c4', name: 'Davi Teste', role: 'Cargo sem parâmetros', hourlyCost: null }
];
const listed = collaborators.map(({ hourlyCost, ...person }) => ({ ...person, hasRate: Boolean(hourlyCost), ...(showRates ? { hourlyCost } : {}) }));
const suggestions = [
  { placeId: 'p-alfa', text: 'Rua das Amostras, 100 - Cidade Alfa, SC' },
  { placeId: 'p-beta', text: 'Usina Beta - Cidade Beta, RJ' }
];
const terminal = (city: string, state: string, iata: string | null = null) => ({ name: iata ? `Aeroporto de ${city}` : `Rodoviária de ${city}`, city, state, iata });
const leg = (departure: ReturnType<typeof terminal>, arrival: ReturnType<typeof terminal>, url: string) => (
  { departure, arrival, source: { url, site: new URL(url).hostname } }
);
const estimate = (minutes: number, source: string) => params.has('semEstimativa') ? { estimatedMinutes: null, estimateSource: null } : { estimatedMinutes: minutes, estimateSource: source };
const option = (legs: Array<ReturnType<typeof leg>>, patch: object = {}) => ({
  departure: legs[0].departure, arrival: legs[legs.length - 1].arrival,
  legs, otherSite: false, transfers: { toTerminal: { km: 4, minutes: 12 }, fromTerminal: { km: 9, minutes: 18 } }, transferMinutes: 30, ...patch
});
const alfa = terminal('Cidade Alfa', 'SC');
const polo = terminal('Cidade Polo', 'PR');
const beta = terminal('Cidade Beta', 'RJ');
const planeOption = (url: string, patch: object = {}) => option([leg(terminal('Cidade Alfa', 'SC', 'AAA'), terminal('Cidade Gama', 'RJ', 'GGG'), url)], {
  ...estimate(130, 'FLIGHT'),
  transfers: { toTerminal: { km: 23, minutes: 32 }, fromTerminal: params.has('semRotaAviao') ? null : { km: 192, minutes: 161 } },
  transferMinutes: params.has('semRotaAviao') ? null : 193, ...patch
});
const tickets = {
  BUS: [
    option([leg(alfa, beta, 'https://www.clickbus.com.br/onibus/alfa/beta')], estimate(1110, 'BUS_LINE')),
    option([leg(alfa, polo, 'https://www.clickbus.com.br/onibus/alfa/polo'), leg(polo, beta, 'https://queropassagem.com.br/onibus/polo-para-beta')], estimate(1260, 'ROAD'))
  ],
  PLANE: [planeOption('https://www.decolar.com/voos/alfa-gama')]
};
const place = (text: string, city: string, state: string) => ({ address: text, placeId: city, city, state, confidence: 'EXACT', warning: null });

apiClient.defaults.adapter = async config => {
  const path = String(config.url).replace('/efetivo/simulador-transporte', '');
  const body = config.data ? JSON.parse(config.data) : null;
  requests.push({ path, body });
  const response = (data: unknown) => ({ config, status: 200, statusText: 'OK', headers: {}, data });
  const fail = (status: number, error: string) => Promise.reject(Object.assign(new Error(error), {
    isAxiosError: true, config, response: { status, statusText: '', headers: {}, config, data: { error } }
  }));
  if (path === '/config') return response(params.has('desligado') ? { maps: false, tickets: false } : { maps: true, tickets: true });
  if (path === '/colaboradores') return response(listed);
  if (path === '/custos') {
    const team = body.collaboratorIds.flatMap((id: string) => collaborators.filter(person => person.id === id));
    const simulation = simulateTeam({ collaborators: team, paths: body.paths });
    return response({ ...(showRates ? simulation : withoutLabor(simulation)), showRates });
  }
  if (path === '/enderecos') return response({ items: suggestions.filter(item => item.text.toLowerCase().includes(body.term.toLowerCase())) });
  if (path === '/trajeto') return response({ origin: place(body.origin.address, 'Cidade Alfa', 'SC'), destination: place(body.destination.address, 'Cidade Beta', 'RJ'), road: { km: 1217, minutes: 967 } });
  if (path === '/passagens') {
    await new Promise(resolve => setTimeout(resolve, 300));
    if (body.mode === 'BUS' && params.has('falhaOnibus')) return fail(504, 'A busca de passagens demorou demais. Tente novamente ou informe a passagem manualmente.');
    const result = (options: unknown[]) => response({ mode: body.mode, scope: body.scope, searchedAt: '2030-01-01T12:00:00Z', options });
    // Avião sem opção na Decolar: só a busca em outros sites acha (semDecolar) ou nenhuma das duas (semAviao).
    if (body.mode === 'PLANE' && (params.has('semDecolar') || params.has('semAviao'))) {
      if (body.scope !== 'OTHER_SITES' || params.has('semAviao')) return result([]);
      return result([planeOption('https://voos.example/alfa-gama', { otherSite: true })]);
    }
    return result(tickets[body.mode as 'BUS' | 'PLANE']);
  }
  return response([]);
};

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <main className="fv-ds efetivo-page efetivo-page-v2" style={{ padding: 16 }}><TransportSimulationBoard /></main>
  </QueryClientProvider>
);
