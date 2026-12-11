import { useQuery } from '@tanstack/react-query';
import { getMissionGroupCostHistory, getProjectCostHistory } from '../../api/acompanhamentoComercial';
import { Alert, Button, Card, Skeleton } from '../ui/ds';
import { acompanhamentoRefreshQueryOptions } from './acompanhamentoRefresh';
import { ProgressHistoryChart } from './ProjectDetailHistory';
import { ProjectDetailSection } from './ProjectDetailSection';
import { brl, fmtPct } from './projectDetailModel';
import './ProjectDetailOverview.css';

const compactBrl = (value: number) => value.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

/** Custo realizado acumulado por semana, no mesmo formato do histórico do avanço físico. */
export function ProjectCostHistory({ queryKey, projectId, groupId, divisionKey, plannedCost }: {
  queryKey: unknown[];
  projectId?: string;
  groupId?: string;
  divisionKey: string;
  plannedCost: number | null;
}) {
  const { data, isError, refetch } = useQuery({
    queryKey: [...queryKey, 'cost-history'],
    queryFn: () => groupId ? getMissionGroupCostHistory(groupId) : getProjectCostHistory(projectId!, divisionKey),
    ...acompanhamentoRefreshQueryOptions
  });
  const planned = plannedCost != null && plannedCost > 0 ? plannedCost : null;
  const points = data?.points.map(point => ({
    date: point.date,
    progressPct: planned ? point.cumulativeCost / planned * 100 : point.cumulativeCost
  }));
  // A escala cresce quando o gasto passa do previsto, para o estouro continuar visível.
  const peak = Math.max(0, ...(points ?? []).map(point => point.progressPct));
  const format = planned
    ? { max: Math.max(100, Math.ceil(peak / 50) * 50), seriesLabel: 'Custo', formatValue: fmtPct, formatTick: String, tipWidth: 138, axisWidth: 30 }
    : { max: peak || 1, seriesLabel: 'Custo', formatValue: brl, formatTick: compactBrl, tipWidth: 168, axisWidth: 48 };

  return <div className="acp-overview acp-detail-evolution" data-acp-cost-history>
    <div className="acp-overview-main">
      <Card padding="sm" className="acp-overview-chart">
        <ProjectDetailSection label="Histórico do custo" header={<>
          <div className="acp-overview-card-head"><div><h3>Histórico do custo</h3></div><span>Acumulado · {planned ? `% de ${brl(planned)} previstos` : 'Sem custo previsto'}</span></div>
        </>}>
          {data ? <ProgressHistoryChart points={points} height={200} format={format} />
            : isError ? <Alert tone="warning" title="Não foi possível carregar o histórico de custo."
              action={<Button size="sm" variant="secondary" onClick={() => void refetch()}>Tentar novamente</Button>} />
              : <Skeleton height={200} />}
          <p>Gasto realizado (compras, estoque, custos manuais e mão de obra) acumulado semana a semana. Passe o mouse ou use o teclado para consultar os pontos.</p>
          {data?.undatedCost ? <p>{brl(data.undatedCost)} sem data de lançamento não aparecem no gráfico.</p> : null}
        </ProjectDetailSection>
      </Card>
    </div>
  </div>;
}
