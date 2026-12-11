// Fixture do e-mail de avanço de etapa (Evolução do Efetivo): diálogo de cadastro do gestor e
// página pública do link "Desativar estas notificações". API simulada; nenhum dado sai do navegador.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { apiClient } from '../../src/api/client';
import type { ProjectWorkflowStageSubscription } from '../../src/api/projectWorkflowStageNotifications';
import { ToastProvider } from '../../src/components/ui/Toast';
import { ProjectWorkflowStageNotificationsDialog } from '../../src/pages/efetivo/components/ProjectWorkflowStageNotificationsDialog';
import { ProjectStageNotificationsPage } from '../../src/pages/ProjectStageNotificationsPage';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import '@fontsource-variable/inter/wght.css';
import '../../src/styles/tailwind.css';
import '../../src/styles/variables.css';
import '../../src/styles/foundation.css';
import '../../src/styles/utilities.css';
import '../../src/styles/legacy.css';
import '../../src/pages/efetivo/efetivo.css';

const params = new URLSearchParams(window.location.search);
const TOKEN = 'a'.repeat(64);
const STAGE_LABELS: Record<string, string> = { MOBILIZATION: 'Mobilização', FINISHED: 'Encerrado' };
const users = [
  { id: 'user-1', name: 'Gestora Fictícia', email: 'gestora@example.com' },
  { id: 'user-2', name: 'Compras Fictícia', email: 'compras@example.com' }
];
const now = '2026-12-10T15:00:00.000Z';
const state = {
  subscriptions: (params.get('empty') ? [] : [
    { id: 'sub-user', kind: 'USER', userId: 'user-1', name: 'Gestora Fictícia', email: 'gestora@example.com', userInactive: false,
      stages: ['MOBILIZATION', 'EXECUTION'], active: true, disabledAt: null, disabledSource: null, createdAt: now, updatedAt: now },
    { id: 'sub-email', kind: 'EMAIL', userId: null, name: 'Contato Externo', email: 'contato@example.com', userInactive: false,
      stages: ['FINISHED'], active: false, disabledAt: now, disabledSource: 'RECIPIENT', createdAt: now, updatedAt: now }
  ]) as ProjectWorkflowStageSubscription[],
  publicSubscription: { valid: true, name: 'Contato Externo', email: 'contato@example.com',
    stages: ['MOBILIZATION', 'FINISHED'].map(key => ({ key, label: STAGE_LABELS[key] })),
    active: params.get('public') !== 'disabled', disabledAt: null as string | null, disabledSource: null as string | null },
  writes: [] as Array<{ method: string; url: string; body: unknown }>
};
Object.assign(window, { stageNotificationsFixture: state });

function fail(config: InternalAxiosRequestConfig, status: number, error: string): never {
  const response = { data: { error }, status, statusText: 'Erro', headers: {}, config };
  throw new AxiosError(error, String(status), config, null, response);
}

apiClient.defaults.adapter = async config => {
  const url = config.url || '';
  const method = config.method || 'get';
  const body = config.data ? JSON.parse(config.data) : undefined;
  if (method !== 'get') state.writes.push({ method, url, body: body ?? null });
  let data: unknown;
  const base = '/efetivo/project-workflow/stage-notifications';
  if (url === base && method === 'get') {
    data = { subscriptions: state.subscriptions, users };
  } else if (url === base && method === 'post') {
    if (body.email && users.some(user => user.email === body.email)) fail(config, 409, 'Este e-mail é de uma conta do sistema. Cadastre pela conta do sistema.');
    const user = users.find(item => item.id === body.userId);
    const created = { id: `sub-${state.subscriptions.length + 1}`, kind: user ? 'USER' : 'EMAIL', userId: user?.id ?? null,
      name: user?.name ?? body.name ?? null, email: user?.email ?? body.email, userInactive: false, stages: body.stages,
      active: true, disabledAt: null, disabledSource: null, createdAt: now, updatedAt: now } as ProjectWorkflowStageSubscription;
    state.subscriptions = [...state.subscriptions, created];
    data = created;
  } else if (url.startsWith(`${base}/`)) {
    const id = decodeURIComponent(url.slice(base.length + 1));
    if (method === 'delete') {
      state.subscriptions = state.subscriptions.filter(item => item.id !== id);
      data = { deleted: true };
    } else {
      state.subscriptions = state.subscriptions.map(item => item.id !== id ? item : {
        ...item, ...(body.stages ? { stages: body.stages } : {}),
        ...(body.active === undefined ? {} : { active: body.active, disabledAt: body.active ? null : now, disabledSource: body.active ? null : 'MANAGER' })
      });
      data = state.subscriptions.find(item => item.id === id);
    }
  } else if (url === `/efetivo/notificacoes-evolucao/${TOKEN}`) {
    data = state.publicSubscription;
  } else if (url.startsWith(`/efetivo/notificacoes-evolucao/${TOKEN}/`)) {
    const active = url.endsWith('/reativar');
    state.publicSubscription = { ...state.publicSubscription, active, disabledAt: active ? null : now, disabledSource: active ? null : 'RECIPIENT' };
    data = state.publicSubscription;
  } else if (url.startsWith('/efetivo/notificacoes-evolucao/')) {
    fail(config, 404, 'Link inválido ou cadastro removido.');
  } else {
    throw new Error(`API não simulada: ${method} ${url}`);
  }
  return { data: structuredClone(data), status: method === 'post' && url === base ? 201 : 200, statusText: 'OK', headers: new AxiosHeaders(), config };
};

function DialogFixture() {
  const [open, setOpen] = useState(true);
  return <main className="fv-ds" style={{ padding: 20 }}>
    <button type="button" onClick={() => setOpen(true)}>Abrir cadastro</button>
    {open ? <ProjectWorkflowStageNotificationsDialog onClose={() => setOpen(false)} /> : null}
  </main>;
}

function Fixture() {
  if (params.get('public')) {
    const token = params.get('public') === 'invalid' ? 'b'.repeat(64) : TOKEN;
    return <MemoryRouter initialEntries={[`/notificacoes/evolucao/${token}`]}>
      <Routes><Route path="/notificacoes/evolucao/:token" element={<ProjectStageNotificationsPage />} /></Routes>
    </MemoryRouter>;
  }
  return <DialogFixture />;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const root = createRoot(document.getElementById('root')!);
import.meta.hot?.dispose(() => root.unmount());
root.render(<React.StrictMode><QueryClientProvider client={queryClient}><ThemeProvider><ToastProvider>
  <Fixture />
</ToastProvider></ThemeProvider></QueryClientProvider></React.StrictMode>);
