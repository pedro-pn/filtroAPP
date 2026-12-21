import { Bus, Plane } from 'lucide-react';

import type { SimulationCollaborator, TransportCostResult } from '../../../api/transportSimulation';
import { Alert, Badge, Card, DataTable, Skeleton } from '../../../components/ui/ds';
import { formatDuration, formatMoney } from '../../../utils/transportSimulation';
import type { TransportMode, TransportPathCost, TransportPersonSimulation } from '../../../../../shared/modules/transport-simulation.js';

const MODE = {
  BUS: { name: 'Ônibus', icon: Bus },
  PLANE: { name: 'Avião', icon: Plane }
} as const;

/** Como a tela descreve uma opção: o trajeto entre os terminais ou que foi informada à mão. */
export interface TransportOptionLabel {
  mode: TransportMode;
  route: string;
}

interface PersonRow extends SimulationCollaborator {
  result: TransportPersonSimulation | null;
  best: TransportPathCost | null;
}

function ModeName({ mode }: { mode: TransportMode }) {
  const { name, icon: Icon } = MODE[mode];
  return <span className="transport-result__mode"><Icon size={16} aria-hidden="true" /> {name}</span>;
}

function OptionCell({ label }: { label: TransportOptionLabel | undefined }) {
  if (!label) return <>—</>;
  return (
    <span className="transport-result__option">
      <ModeName mode={label.mode} />
      <span>{label.route}</span>
    </span>
  );
}

function money(value: number | null | undefined) {
  return value === null || value === undefined ? '—' : formatMoney(value);
}

function alternativeText(row: PersonRow) {
  const alternative = row.result?.alternative;
  if (!alternative) return '—';
  return `${MODE[alternative.mode].name}: ${formatMoney(alternative.total)} (+${formatMoney(alternative.difference)})`;
}

function splitText(choices: Record<string, number>) {
  const count = (mode: TransportMode) => Object.entries(choices).filter(([key]) => key.startsWith(`${mode}:`)).reduce((sum, [, value]) => sum + value, 0);
  return (['PLANE', 'BUS'] as const).flatMap(mode => {
    const value = count(mode);
    return value ? [`${value} de ${MODE[mode].name.toLowerCase()}`] : [];
  }).join(' · ');
}

