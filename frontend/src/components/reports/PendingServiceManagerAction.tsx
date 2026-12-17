import { useState } from 'react';

import { useReportMutations } from '../../hooks/useReports';
import type { ReportSummary } from '../../types/domain';
import { isReportSignatureLocked } from '../../utils/ongoingServices';
import { normalizeServiceType } from '../../utils/reportServicePayload';
import { Button } from '../ui/ds';
import { ReasonDialog } from '../ui/ReasonDialog';
import { useToast } from '../ui/ToastContext';
import { useConfirmDialog } from '../ui/useConfirmDialog';
import { serviceTypeLabels } from './serviceTypes';

// Mesmo limite do backend (lib/reports/service-closure.js).
const MAX_REASON_LENGTH = 500;

interface PendingServiceManagerActionProps {
  report: ReportSummary;
  service: NonNullable<ReportSummary['services']>[number];
}

// Ação do administrador sobre um serviço em andamento. Com o RDO de origem editável, exclui o
// serviço; com o RDO já assinado, que não muda mais, encerra a pendência sem tocar no documento.
export function PendingServiceManagerAction({ report, service }: PendingServiceManagerActionProps) {
  const showToast = useToast();
  const { deleteService, closePendingService } = useReportMutations();
  const { confirm, confirmDialog } = useConfirmDialog();
  const [closing, setClosing] = useState(false);
  const rdoNumber = report.sequenceNumber || '---';

  async function handleDelete() {
    const confirmed = await confirm({
      title: 'Excluir serviço em andamento?',
      description: 'O serviço é removido do RDO de origem e deixa de aparecer como pendente para todos os usuários do projeto.',
      highlight: `${serviceTypeLabels[normalizeServiceType(service.serviceType || '')] || service.serviceType} · RDO ${rdoNumber}`,
      confirmLabel: 'Excluir serviço'
    });
    if (!confirmed) return;
    try {
      await deleteService.mutateAsync({ reportId: report.id, serviceId: service.id });
      showToast('Serviço excluído.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Não foi possível excluir o serviço.', 'error');
    }
  }

  async function handleClose(reason: string) {
    try {
      await closePendingService.mutateAsync({ reportId: report.id, serviceId: service.id, reason });
      showToast('Pendência encerrada.', 'success');
      setClosing(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Não foi possível encerrar a pendência.', 'error');
    }
  }

  if (!isReportSignatureLocked(report)) {
    return (
      <>
        <Button variant="danger" size="sm" type="button" disabled={deleteService.isPending} onClick={() => void handleDelete()}>Excluir</Button>
        {confirmDialog}
      </>
    );
  }

  return (
    <>
      <Button variant="danger" size="sm" type="button" disabled={closePendingService.isPending} onClick={() => setClosing(true)}>Encerrar pendência</Button>
      <ReasonDialog
        open={closing}
        title="Encerrar pendência do serviço?"
        description={`O serviço sai da lista de serviços em andamento para todos. O RDO ${rdoNumber}, já assinado, não muda, e nada entra no avanço do projeto. Se o serviço for retomado, lance-o de novo em um RDO.`}
        label="Motivo"
        confirmLabel="Encerrar pendência"
        requiredMessage="Informe o motivo do encerramento."
        maxLength={MAX_REASON_LENGTH}
        isSubmitting={closePendingService.isPending}
        appearance="design-system"
        onCancel={() => setClosing(false)}
        onConfirm={reason => void handleClose(reason)}
      />
    </>
  );
}
