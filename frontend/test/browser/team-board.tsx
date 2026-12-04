// Quadro de equipes (Efetivo) com o componente real e API simulada.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../../src/api/client';
import { ToastProvider } from '../../src/components/ui/Toast';
import { TeamBoard } from '../../src/pages/efetivo/components/TeamBoard';
import '../../src/styles/variables.css';
import '../../src/styles/base.css';
import '../../src/pages/efetivo/efetivo.css';
import '../../src/pages/efetivo/EfetivoPage.ds.css';
import '../../src/pages/efetivo/EfetivoDialogs.css';

const params = new URLSearchParams(location.search);
if (params.has('dark')) document.documentElement.classList.add('dark');
const date = '2026-12-07';
const names = ['Carlos Almeida', 'Renato Souza', 'Marcos Lima', 'João Pedro Rocha', 'Fernanda Dias', 'Paulo Ribeiro', 'Anderson Costa', 'Luiz Henrique', 'Rafael Martins', 'Diego Santos', 'Thiago Alves', 'Bruno Carvalho', 'Eduardo Nunes', 'Gustavo Pires', 'Felipe Barros', 'André Moreira', 'Ricardo Teixeira', 'Sérgio Duarte'];
const people = names.map((name, i) => ({ id: `c${i}`, name, role: ['Supervisor', 'Operador de HHP', 'Mecânico', 'Ajudante'][i % 4], jobRoleId: 'r1',
  days: [{ date, status: i === 5 ? 'ON_VACATION' : i < 5 ? 'MOBILIZED' : 'AVAILABLE', detail: null }] }));
const missions = [{ id: 'm1', planId: 'p', plan: { kind: 'OFFICIAL' }, projectId: 'x1', project: { id: 'x1', code: 'PRJ-2412', name: 'Limpeza de tanques', clientName: 'Refinaria Norte' },
  scheduleStatus: 'CONFIRMED', stage: 'EXECUTION', headquartersResponsibleName: 'Carlos Almeida', mobilizationDate: '2026-12-01', executionStartDate: '2026-12-02', executionEndDate: '2026-12-18', returnDate: null,
  demands: [{ jobRoleId: 'r1', requiredCount: 6 }], allocations: [0, 1, 2, 3, 4].map(i => ({ id: `a${i}`, collaboratorId: `c${i}`, jobRoleId: 'r1', mobilizationDate: null, demobilizationDate: null })) }];

apiClient.defaults.adapter = async config => {
  const response = (data: unknown) => ({ config, status: 200, statusText: 'OK', headers: {}, data });
  if (config.url?.includes('/availability')) return response({ startDate: date, endDate: date, days: [], people, roles: [], plannedRisks: [] });
  if (config.url?.includes('/missions')) return response(missions);
  return response([]);
};
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}>
  <main className="fv-ds efetivo-page efetivo-page-v2" style={{ padding: 24 }}><ToastProvider><TeamBoard date={date} userKey="teste" canManage={params.has('manage')} /></ToastProvider></main>
</QueryClientProvider>);
