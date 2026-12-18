import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  getTransportSimulationConfig,
  listSimulationCollaborators,
  locateTransportTrip,
  searchTransportTickets,
  type TransportLocation
} from '../../../api/transportSimulation';
import { Alert, Badge, Button, Card, DataTable, EmptyState, Field, Input, SearchInput, Skeleton } from '../../../components/ui/ds';
import { useUsefulQueryContent } from '../../../observability/useUsefulContent';
import { todayDateOnly } from '../../../utils/calendarGrid';
import { createSearchMatcher } from '../../../utils/search';
import { draftFields, emptyDraft, fieldsToTrip, formatDuration, formatMoney, invalidFields, type TransportDraft, type TransportDraftField } from '../../../utils/transportSimulation';
import { DEFAULT_WAIT_MINUTES, bestTicketIndex, compareTransport, type TransportMode, type TransportVerdict } from '../../../../../shared/modules/transport-simulation.js';
import { TransportAddressField } from './TransportAddressField';
import { TransportModeCard } from './TransportModeCard';
import './TransportSimulationBoard.css';

const addressSchema = z.object({ address: z.string().trim().min(3, 'Informe o endereço.'), placeId: z.string() });
const tripFormSchema = z.object({
  origin: addressSchema,
  destination: addressSchema,
  date: z.string().min(1, 'Informe a data da viagem.').refine(value => !value || value >= todayDateOnly(), 'A data da viagem já passou.')
});
type TripForm = z.infer<typeof tripFormSchema>;

