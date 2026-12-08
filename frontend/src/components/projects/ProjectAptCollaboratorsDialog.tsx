import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { getProjectAptCollaborators } from '../../api/acompanhamentoComercial';
import { Modal } from '../ui/Modal';
import { Alert, Badge, Button, DataTable, EmptyState, SearchInput, Skeleton } from '../ui/ds';
import { fmtDate, fmtDateTime } from './projectDetailModel';
import './ProjectAptCollaboratorsDialog.css';

const SYNC_WARNINGS: Record<string, string> = {
  NOT_CONFIGURED: 'A integração de RH (Conecta) não está configurada; não há como conferir a documentação.',
  ERROR: 'A última sincronização com o Conecta falhou; a documentação pode estar desatualizada.',
  STALE: 'A sincronização com o Conecta está atrasada; a documentação pode estar desatualizada.',
  UNKNOWN: 'Ainda não houve sincronização com o Conecta; a lista pode estar incompleta.'
};

/**
 * Botão e diálogo da aba Equipe do dashboard do projeto: colaboradores operacionais ativos com toda a
 * documentação exigida pelo projeto (cadastrada no fluxo de gestão do Efetivo) em dia hoje.
 */
export function ProjectAptCollaboratorsButton({ projectId, projectCode }: { projectId: string; projectCode: string }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const apt = useQuery({
    queryKey: ['project-apt-collaborators', projectId],
    queryFn: () => getProjectAptCollaborators(projectId),
    enabled: open,
    staleTime: 60_000
  });
  const data = apt.data;
  const term = search.trim().toLocaleLowerCase('pt-BR');
  const rows = (data?.collaborators || []).filter(item => !term
    || item.name.toLocaleLowerCase('pt-BR').includes(term)
    || (item.role || '').toLocaleLowerCase('pt-BR').includes(term));
  const syncWarning = data?.sync && data.sync.status !== 'OK' ? SYNC_WARNINGS[data.sync.status] : null;
  const close = () => { setOpen(false); setSearch(''); };

  const body = () => {
    if (apt.isLoading) return <div aria-busy="true" aria-label="Conferindo a documentação"><Skeleton variant="card" height={180} /></div>;
    if (apt.isError || !data) return <Alert tone="danger" title="Não foi possível conferir a documentação" action={{ label: 'Tentar novamente', onClick: () => { void apt.refetch(); } }}>Tente novamente em instantes.</Alert>;
    if (!data.hasWorkflow) return <EmptyState title="Projeto sem fluxo de gestão no Efetivo" description="A documentação exigida dos colaboradores é cadastrada no fluxo de gestão do projeto, na etapa Aguardando planejamento." />;
    if (!data.requirements.length) return <EmptyState title="Documentação exigida não cadastrada" description="Cadastre os documentos que o cliente vai exigir de cada colaborador no fluxo de gestão do projeto (Efetivo), na etapa Aguardando planejamento." />;
    return <>
      <section className="acp-apt-requirements" aria-label="Documentação exigida pelo projeto">
        <span>Documentação exigida</span>
        <ul>{data.requirements.map(item => <li key={item.typeCode} title={item.title}><Badge tone="neutral">{item.typeCode}</Badge></li>)}</ul>
      </section>
      {syncWarning ? <Alert tone="warning">{syncWarning}{data.sync?.lastSuccessfulAt ? ` Última sincronização: ${fmtDateTime(data.sync.lastSuccessfulAt)}.` : ''}</Alert> : null}
      <p className="acp-apt-summary" role="status">
        <strong>{data.collaborators.length}</strong> de {data.evaluatedCount} colaborador{data.evaluatedCount === 1 ? '' : 'es'} operacionais ativos com toda a documentação em dia em {fmtDate(data.date)}.
        {data.unmappedCount ? ` ${data.unmappedCount} sem cadastro vinculado no Conecta não ${data.unmappedCount === 1 ? 'pôde' : 'puderam'} ser conferido${data.unmappedCount === 1 ? '' : 's'}.` : ''}
      </p>
      {data.collaborators.length > 6 ? <SearchInput size="sm" label="Buscar colaborador" placeholder="Buscar por nome ou cargo" value={search} onChange={setSearch} /> : null}
      <DataTable rows={rows} getRowId={item => item.collaboratorId} ariaLabel="Colaboradores aptos para o projeto"
        density="compact" mobileBreakpoint="md"
        emptyState={term ? 'Nenhum colaborador apto para esta busca.' : 'Nenhum colaborador está com toda a documentação exigida em dia.'}
        columns={[
          { key: 'name', header: 'Nome', rowHeader: true, sortValue: item => item.name, render: item => item.name },
          { key: 'role', header: 'Cargo', sortValue: item => item.role || '', render: item => item.role || '—' }
        ]}
        mobile={{ renderItem: item => ({ title: item.name, subtitle: item.role || 'Cargo não informado' }) }}
      />
    </>;
  };

  return <>
    <Button variant="secondary" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>Colaboradores aptos</Button>
    <Modal open={open} onClose={close} appearance="design-system" size="md" panelClassName="acp-apt-modal"
      title={`Colaboradores aptos · ${projectCode}`}
      footer={<Button variant="secondary" onClick={close}>Fechar</Button>}>
      <div className="acp-apt-body">
        <p className="acp-apt-help">Aptos são os colaboradores com todos os documentos exigidos pelo projeto válidos hoje, segundo o RH (Conecta). A lista é informativa e não considera a disponibilidade de agenda.</p>
        {open ? body() : null}
      </div>
    </Modal>
  </>;
}
