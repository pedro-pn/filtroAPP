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
  simulateTransportCosts,
  type SimulationCollaborator,
  type TicketOption,
  type TicketScope,
  type TransportCostInput,
  type TransportLocation
} from '../../../api/transportSimulation';
import { Alert, Button, Card, EmptyState, Field, Input, SearchInput, Skeleton } from '../../../components/ui/ds';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { useUsefulQueryContent } from '../../../observability/useUsefulContent';
import { addDateOnlyDays, todayDateOnly } from '../../../utils/calendarGrid';
import { createSearchMatcher } from '../../../utils/search';
import { draftFields, emptyDraft, formatDuration, formatMoney, invalidFields, missingText, modePaths, routeLabel, type TransportDraft, type TransportDraftField } from '../../../utils/transportSimulation';
import { DEFAULT_WAIT_MINUTES, type TransportMode } from '../../../../../shared/modules/transport-simulation.js';
import { TransportAddressField } from './TransportAddressField';
import { TransportModeCard } from './TransportModeCard';
import { TransportPeopleResult, type TransportOptionLabel } from './TransportPeopleResult';
import './TransportSimulationBoard.css';

// Até quando as empresas costumam vender.
const MAX_DAYS_AHEAD = 330;
const addressSchema = z.object({ address: z.string().trim().min(3, 'Informe o endereço.'), placeId: z.string() });
const tripFormSchema = z.object({
  origin: addressSchema,
  destination: addressSchema,
  date: z.string().min(1, 'Informe a data da viagem.').refine(value => !value || value >= todayDateOnly(), 'A data da viagem já passou.')
    .refine(value => !value || value <= addDateOnlyDays(todayDateOnly(), MAX_DAYS_AHEAD), 'As empresas ainda não vendem passagens para essa data.')
});
type TripForm = z.infer<typeof tripFormSchema>;