const MODE_NAME: Record<TransportMode, string> = { BUS: 'ônibus', PLANE: 'avião' };
// Cada busca gasta cota e leva até um minuto: só repete quando o usuário pede.
const ON_DEMAND = { staleTime: Infinity, gcTime: 30 * 60_000, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;

function place(location: TransportLocation) {
  return location.city && location.state ? `${location.city}/${location.state}` : location.address;
}

function verdictText(verdict: TransportVerdict) {
  if (verdict.cheaper === null) return '—';
  if (verdict.cheaper === 'TIE') return 'Mesmo custo';
  return verdict.cheaper === 'BUS' ? 'Ônibus' : 'Avião';
}

function verdictTone(verdict: TransportVerdict) {
  return verdict.cheaper && verdict.cheaper !== 'TIE' ? 'success' : 'neutral';
}

export function TransportSimulationBoard() {
  const { control, register, handleSubmit, watch, formState: { errors } } = useForm<TripForm>({
    resolver: zodResolver(tripFormSchema),
    defaultValues: { origin: { address: '', placeId: '' }, destination: { address: '', placeId: '' }, date: '' }
  });
  const [submitted, setSubmitted] = useState<TripForm | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<TransportMode, TransportDraft>>(() => ({
    BUS: emptyDraft(DEFAULT_WAIT_MINUTES.BUS),
    PLANE: emptyDraft(DEFAULT_WAIT_MINUTES.PLANE)
  }));

  const formDate = watch('date');
  const rateDate = /^20\d{2}-\d{2}-\d{2}$/.test(formDate) ? formDate : todayDateOnly();
  const config = useQuery({ queryKey: ['transport-simulation-config'], queryFn: getTransportSimulationConfig, staleTime: 5 * 60_000 });
  const collaborators = useQuery({
    queryKey: ['efetivo-transport-simulation-collaborators', rateDate],
    queryFn: () => listSimulationCollaborators(rateDate),
    placeholderData: previous => previous,
    staleTime: 60_000
  });
  useUsefulQueryContent('efetivo:transporte', 'TransportSimulationBoard', [collaborators]);

  const trip = useQuery({
    queryKey: ['transport-simulation-trip', submitted?.origin, submitted?.destination],
    queryFn: () => locateTransportTrip({ origin: submitted!.origin, destination: submitted!.destination }),
    enabled: Boolean(submitted),
    ...ON_DEMAND
  });
  const ticketQuery = (mode: TransportMode) => ({
    queryKey: ['transport-simulation-tickets', mode, submitted],
    queryFn: () => searchTransportTickets(mode, submitted!.date, { origin: submitted!.origin, destination: submitted!.destination }),
    enabled: Boolean(submitted && trip.isSuccess && config.data?.tickets),
    ...ON_DEMAND
  });
  const busTickets = useQuery(ticketQuery('BUS'));
  const planeTickets = useQuery(ticketQuery('PLANE'));
  const queries = { BUS: busTickets, PLANE: planeTickets };

  const team = useMemo(() => {
    const byId = new Map((collaborators.data || []).map(person => [person.id, person]));
    return selectedIds.flatMap(id => byId.get(id) || []);
  }, [collaborators.data, selectedIds]);
  const visible = useMemo(() => {
    const matches = createSearchMatcher(search);
    return (collaborators.data || []).filter(person => !search.trim() || matches([person.name, person.role || '']));
  }, [collaborators.data, search]);
  const withoutRate = team.filter(person => !person.hourlyCost);

  const modeState = (mode: TransportMode) => {
    const query = queries[mode];
    const draft = drafts[mode];
    const options = query.data?.options || [];
    const selectedIndex = draft.choice ?? bestTicketIndex(options, team);
    const fields = draftFields(draft, options[selectedIndex]);
    return {
      selectedIndex,
      fields,
      invalid: invalidFields(fields),
      trip: fieldsToTrip(fields),
      tickets: {
        searched: query.isSuccess,
        loading: query.isFetching || (Boolean(submitted) && trip.isFetching && Boolean(config.data?.tickets)),
        error: query.isError ? query.error.message : null,
        options
      }
    };
  };
  const modes = { BUS: modeState('BUS'), PLANE: modeState('PLANE') };
  const comparison = compareTransport({ collaborators: team, trips: { BUS: modes.BUS.trip, PLANE: modes.PLANE.trip } });
  const bothModes = Boolean(comparison.modes.BUS && comparison.modes.PLANE);

  const updateDraft = (mode: TransportMode, patch: Partial<TransportDraft>) => setDrafts(current => ({ ...current, [mode]: { ...current[mode], ...patch } }));
  const submit = handleSubmit(values => {
    // Nova viagem: descarta escolhas e ajustes da anterior, menos a espera, que é preferência de quem simula.
    if (JSON.stringify(values) !== JSON.stringify(submitted)) {
      setDrafts(current => ({ BUS: { ...emptyDraft(0), wait: current.BUS.wait }, PLANE: { ...emptyDraft(0), wait: current.PLANE.wait } }));
      setSubmitted(values);
      return;
    }
    if (trip.isError) void trip.refetch();
    for (const query of [busTickets, planeTickets]) if (query.isError) void query.refetch();
  });
  const toggle = (id: string, checked: boolean) => setSelectedIds(current => checked ? [...current, id] : current.filter(item => item !== id));
  const searching = trip.isFetching || busTickets.isFetching || planeTickets.isFetching;
  const rows = team.map((person, index) => ({ ...person, ...comparison.people[index] }));

  return (
    <div className="transport-simulation">
      <div className="transport-simulation__inputs">
        <Card padding="md" elevation="none" data-transport-trip>
          <form className="transport-trip" onSubmit={event => void submit(event)} noValidate>
            <h2>Deslocamento</h2>
            <Controller control={control} name="origin" render={({ field }) => (
              <TransportAddressField id="transport-origin" label="Origem" value={field.value} onChange={field.onChange} error={errors.origin?.address?.message} suggestionsEnabled={Boolean(config.data?.maps)} />
            )} />
            <Controller control={control} name="destination" render={({ field }) => (
              <TransportAddressField id="transport-destination" label="Destino" value={field.value} onChange={field.onChange} error={errors.destination?.address?.message} suggestionsEnabled={Boolean(config.data?.maps)} />
            )} />
            <Field id="transport-date" label="Data da viagem" required errorText={errors.date?.message}>
              <Input id="transport-date-control" type="date" min={todayDateOnly()} {...register('date')} />
            </Field>
            {config.data && !config.data.maps ? (
              <Alert tone="info">A busca de endereços e passagens está desligada neste servidor. Preencha as passagens e os tempos à mão.</Alert>
            ) : (
              <Button type="submit" variant="primary" loading={searching} disabled={!config.data}>{searching ? 'Buscando…' : 'Buscar passagens'}</Button>
            )}
            {config.data?.maps && !config.data.tickets ? <Alert tone="info">A busca de passagens está desligada neste servidor. Os endereços são localizados, e os valores ficam para preencher à mão.</Alert> : null}
            {trip.isError ? <Alert tone="danger" title="Não foi possível localizar a viagem">{trip.error.message}</Alert> : null}
            {trip.data ? (
              <div className="transport-trip__result" role="status">
                <strong>{place(trip.data.origin)} → {place(trip.data.destination)}</strong>
                {trip.data.road ? <span>{trip.data.road.km.toLocaleString('pt-BR')} km por estrada, {formatDuration(trip.data.road.minutes)} de carro sem paradas</span> : null}
              </div>
            ) : null}
            {trip.data ? [trip.data.origin, trip.data.destination].map((location, index) => location.warning ? <Alert tone="warning" key={index}>{location.warning}</Alert> : null) : null}
          </form>
        </Card>

        <Card padding="md" elevation="none" data-transport-team>
          <section className="transport-team" aria-label="Equipe">
            <header>
              <h2>Equipe</h2>
              <span role="status">{team.length === 1 ? '1 selecionado' : `${team.length} selecionados`}</span>
              {team.length ? <Button variant="link" size="sm" onClick={() => setSelectedIds([])}>Limpar</Button> : null}
            </header>
            <SearchInput size="sm" label="Buscar por nome ou cargo" placeholder="Buscar por nome ou cargo" value={search} onChange={setSearch} />
            {collaborators.isLoading ? <Skeleton variant="table-rows" lines={5} label="Carregando colaboradores" />
              : collaborators.isError ? <Alert tone="danger" title="Não foi possível carregar os colaboradores" action={{ label: 'Tentar novamente', onClick: () => void collaborators.refetch() }} />
                : visible.length ? (
                  <ul className="transport-team__list">
                    {visible.map(person => (
                      <li key={person.id}>
                        <label>
                          <input type="checkbox" checked={selectedIds.includes(person.id)} onChange={event => toggle(person.id, event.target.checked)} />
                          <span className="transport-team__person"><strong>{person.name}</strong><small>{person.role || 'Cargo não informado'}</small></span>
                          <span className="transport-team__rate">{person.hourlyCost ? `${formatMoney(person.hourlyCost)}/h` : 'Sem valor-hora'}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState title="Nenhum colaborador encontrado" description="Confira a busca por nome ou cargo." />}
          </section>
        </Card>
      </div>

      {withoutRate.length ? (
        <Alert tone="warning" title="Comparação incompleta">
          {withoutRate.map(person => person.name).join(', ')}: o cargo não tem parâmetros de custo na data. Cadastre em Acompanhamento › Custo ou remova da equipe para comparar o total.
        </Alert>
      ) : null}
      {comparison.cheaper ? (
        <Alert tone="success" data-transport-verdict title={comparison.cheaper === 'TIE'
          ? 'Ônibus e avião têm o mesmo custo total.'
          : `De ${MODE_NAME[comparison.cheaper]} a equipe gasta ${formatMoney(comparison.difference || 0)} a menos.`}>
          Ônibus: {formatMoney(comparison.modes.BUS?.total || 0)} · Avião: {formatMoney(comparison.modes.PLANE?.total || 0)}, com passagem, traslados e horas em viagem.
        </Alert>
      ) : null}

      <div className="transport-simulation__modes" data-transport-modes>
        {(['BUS', 'PLANE'] as const).map(mode => (
          <TransportModeCard key={mode} mode={mode} tickets={modes[mode].tickets} selectedIndex={modes[mode].selectedIndex} fields={modes[mode].fields}
            invalid={modes[mode].invalid} cost={comparison.modes[mode]} teamSize={team.length} cheapest={comparison.cheaper === mode}
            onSelect={choice => updateDraft(mode, { choice, fare: undefined, travel: undefined, transfer: undefined })}
            onFieldChange={(field: TransportDraftField, value) => updateDraft(mode, { [field]: value })}
            onRetry={() => void queries[mode].refetch()} />
        ))}
      </div>

      {team.length && bothModes ? (
        <Card padding="md" elevation="none" className="transport-people">
          <h2>Custo por colaborador</h2>
          <DataTable rows={rows} getRowId={row => row.id} ariaLabel="Custo da viagem por colaborador" density="compact" mobileBreakpoint="md"
            columns={[
              { key: 'name', header: 'Colaborador', rowHeader: true, render: row => row.name },
              { key: 'role', header: 'Cargo', render: row => row.role || '—' },
              { key: 'hourlyCost', header: 'Valor/hora', align: 'right', render: row => row.hourlyCost ? formatMoney(row.hourlyCost) : '—' },
              { key: 'bus', header: 'Ônibus', align: 'right', render: row => row.bus === null ? '—' : formatMoney(row.bus) },
              { key: 'plane', header: 'Avião', align: 'right', render: row => row.plane === null ? '—' : formatMoney(row.plane) },
              { key: 'cheaper', header: 'Mais barato', sortable: false, render: row => <PersonVerdict verdict={row} /> }
            ]}
            mobile={{ renderItem: row => ({
              title: row.name,
              subtitle: row.role || 'Cargo não informado',
              status: <Badge tone={verdictTone(row)}>{verdictText(row)}</Badge>,
              metadata: [
                { label: 'Ônibus', value: row.bus === null ? '—' : formatMoney(row.bus) },
                { label: 'Avião', value: row.plane === null ? '—' : formatMoney(row.plane) },
                { label: 'Diferença', value: row.difference === null ? '—' : formatMoney(row.difference) }
              ]
            }) }} />
        </Card>
      ) : null}
      <p className="transport-hint">
        Horas em viagem pelo valor-hora do cargo em viagem, sem hora extra. Preços pesquisados na web por IA: confira na fonte antes de comprar. Endereços e rotas: Google Maps. A simulação não é gravada.
      </p>
    </div>
  );
}

function PersonVerdict({ verdict }: { verdict: TransportVerdict }) {
  return <Badge tone={verdictTone(verdict)}>
    {verdictText(verdict)}{verdict.difference ? ` (−${formatMoney(verdict.difference)})` : ''}
  </Badge>;
}
