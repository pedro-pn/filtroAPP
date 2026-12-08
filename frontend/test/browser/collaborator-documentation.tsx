import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../../src/api/client';
import type { PlanningCollaborator, PlanningJobRole } from '../../src/api/efetivoPlanning';
import type { ProjectWorkflow, ProjectWorkflowPatch } from '../../src/api/projectWorkflow';
import type { CollaboratorDocumentRequirement } from '../../../shared/modules/collaborator-documents.js';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { ConectaCompliancePanel } from '../../src/pages/efetivo/components/ConectaCompliancePanel';
import { CollaboratorDocumentChips } from '../../src/pages/efetivo/components/CollaboratorDocumentChips';
import { CollaboratorDocumentsAndSkills } from '../../src/pages/efetivo/components/CollaboratorDocumentsAndSkills';
import { MissionTeamSelector } from '../../src/pages/efetivo/components/MissionTeamSelector';
import { ProjectWorkflowCollaboratorDocuments } from '../../src/pages/efetivo/components/ProjectWorkflowCollaboratorDocuments';
import { ProjectAptCollaboratorsButton } from '../../src/components/projects/ProjectAptCollaboratorsDialog';
import '../../src/styles/variables.css';
import '../../src/styles/foundation.css';
import '../../src/styles/utilities.css';
import '../../src/styles/legacy.css';
import '../../src/pages/efetivo/efetivo.css';
import '../../src/pages/efetivo/EfetivoPage.ds.css';
import '../../src/pages/efetivo/EfetivoDialogs.css';

// Dados fictícios: nomes, códigos e datas inventados para a validação de interface.
const role = { id: 'role', name: 'Técnico', isActive: true, isOperational: true } as PlanningJobRole;
const people = ['Ana', 'Bruno', 'Carla'].map((name, index) => ({ id: `c${index + 1}`, name, role: role.name, jobRoleId: role.id,
  isActive: true, admissionDate: null, terminationDate: null, status: 'FREE', plannedUtilization90d: null, vacationAlert: null,
  skillLevels: index === 0 ? { FLUSHING: 3, FILTRATION: 2 } : { HYDROJETTING: 1 } })) as PlanningCollaborator[];
const requirements: CollaboratorDocumentRequirement[] = [
  { typeCode: 'NR-35', title: 'NR-35 Trabalho em altura', category: 'TRAINING' },
  { typeCode: 'NR-33', title: 'NR-33 Espaço confinado', category: 'TRAINING' },
  { typeCode: 'ASO', title: 'Atestado de saúde ocupacional', category: 'EXAM' }
];
const item = (id: string, typeCode: string, title: string, category: string, status: string, expiresOn: string | null, evidence = false) => ({
  id, category, title, typeCode, issuedOn: '2026-01-10', expiresOn, hasNoExpiry: false, status, expiresDuringMission: false, revision: 1,
  sourceUpdatedAt: '2026-11-17T12:00:00Z', synchronizedAt: '2026-11-17T12:00:00Z', evidence: evidence ? { fileName: 'comprovante-teste.pdf', contentType: 'application/pdf' } : null
});
const itemsOf = (collaboratorId: string) => collaboratorId === 'c1' ? [
  item('11111111-1111-4111-8111-111111111111', 'NR-35', 'NR-35 Trabalho em altura', 'TRAINING', 'VALID', '2027-06-30', true),
  item('22222222-2222-4222-8222-222222222222', 'ASO', 'Atestado de saúde ocupacional', 'EXAM', 'VALID', '2027-03-01'),
  item('33333333-3333-4333-8333-333333333333', 'NR-10', 'NR-10 Eletricidade', 'TRAINING', 'EXPIRED', '2026-10-01', true)
] : collaboratorId === 'c2' ? [item('44444444-4444-4444-8444-444444444444', 'ASO', 'Atestado de saúde ocupacional', 'EXAM', 'PENDING', null)] : [];
const writes: ProjectWorkflowPatch[] = [];
Object.assign(window, { documentationWrites: writes });
const sync = { status: 'OK', lastSuccessfulAt: '2026-12-08T12:00:00Z', lastAttemptAt: '2026-12-08T12:00:00Z' };

