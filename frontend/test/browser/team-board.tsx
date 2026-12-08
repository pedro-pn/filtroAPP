// Quadro de equipes (Efetivo) com o componente real e API simulada.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../../src/api/client';
import { ToastProvider } from '../../src/components/ui/Toast';
import { TeamBoard } from '../../src/pages/efetivo/components/TeamBoard';
import '../../src/styles/variables.css';
import '../../src/styles/base.css';
import '../../src/styles/utilities.css';
import '../../src/pages/efetivo/efetivo.css';
import '../../src/pages/efetivo/EfetivoPage.ds.css';
import '../../src/pages/efetivo/EfetivoDialogs.css';

const params = new URLSearchParams(location.search);
if (params.has('dark')) document.documentElement.classList.add('dark');
const date = '2026-12-07';
const names = ['Carlos Almeida', 'Renato Souza', 'Marcos Lima', 'João Pedro Rocha', 'Fernanda Dias', 'Paulo Ribeiro', 'Anderson Costa', 'Luiz Henrique', 'Rafael Martins', 'Diego Santos', 'Thiago Alves', 'Bruno Carvalho', 'Eduardo Nunes', 'Gustavo Pires', 'Felipe Barros', 'André Moreira', 'Ricardo Teixeira', 'Sérgio Duarte'];
const people = names.map((name, i) => ({ id: `c${i}`, name, role: ['Supervisor', 'Operador de HHP', 'Mecânico', 'Ajudante'][i % 4], jobRoleId: 'r1', skillLevels: i % 2 ? { FLUSHING: 3, FILTRATION: 1 } : { HYDROJETTING: 2 },
  days: [{ date, status: i === 5 ? 'ON_VACATION' : i < 5 ? 'MOBILIZED' : 'AVAILABLE', detail: null }] }));
const missions = [{ id: 'm1', planId: 'p', plan: { kind: 'OFFICIAL' }, projectId: 'x1', project: { id: 'x1', code: 'PRJ-2412', name: 'Limpeza de tanques', clientName: 'Refinaria Norte' },
  scheduleStatus: 'CONFIRMED', stage: 'EXECUTION', headquartersResponsibleName: 'Carlos Almeida', mobilizationDate: '2026-12-01', executionStartDate: '2026-12-02', executionEndDate: '2026-12-18', returnDate: null,
  demands: [{ jobRoleId: 'r1', requiredCount: 6 }], allocations: [0, 1, 2, 3, 4].map(i => ({ id: `a${i}`, collaboratorId: `c${i}`, jobRoleId: 'r1', mobilizationDate: null, demobilizationDate: null,
    collaborator: { id: `c${i}`, name: people[i].name, role: people[i].role, jobRoleId: 'r1', skillLevels: people[i].skillLevels } })) }];

// Documentação do RH fictícia: NR-35 válida, ASO pendente e NR-10 vencida.
const documents = [
  { id: '11111111-1111-4111-8111-111111111111', category: 'TRAINING', title: 'NR-35 Trabalho em altura', typeCode: 'NR-35', issuedOn: '2026-01-10', expiresOn: '2027-06-30', hasNoExpiry: false, status: 'VALID', expiresDuringMission: false, revision: 1, evidence: null },
  { id: '22222222-2222-4222-8222-222222222222', category: 'EXAM', title: 'Atestado de saúde ocupacional', typeCode: 'ASO', issuedOn: null, expiresOn: null, hasNoExpiry: false, status: 'PENDING', expiresDuringMission: false, revision: 1, evidence: null },
  { id: '33333333-3333-4333-8333-333333333333', category: 'TRAINING', title: 'NR-10 Eletricidade', typeCode: 'NR-10', issuedOn: '2025-10-01', expiresOn: '2026-10-01', hasNoExpiry: false, status: 'EXPIRED', expiresDuringMission: false, revision: 1, evidence: null }
];
const sync = { status: 'OK', lastSuccessfulAt: '2026-12-07T12:00:00Z', lastAttemptAt: '2026-12-07T12:00:00Z' };

apiClient.defaults.adapter = async config => {
  const response = (data: unknown) => ({ config, status: 200, statusText: 'OK', headers: {}, data });
  if (config.url?.endsWith('/collaborators/rh')) return response({ source: 'CONECTA', date: config.params.date, endDate: config.params.endDate, sync,
    collaborators: String(config.params.ids).split(',').map(collaboratorId => ({ collaboratorId, state: 'AVAILABLE', items: documents })) });
  if (config.url && /\/collaborators\/[^/]+\/rh$/.test(config.url)) return response(documents);
  if (config.url?.endsWith('/documentation/projects')) return response([{ projectId: 'x1', code: 'PRJ-2412', name: 'Limpeza de tanques',
    requirements: [{ typeCode: 'NR-35', title: 'NR-35 Trabalho em altura', category: 'TRAINING' }, { typeCode: 'NR-33', title: 'NR-33 Espaço confinado', category: 'TRAINING' }] }]);
  if (config.url?.includes('/availability')) return response({ startDate: date, endDate: date, days: [], people, roles: [], plannedRisks: [] });
  if (config.url?.includes('/missions')) return response(missions);
  return response([]);
};
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}>
  <main className="fv-ds efetivo-page efetivo-page-v2" style={{ padding: 24 }}><ToastProvider><TeamBoard date={date} userKey="teste" canManage={params.has('manage')} /></ToastProvider></main>
</QueryClientProvider>);
