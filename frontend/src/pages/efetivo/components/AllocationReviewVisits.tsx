import { useMutation } from '@tanstack/react-query';

import { linkAllocationReviewVisit, unlinkAllocationReviewVisit, type ReviewProject, type ReviewVisit, type ReviewVisitProject } from '../../../api/allocationReview';
import { Alert, Badge, Button, Select } from '../../../components/ui/ds';
import { useConfirmDialog } from '../../../components/ui/useConfirmDialog';
import { useToast } from '../../../components/ui/ToastContext';
import { formatDayMonth } from './allocationReviewPresentation';

interface Props {
  visits: ReviewVisit[];
  failed: boolean;
  projects: ReviewProject[];
  onChanged: () => Promise<void>;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const projectLabel = (project: ReviewVisitProject) => `${project.code} · ${project.clientName || project.name}`;

function periodLabel(visit: ReviewVisit) {
  const period = visit.firstDay === visit.lastDay
    ? formatDayMonth(visit.firstDay)
    : `${formatDayMonth(visit.firstDay)} a ${formatDayMonth(visit.lastDay)}`;
  return `${period} · ${plural(visit.dayCount, 'dia', 'dias')} · ${plural(visit.collaboratorCount, 'colaborador', 'colaboradores')}`;
}

// Visitas técnicas sem missão (de qualquer semana) e as vinculadas há pouco, com como desfazer.
export function AllocationReviewVisits({ visits, failed, projects, onChanged }: Props) {
  const toast = useToast();
  const { confirm, confirmDialog } = useConfirmDialog('design-system');
  const change = useMutation({
    mutationFn: ({ visit, projectId }: { visit: ReviewVisit; projectId: string | null }) => (
      projectId ? linkAllocationReviewVisit(visit.id, projectId) : unlinkAllocationReviewVisit(visit.id)
    ),
    onSuccess: async (_, { projectId }) => {
      await onChanged();
      toast(projectId ? 'Visita vinculada à missão.' : 'Vínculo desfeito. A visita voltou a ficar sem missão.', 'success');
    },
    onError: async (error: Error) => {
      toast(error.message || 'Não foi possível alterar o vínculo.', 'error');
      await onChanged();
    }
  });

  if (failed) return <Alert tone="warning">Não foi possível carregar as visitas técnicas sem missão. Atualize a página para tentar de novo.</Alert>;
  if (!visits.length) return null;
  const waiting = visits.filter(visit => !visit.project).length;
  const linked = visits.length - waiting;
  const needsAttention = visits.some(visit => visit.suggestions.length || visit.linkSource === 'AUTO');

  async function link(visit: ReviewVisit, project: ReviewVisitProject) {
    const ok = await confirm({
      title: `Vincular à missão ${project.code}?`,
      description: `As horas de ${plural(visit.dayCount, 'dia', 'dias')} da visita “${visit.name}” passam para ${projectLabel(project)} quando a linha estiver conferida, inclusive em semanas já fechadas.`,
      confirmLabel: 'Vincular',
      danger: false
    });
    if (ok) change.mutate({ visit, projectId: project.id });
  }

  async function unlink(visit: ReviewVisit) {
    const ok = await confirm({
      title: 'Desfazer o vínculo?',
      description: `As horas da visita “${visit.name}” saem da missão ${visit.project?.code}, inclusive em semanas já fechadas. O app não vincula esta visita a essa missão de novo sozinho.`,
      confirmLabel: 'Desfazer vínculo',
      danger: false
    });
    if (ok) change.mutate({ visit, projectId: null });
  }

  return (
    <details className="allocation-review-visits" open={needsAttention || undefined} data-allocation-review-visits>
      <summary>
        Visitas técnicas: {[
          waiting ? `${waiting} sem missão` : '',
          linked ? plural(linked, 'vinculada há pouco', 'vinculadas há pouco') : ''
        ].filter(Boolean).join(', ')}
      </summary>
      <ul>
        {visits.map(visit => (
          <li key={visit.id}>
            <div className="allocation-review-visits__info">
              <strong>{visit.name}</strong>
              <p>{periodLabel(visit)}</p>
            </div>
            <div className="allocation-review-visits__actions">
              {visit.project ? (
                <>
                  <Badge tone="success">{visit.linkSource === 'AUTO' ? 'Vinculada pelo app' : 'Vinculada'} à {projectLabel(visit.project)}</Badge>
                  <Button size="sm" variant="ghost" disabled={change.isPending} onClick={() => unlink(visit)}>Desfazer vínculo</Button>
                </>
              ) : (
                <>
                  {visit.suggestions.map(project => (
                    <Button key={project.id} size="sm" variant="secondary" disabled={change.isPending} title={project.name} onClick={() => link(visit, project)}>
                      Vincular à {projectLabel(project)}
                    </Button>
                  ))}
                  <Select
                    size="sm"
                    aria-label={`Escolher a missão da visita ${visit.name}`}
                    value=""
                    disabled={change.isPending}
                    onChange={event => {
                      const project = projects.find(item => item.id === event.target.value);
                      if (project) void link(visit, project);
                    }}
                  >
                    <option value="">{visit.suggestions.length ? 'Outra missão…' : 'Escolher missão…'}</option>
                    {projects.filter(project => project.isActive).map(project => (
                      <option key={project.id} value={project.id}>{project.code} · {project.clientName || project.name}</option>
                    ))}
                  </Select>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {confirmDialog}
    </details>
  );
}