// Cada busca gasta cota e leva até um minuto: só repete quando o usuário pede.
const ON_DEMAND = { staleTime: Infinity, gcTime: 30 * 60_000, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;
// Recalcula no servidor depois que a pessoa para de digitar.
const COST_DELAY_MS = 400;

function place(location: TransportLocation) {
  return location.city && location.state ? `${location.city}/${location.state}` : location.address;
}

function rateText(person: SimulationCollaborator) {
  if (person.hourlyCost !== undefined) return person.hourlyCost ? `${formatMoney(person.hourlyCost)}/h` : 'Sem valor-hora';
  return person.hasRate ? null : 'Sem custo do cargo';
}

function optionLabel(mode: TransportMode, option: TicketOption | undefined): TransportOptionLabel {
  return { mode, route: option ? routeLabel(option) : 'Passagem informada à mão' };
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
  const canSearch = Boolean(submitted && trip.isSuccess && config.data?.tickets);
  const ticketQuery = (mode: TransportMode, scope: TicketScope, enabled: boolean) => ({
    queryKey: ['transport-simulation-tickets', mode, scope, submitted?.origin, submitted?.destination],
    queryFn: () => searchTransportTickets(mode, { origin: submitted!.origin, destination: submitted!.destination }, scope),
    enabled,
    ...ON_DEMAND
  });
  // Primeiro só os sites onde a empresa compra; outros sites só quando ali não há nenhuma opção.
  const emptyOn = (query: { data?: { options: unknown[] } }) => Boolean(query.data && !query.data.options.length);
  const busTickets = useQuery(ticketQuery('BUS', 'PURCHASE_SITES', canSearch));
  const planeTickets = useQuery(ticketQuery('PLANE', 'PURCHASE_SITES', canSearch));
  const busOtherTickets = useQuery(ticketQuery('BUS', 'OTHER_SITES', canSearch && emptyOn(busTickets)));
  const planeOtherTickets = useQuery(ticketQuery('PLANE', 'OTHER_SITES', canSearch && emptyOn(planeTickets)));
  const otherSites = { BUS: emptyOn(busTickets), PLANE: emptyOn(planeTickets) };
  const queries = {
    BUS: otherSites.BUS ? busOtherTickets : busTickets,
    PLANE: otherSites.PLANE ? planeOtherTickets : planeTickets
  };

  const team = useMemo(() => {
    const byId = new Map((collaborators.data || []).map(person => [person.id, person]));
    return selectedIds.flatMap(id => byId.get(id) || []);
  }, [collaborators.data, selectedIds]);
  const visible = useMemo(() => {
    const matches = createSearchMatcher(search);
    return (collaborators.data || []).filter(person => !search.trim() || matches([person.name, person.role || '']));
  }, [collaborators.data, search]);
  const withoutRate = team.filter(person => !person.hasRate);

  const modeState = (mode: TransportMode) => {
    const query = queries[mode];
    const draft = drafts[mode];
    const options = query.data?.options || [];
    const selectedIndex = Math.min(draft.choice, Math.max(options.length - 1, 0));
    const fields = draftFields(draft, options[selectedIndex], selectedIndex);
    return {
      selectedIndex,
      fields,
      invalid: invalidFields(fields),
      paths: modePaths(mode, options, draft),
      missing: options.map((option, index) => missingText(draftFields(draft, option, index))),
      tickets: {
        otherSites: otherSites[mode],
        searched: query.isSuccess,
        loading: query.isFetching || (Boolean(submitted) && trip.isFetching && Boolean(config.data?.tickets)),
        error: query.isError ? query.error.message : null,
        options
      }
    };
  };
  const modes = { BUS: modeState('BUS'), PLANE: modeState('PLANE') };

  // O custo de cada colaborador sai do servidor: o valor-hora só chega ao navegador de quem pode vê-lo.
  const paths = [...modes.BUS.paths, ...modes.PLANE.paths];
  const optionCount = [modes.BUS, modes.PLANE].reduce((sum, item) => sum + Math.max(item.tickets.options.length, item.paths.length), 0);
  const costInput: TransportCostInput | null = team.length && paths.length ? { date: rateDate, collaboratorIds: team.map(person => person.id), paths } : null;
  const costKey = useDebouncedValue(costInput ? JSON.stringify(costInput) : '', COST_DELAY_MS);
  const costs = useQuery({
    queryKey: ['transport-simulation-costs', costKey],
    queryFn: ({ signal }) => simulateTransportCosts(JSON.parse(costKey) as TransportCostInput, signal),
    enabled: Boolean(costKey),
    placeholderData: previous => previous,
    staleTime: 60_000,
    retry: false
  });
  const costsPending = Boolean(costInput) && (costKey !== JSON.stringify(costInput) || costs.isFetching);
  const labelFor = (key: string) => {
    const [mode, index] = key.split(':') as [TransportMode, string];
    return mode in queries ? optionLabel(mode, queries[mode].data?.options[Number(index)]) : undefined;
  };

  const updateDraft = (mode: TransportMode, patch: Partial<TransportDraft>) => setDrafts(current => ({ ...current, [mode]: { ...current[mode], ...patch } }));
  const updateField = (mode: TransportMode, field: TransportDraftField, value: string) => setDrafts(current => {
    const draft = current[mode];
    if (field === 'wait') return { ...current, [mode]: { ...draft, wait: value } };
    const index = modes[mode].selectedIndex;
    return { ...current, [mode]: { ...draft, edits: { ...draft.edits, [index]: { ...draft.edits[index], [field]: value } } } };
  });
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
  const costError = costs.isError && !costsPending ? costs.error.message : null;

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
                          <span className="transport-team__rate">{rateText(person)}</span>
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
      {team.length ? (
        <TransportPeopleResult team={team} result={costInput ? costs.data : undefined} loading={Boolean(costInput) && !costs.data && !costError}
          updating={costsPending && Boolean(costs.data)} pricedCount={paths.length} optionCount={optionCount} error={costError} onRetry={() => void costs.refetch()} labelFor={labelFor} />
      ) : null}

      <div className="transport-simulation__modes" data-transport-modes>
        {(['BUS', 'PLANE'] as const).map(mode => (
          <TransportModeCard key={mode} mode={mode} tickets={modes[mode].tickets} selectedIndex={modes[mode].selectedIndex} fields={modes[mode].fields}
            paths={modes[mode].paths} missing={modes[mode].missing} date={submitted?.date ?? ''} invalid={modes[mode].invalid} choices={costInput && paths.length > 1 ? costs.data?.choices || {} : {}} teamSize={team.length}
            onSelect={choice => updateDraft(mode, { choice })}
            onFieldChange={(field: TransportDraftField, value) => updateField(mode, field, value)}
            onRetry={() => void queries[mode].refetch()} />
        ))}
      </div>

      <p className="transport-hint">
        Horas em viagem pelo custo do cargo em viagem, sem hora extra. A IA só sugere os trajetos. O preço é o que você digita depois de ver no site onde a empresa compra (ônibus: ClickBus e Quero Passagem; avião: Decolar da Livelo). O tempo de viagem vem estimado pelo Google Maps (ônibus) e pelos voos registrados na ANAC (avião), e você pode mudar. A simulação não é gravada.
      </p>
    </div>
  );
}