export function TransportPeopleResult({ team, result, loading, updating, pricedCount, optionCount, error, onRetry, labelFor }: {
  team: readonly SimulationCollaborator[];
  result: TransportCostResult | undefined;
  loading: boolean;
  updating: boolean;
  /** Opções com preço e tempo digitados, e o total de opções na tela. */
  pricedCount: number;
  optionCount: number;
  error: string | null;
  onRetry: () => void;
  labelFor: (key: string) => TransportOptionLabel | undefined;
}) {
  const byId = new Map((result?.people || []).map(person => [person.id, person]));
  const rows: PersonRow[] = team.map(person => {
    const personResult = byId.get(person.id) || null;
    return { ...person, result: personResult, best: personResult?.options.find(option => option.key === personResult.best) || null };
  });
  const showRates = Boolean(result?.showRates);
  // Com uma opção só não há comparação a mostrar.
  const comparable = pricedCount > 1;
  const anyTransfer = rows.some(row => row.best && row.best.transfer > 0);
  const baseline = result?.baseline ? labelFor(result.baseline.key) : undefined;

  return (
    <Card padding="md" elevation="none" className="transport-result" data-transport-result>
      <header className="transport-result__head">
        <h2>Custo da viagem por colaborador</h2>
        <p className="transport-hint">Cada um na opção mais barata para ele, somando passagem, traslado e as horas em viagem pelo custo do cargo.</p>
      </header>

      {error ? <Alert tone="danger" title="Não foi possível calcular os custos" action={{ label: 'Tentar novamente', onClick: onRetry }}>{error}</Alert> : null}
      {loading && !result ? <Skeleton variant="table-rows" lines={Math.min(Math.max(team.length, 2), 6)} label="Calculando os custos" /> : null}

      {!pricedCount ? <p className="transport-hint" role="status">Digite a passagem e o tempo de viagem de ao menos uma opção para calcular.</p> : null}
      {pricedCount && pricedCount < optionCount ? (
        <Alert tone="info">Comparação só com {pricedCount} de {optionCount} opções: as outras estão sem preço ou tempo de viagem.</Alert>
      ) : null}

      {result ? (
        <>
          <dl className="transport-result__summary" aria-busy={updating}>
            <div><dt>Custo total da equipe</dt><dd>{result.total === null ? 'Incompleto' : formatMoney(result.total)}</dd></div>
            {comparable && splitText(result.choices) ? <div><dt>Melhor opção</dt><dd>{splitText(result.choices)}</dd></div> : null}
            {comparable && result.savings !== null && baseline ? (
              <div className="transport-result__savings">
                <dt>Comparado à passagem mais barata</dt>
                <dd>{result.savings > 0
                  ? `${formatMoney(result.savings)} a menos do que mandar todos de ${MODE[baseline.mode].name.toLowerCase()} (${baseline.route})`
                  : `A passagem mais barata (${MODE[baseline.mode].name.toLowerCase()}, ${baseline.route}) já é a melhor para todos.`}</dd>
              </div>
            ) : null}
          </dl>

          <DataTable rows={rows} getRowId={row => row.id} ariaLabel="Custo da viagem por colaborador" density="compact" mobileBreakpoint="lg" updating={updating}
            columns={[
              { key: 'name', header: 'Colaborador', rowHeader: true, render: row => <span className="transport-result__person"><strong>{row.name}</strong><small>{row.role || 'Cargo não informado'}</small></span>, sortValue: row => row.name },
              ...(showRates ? [{ key: 'hourlyCost', header: 'Valor/hora', align: 'right' as const, numeric: true, render: (row: PersonRow) => money(row.hourlyCost), sortValue: (row: PersonRow) => row.hourlyCost ?? null }] : []),
              { key: 'best', header: 'Melhor opção', sortable: false, render: row => row.best ? <OptionCell label={labelFor(row.best.key)} /> : <Badge tone="warning">Sem custo do cargo</Badge> },
              { key: 'minutes', header: 'Tempo porta a porta', align: 'right', numeric: true, render: row => row.best ? formatDuration(row.best.minutes) : '—', sortValue: row => row.best?.minutes ?? null },
              { key: 'fare', header: 'Passagem', align: 'right', numeric: true, render: row => money(row.best?.fare), sortValue: row => row.best?.fare ?? null },
              ...(anyTransfer ? [{ key: 'transfer', header: 'Traslado', align: 'right' as const, numeric: true, render: (row: PersonRow) => money(row.best?.transfer), sortValue: (row: PersonRow) => row.best?.transfer ?? null }] : []),
              ...(showRates ? [{ key: 'labor', header: 'Horas em viagem', align: 'right' as const, numeric: true, render: (row: PersonRow) => money(row.best?.labor), sortValue: (row: PersonRow) => row.best?.labor ?? null }] : []),
              { key: 'total', header: 'Custo total', align: 'right', numeric: true, render: row => <strong>{money(row.result?.total)}</strong>, sortValue: row => row.result?.total ?? null },
              { key: 'alternative', header: 'Outro modal', align: 'right', sortable: false, render: alternativeText }
            ]}
            mobile={{ renderItem: row => ({
              title: row.name,
              subtitle: row.role || 'Cargo não informado',
              status: row.best ? <Badge tone="success">{MODE[row.best.mode].name}</Badge> : <Badge tone="warning">Sem custo do cargo</Badge>,
              value: money(row.result?.total),
              metadata: [
                ...(row.best ? [{ label: 'Opção', value: labelFor(row.best.key)?.route ?? '—' }] : []),
                ...(showRates ? [{ label: 'Valor/hora', value: money(row.hourlyCost) }] : []),
                { label: 'Tempo porta a porta', value: row.best ? formatDuration(row.best.minutes) : '—' },
                { label: 'Passagem', value: money(row.best?.fare) },
                ...(anyTransfer ? [{ label: 'Traslado', value: money(row.best?.transfer) }] : []),
                ...(showRates ? [{ label: 'Horas em viagem', value: money(row.best?.labor) }] : []),
                { label: 'Outro modal', value: alternativeText(row) }
              ]
            }) }} />
        </>
      ) : null}
    </Card>
  );
}
