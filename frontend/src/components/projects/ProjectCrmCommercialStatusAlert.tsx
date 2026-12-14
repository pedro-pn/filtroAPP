import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  acknowledgeProjectCrmCommercialStatus,
  getProjectCrmCommercialStatus,
  setProjectTrackingState,
  type CrmCommercialStatusCode,
  type ProjectCrmCommercialStatus
} from '../../api/acompanhamentoComercial';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Alert, Button } from '../ui/ds';
import { fmtDate, fmtDateTime, mutationErrorMessage } from './projectDetailModel';

const WHAT_HAPPENED: Record<Exclude<CrmCommercialStatusCode, 'WON'>, string> = {
  LOST: 'A venda desta missão foi marcada como perdida no Prisma',
  DISCARDED: 'A oportunidade desta missão foi descartada no Prisma',
  REOPENED: 'A venda desta missão foi reaberta no Prisma e voltou para negociação',
  POSTPONED: 'A venda desta missão foi adiada no Prisma',
  CANCELLED: 'A missão foi cancelada no Prisma',
  DELETED: 'A oportunidade desta missão foi excluída no Prisma'
};

function happened(status: ProjectCrmCommercialStatus) {
  const text = status.status === 'WON' ? status.label : WHAT_HAPPENED[status.status];
  return status.changedAt ? `${text} em ${fmtDate(status.changedAt)}.` : `${text}.`;
}

// Aviso do detalhe do projeto quando a venda deixa de valer no Prisma depois da criação do
// projeto. Nada é arquivado sozinho: o gestor escolhe arquivar ou manter.
export function ProjectCrmCommercialStatusAlert({ projectId, canManage = false }: { projectId: string; canManage?: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = ['project-crm-commercial-status', projectId];
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data } = useQuery({ queryKey, queryFn: () => getProjectCrmCommercialStatus(projectId), staleTime: 60_000 });
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey }),
    queryClient.invalidateQueries({ queryKey: ['project-cards'] }),
    queryClient.invalidateQueries({ queryKey: ['commercial-dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['project-detail'] })
  ]);
  const keep = useMutation({
    mutationFn: (status: Exclude<CrmCommercialStatusCode, 'WON'>) => acknowledgeProjectCrmCommercialStatus(projectId, status),
    onSuccess: async () => { setError(null); await refresh(); },
    onError: (failure: unknown) => setError(mutationErrorMessage(failure, 'Não foi possível registrar a decisão.'))
  });
  const archive = useMutation({
    mutationFn: () => setProjectTrackingState(projectId, { archived: true }),
    onSuccess: async () => { setArchiveOpen(false); setError(null); await refresh(); },
    onError: (failure: unknown) => setError(mutationErrorMessage(failure, 'Não foi possível arquivar o projeto.'))
  });

  const status = data?.commercialStatus;
  if (!status || status.status === 'WON') return null;
  const reason = status.reason ? <> Motivo informado: <strong>{status.reason}</strong>.</> : null;
  const prismaLink = status.externalUrl
    ? <> <a href={status.externalUrl} target="_blank" rel="noreferrer">Abrir no Prisma</a></> : null;

  if (!status.pendingReview || data.archived) {
    const decision = data.archived ? 'O projeto está arquivado.'
      : status.acknowledged ? `Mantido${status.acknowledged.by ? ` por ${status.acknowledged.by}` : ''} em ${fmtDateTime(status.acknowledged.at)}.` : null;
    return (
      <Alert tone="info" title={status.label} data-acp-crm-status>
        {happened(status)}{reason} {decision}{prismaLink}
      </Alert>
    );
  }

  const busy = keep.isPending || archive.isPending;
  return (
    <>
      <Alert
        tone={status.status === 'REOPENED' || status.status === 'POSTPONED' ? 'warning' : 'danger'}
        title={status.label}
        data-acp-crm-status
        action={canManage ? (
          <span className="acp-crm-status-actions">
            <Button type="button" size="sm" variant="secondary" disabled={busy}
              onClick={() => { setError(null); setArchiveOpen(true); }}>Arquivar projeto</Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy}
              onClick={() => { if (status.status !== 'WON') keep.mutate(status.status); }}>
              {keep.isPending ? 'Salvando…' : 'Manter projeto'}
            </Button>
          </span>
        ) : undefined}
      >
        {happened(status)}{reason} O projeto continua ativo aqui até um gestor decidir se ele deve ser arquivado.{prismaLink}
        {error && !archiveOpen ? <><br /><strong>{error}</strong></> : null}
      </Alert>
      <ConfirmDialog
        appearance="design-system"
        open={archiveOpen}
        errorMessage={error}
        confirmDisabled={archive.isPending}
        title="Arquivar no acompanhamento"
        description="O projeto irá para a aba Arquivados somente no Acompanhamento. Relatórios permanecerá inalterado."
        highlight={status.missionNumber ? `Missão ${status.missionNumber}` : undefined}
        confirmLabel={archive.isPending ? 'Salvando…' : 'Arquivar'}
        cancelLabel="Cancelar"
        danger={false}
        onConfirm={() => { if (!archive.isPending) archive.mutate(); }}
        onCancel={() => { if (!archive.isPending) setArchiveOpen(false); }}
      />
    </>
  );
}