apiClient.defaults.adapter = async config => {
  const url = config.url || '';
  let data: unknown = [];
  if (url.endsWith('/collaborators/rh')) {
    data = { source: 'CONECTA', date: config.params.date, endDate: config.params.endDate, sync,
      collaborators: String(config.params.ids).split(',').map(collaboratorId => ({ collaboratorId, state: collaboratorId === 'c3' ? 'UNMAPPED' : 'AVAILABLE', items: itemsOf(collaboratorId) })) };
  } else if (/\/collaborators\/[^/]+\/rh$/.test(url)) {
    data = itemsOf(url.split('/').at(-2) || '');
  } else if (url.endsWith('/documentation/types')) {
    data = { configured: true, items: [
      { typeCode: 'NR-10', title: 'NR-10 Eletricidade', category: 'TRAINING', collaboratorCount: 14 },
      { typeCode: 'NR-33', title: 'NR-33 Espaço confinado', category: 'TRAINING', collaboratorCount: 9 },
      { typeCode: 'NR-35', title: 'NR-35 Trabalho em altura', category: 'TRAINING', collaboratorCount: 21 },
      { typeCode: 'ASO', title: 'Atestado de saúde ocupacional', category: 'EXAM', collaboratorCount: 30 },
      { typeCode: 'CNH', title: 'Carteira de habilitação', category: 'DOCUMENT', collaboratorCount: 12 }
    ] };
  } else if (url.endsWith('/documentation/projects')) {
    data = [{ projectId: 'p1', code: '9001', name: 'Obra de teste', requirements }];
  } else if (url.endsWith('/documentation/fit')) {
    data = { source: 'CONECTA', projectId: 'p1', project: { code: '9001', name: 'Obra de teste' }, date: config.params.date, endDate: config.params.endDate || config.params.date, requirements, sync,
      collaborators: [
        { collaboratorId: 'c1', name: 'Ana', role: 'Técnico', isActive: true, state: 'MAPPED', fit: true, unmet: [] },
        { collaboratorId: 'c2', name: 'Bruno', role: 'Técnico', isActive: true, state: 'MAPPED', fit: false, unmet: [{ typeCode: 'NR-35', title: 'NR-35', situation: 'MISSING' }, { typeCode: 'ASO', title: 'ASO', situation: 'PENDING' }] },
        { collaboratorId: 'c3', name: 'Carla', role: 'Técnico', isActive: true, state: 'UNMAPPED', fit: false, unmet: requirements.map(entry => ({ typeCode: entry.typeCode, title: entry.title, situation: 'MISSING' })) }
      ] };
  } else if (url.endsWith('/colaboradores-aptos')) {
    data = { date: '2026-12-08', hasWorkflow: true, requirements, sync, evaluatedCount: 3, unmappedCount: 1, collaborators: [{ collaboratorId: 'c1', name: 'Ana', role: 'Técnico' }] };
  } else if (url.endsWith('/collaborators')) data = people;
  return { config, status: 200, statusText: 'OK', headers: {}, data };
};

function Fixture() {
  const [ids, setIds] = useState<string[]>([]);
  const [periods, setPeriods] = useState<Array<{ collaboratorId: string; mobilizationDate: string; demobilizationDate: string }>>([]);
  const [documents, setDocuments] = useState<CollaboratorDocumentRequirement[] | null>(null);
  const [version, setVersion] = useState(1);
  const workflow = { version, permissions: { canEdit: true }, collaboratorDocumentRequirements: documents } as unknown as ProjectWorkflow;
  return <main className="fv-ds efetivo-page efetivo-page-v2 project-workflow-modal" style={{ maxWidth: 1100, margin: '1rem auto', padding: '1rem', display: 'grid', gap: '1.5rem' }}>
    <h1>Documentação exigida dos colaboradores</h1>
    <section data-fixture="table" data-efetivo-collaborators><h2>Tabela abaixo do nome</h2>
      {/* Mesma marcação da lista de Efetivo › Colaboradores: a tabela fica na linha expandida, com colSpan. */}
      <div className="efetivo-table-wrap"><table className="efetivo-table efetivo-planning-table">
        <thead><tr>{['Colaborador', 'Função', 'Habilidades', 'Situação', 'Alocação 90d', 'Admissão', 'Alerta', 'Ações'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>
          <tr className="selected" aria-expanded="true"><td data-label="Colaborador"><strong>Ana</strong></td><td data-label="Função">Técnico</td><td data-label="Habilidades">—</td><td data-label="Situação">Livre</td><td data-label="Alocação 90d">0%</td><td data-label="Admissão">Não informada</td><td data-label="Alerta">—</td><td data-label="Ações">Somente leitura</td></tr>
          <tr className="efetivo-collaborator-documents-row" data-collaborator-documents="c1"><td colSpan={8}><ConectaCompliancePanel collaboratorId="c1" date="2026-12-08" layout="table" requiredDocuments={requirements} /></td></tr>
        </tbody>
      </table></div>
    </section>
    <section data-fixture="chips" style={{ maxWidth: 300 }}><h2>Balão do quadro</h2><CollaboratorDocumentChips collaboratorId="c1" date="2026-12-08" /></section>
    <section data-fixture="profile"><h2>Aba do diálogo</h2><CollaboratorDocumentsAndSkills collaboratorId="c1" skillLevels={people[0].skillLevels} date="2026-12-08" endDate="2026-12-20" projectId="p1" /></section>
    <section data-fixture="workflow"><h2>Aguardando planejamento</h2>
      <ProjectWorkflowCollaboratorDocuments workflow={workflow} saving={false} onPatch={payload => {
        writes.push(payload);
        if (payload.action === 'collaborator_documents') { setDocuments(payload.items); setVersion(current => current + 1); }
      }} />
    </section>
    <section data-fixture="team"><h2>Seleção da equipe</h2>
      <MissionTeamSelector mission={null} projectId="p1" roles={[role]} selectedIds={ids} allocationPeriods={periods} startDate="2026-12-08" endDate="2026-12-20" loading={false} disabled={false}
        onChange={next => setIds(next)} onAllocationPeriodsChange={setPeriods} />
    </section>
    <section data-fixture="apt"><h2>Acompanhamento</h2><ProjectAptCollaboratorsButton projectId="p1" projectCode="9001" /></section>
    <output data-test-writes>{JSON.stringify(writes)}</output>
  </main>;
}

const root = createRoot(document.getElementById('root')!);
root.render(<React.StrictMode><ThemeProvider><QueryClientProvider client={new QueryClient()}><Fixture /></QueryClientProvider></ThemeProvider></React.StrictMode>);
