import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import {
  decideMaintenanceEdit,
  downloadMaintenanceAttachment,
  listMaintenanceEdits,
  type MaintenanceAttachment,
  type MaintenanceEditDecision,
  type MaintenanceEditRequest,
  type MaintenanceEditTarget
} from '../../api/operationalReports';
import { ReasonDialog } from '../ui/ReasonDialog';
import { useToast } from '../ui/ToastContext';
import { Alert, Button, Card, StatusPill } from '../ui/ds';
import './MaintenanceEditTrail.css';

const statusLabels: Record<MaintenanceEditRequest['status'], string> = {
  PENDING: 'Aguardando aprovação',
  APPROVED: 'Aprovada',
  REJECTED: 'Recusada',
  CANCELED: 'Cancelada'
};

const decisionToasts: Record<MaintenanceEditDecision, string> = {
  APPROVED: 'Edição aprovada.',
  REJECTED: 'Edição recusada.',
  CANCELED: 'Edição cancelada.'
};

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const when = (value: string) => dateTime.format(new Date(value));

function errorMessage(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível concluir. Tente novamente.';
}

function EditDetails({ edit }: { edit: MaintenanceEditRequest }) {
  return (
    <>
      <div className="maintenance-edit__head">
        <StatusPill
          status={edit.status}
          label={statusLabels[edit.status]}
          toneMap={{ pending: 'warning', approved: 'success', rejected: 'danger', canceled: 'neutral' }}
        />
        <p className="maintenance-edit__meta">
          Editado por {edit.requestedByName} em {when(edit.createdAt)}
          {edit.decidedAt && edit.decidedByName
            ? ` · ${statusLabels[edit.status].toLowerCase()} por ${edit.decidedByName} em ${when(edit.decidedAt)}`
            : ''}
        </p>
      </div>
      {edit.decisionNotes ? (
        <p className="maintenance-edit__meta"><strong>Observação:</strong> {edit.decisionNotes}</p>
      ) : null}
      <ul className="maintenance-edit__changes" aria-label="Alterações">
        {edit.changes.map(change => (
          <li key={change.field}>
            <strong>{change.field}</strong>
            <dl className="maintenance-edit__values">
              <div><dt>Antes</dt><dd>{change.before || '—'}</dd></div>
              <div><dt>Depois</dt><dd>{change.after || '—'}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Edição aguardando decisão (com as ações) e o histórico das já decididas. */
export function MaintenanceEditTrail({
  target,
  recordId,
  canReview,
  userId
}: {
  target: MaintenanceEditTarget;
  recordId: string;
  canReview: boolean;
  userId?: string;
}) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const editsQuery = useQuery({
    queryKey: ['operational-reports', 'edits', target, recordId],
    queryFn: () => listMaintenanceEdits(target, recordId)
  });
  const decision = useMutation({
    mutationFn: ({ id, status, notes }: { id: string; status: MaintenanceEditDecision; notes?: string }) =>
      decideMaintenanceEdit(id, status, notes),
    onSuccess: (record, { status }) => {
      setRejecting(false);
      if (status === 'APPROVED' && record.status !== 'APPROVED') {
        showToast('Edição aprovada, mas o PDF não foi gerado. Use “Gerar PDF” para tentar de novo.', 'error');
      } else {
        showToast(decisionToasts[status], 'success');
      }
    },
    onError: error => {
      setRejecting(false);
      showToast(errorMessage(error), 'error');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['operational-reports'] })
  });
  const photo = useMutation({
    mutationFn: (item: MaintenanceAttachment) => downloadMaintenanceAttachment(item),
    onError: () => showToast('Não foi possível baixar a foto.', 'error')
  });

  if (editsQuery.isError) {
    return <Alert tone="danger">Não foi possível carregar o histórico de edições.</Alert>;
  }
  const edits = editsQuery.data || [];
  const pending = edits.find(item => item.status === 'PENDING');
  const decided = edits.filter(item => item.status !== 'PENDING');
  const busy = decision.isPending;

  return (
    <>
      {pending ? (
        <Card title="Edição aguardando aprovação" padding="md">
          <div className="maintenance-edit">
            <p className="maintenance-edit__meta">
              A versão publicada e o PDF atual continuam valendo até a decisão.
            </p>
            <EditDetails edit={pending} />
            {pending.photos.length ? (
              <div className="maintenance-edit__actions">
                {pending.photos.map((item, index) => (
                  <Button
                    key={item.id}
                    size="sm"
                    variant="secondary"
                    disabled={photo.isPending}
                    onClick={() => photo.mutate(item)}
                  >
                    Baixar foto nova {index + 1}
                  </Button>
                ))}
              </div>
            ) : null}
            <div className="maintenance-edit__actions">
              {canReview ? (
                <>
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() => decision.mutate({ id: pending.id, status: 'APPROVED' })}
                  >
                    {busy ? 'Salvando…' : 'Aprovar edição'}
                  </Button>
                  <Button variant="danger" disabled={busy} onClick={() => setRejecting(true)}>
                    Recusar edição
                  </Button>
                </>
              ) : null}
              {pending.requestedByUserId === userId ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => decision.mutate({ id: pending.id, status: 'CANCELED' })}
                >
                  Cancelar edição
                </Button>
              ) : null}
            </div>
          </div>
          <ReasonDialog
            appearance="design-system"
            open={rejecting}
            title="Recusar edição"
            description="A manutenção continua como está. O autor recebe o motivo."
            label="Motivo"
            confirmLabel="Recusar"
            requiredMessage="Informe o motivo da recusa."
            isSubmitting={busy}
            onCancel={() => setRejecting(false)}
            onConfirm={notes => decision.mutate({ id: pending.id, status: 'REJECTED', notes })}
          />
        </Card>
      ) : null}
      {decided.length ? (
        <Card title="Histórico de edições" padding="md">
          {decided.map(edit => (
            <div className="maintenance-edit" key={edit.id}><EditDetails edit={edit} /></div>
          ))}
        </Card>
      ) : null}
    </>
  );
}
