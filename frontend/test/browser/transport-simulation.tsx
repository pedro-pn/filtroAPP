// Simulador de transporte (Efetivo) com o painel real e API simulada. Dados fictícios.
// ?semRotaAviao=1: traslado do avião não calculado. ?falhaOnibus=1: busca de ônibus falha. ?desligado=1: servidor sem mapa.
// ?comum=1: conta sem permissão de ver o valor-hora (o servidor não manda o valor nem o custo das horas).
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
const option = (patch: object) => ({
  company: 'Viação Exemplo', fare: 289.9, fareKind: 'ON_DATE', travelMinutes: 1110, stops: 1, note: null,
  departure: { name: 'Terminal Rodoviário de Cidade Alfa', city: 'Cidade Alfa', state: 'SC' },
  arrival: { name: 'Terminal Rodoviário de Cidade Beta', city: 'Cidade Beta', state: 'RJ' },
  source: { url: 'https://passagens.example/alfa-beta', site: 'passagens.example' },
  transfers: { toTerminal: { km: 4, minutes: 12 }, fromTerminal: { km: 9, minutes: 18 } }, transferMinutes: 30, ...patch
});
const airports = {
  departure: { name: 'Aeroporto Internacional de Cidade Alfa (AAA)', city: 'Cidade Alfa', state: 'SC' },
  arrival: { name: 'Aeroporto Internacional de Cidade Gama (GGG)', city: 'Cidade Gama', state: 'RJ' }
};
const tickets = {
  BUS: [option({}), option({ company: 'Expresso Modelo', fare: 249.5, fareKind: 'REFERENCE', travelMinutes: 1560, stops: 2 }), option({
    company: 'Viação Um + Viação Dois', fare: 310, travelMinutes: 1260, stops: 1,
    arrival: { name: 'Terminal Rodoviário de Cidade Beta', city: 'Cidade Beta', state: 'RJ' },
    legs: [
      { company: 'Viação Um', fare: 120, travelMinutes: 300, connections: 0, departure: { name: 'Terminal Rodoviário de Cidade Alfa', city: 'Cidade Alfa', state: 'SC' }, arrival: { name: 'Rodoviária de Cidade Polo', city: 'Cidade Polo', state: 'PR' }, source: { url: 'https://horarios.example/alfa-polo', site: 'horarios.example' } },
      { company: 'Viação Dois', fare: 190, travelMinutes: 900, connections: 0, departure: { name: 'Rodoviária de Cidade Polo', city: 'Cidade Polo', state: 'PR' }, arrival: { name: 'Terminal Rodoviário de Cidade Beta', city: 'Cidade Beta', state: 'RJ' }, source: { url: 'https://passagens.example/polo-beta', site: 'passagens.example' } }
    ]
  })],
  PLANE: [option({
    company: 'Linhas Aéreas Exemplo', fare: 812.4, travelMinutes: 130, stops: 0, note: 'Bagagem despachada à parte.', ...airports,
    transfers: { toTerminal: { km: 23, minutes: 32 }, fromTerminal: params.has('semRotaAviao') ? null : { km: 192, minutes: 161 } },
    transferMinutes: params.has('semRotaAviao') ? null : 193
  })]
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
      return result(tickets.PLANE.map(item => ({ ...item, otherSite: true, source: { url: 'https://voos.example/alfa-gama', site: 'voos.example' } })));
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
