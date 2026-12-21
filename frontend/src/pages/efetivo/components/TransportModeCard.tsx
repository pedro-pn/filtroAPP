import { Bus, ExternalLink, Plane } from 'lucide-react';

import type { TicketLeg, TicketOption } from '../../../api/transportSimulation';
import { Alert, Badge, Button, Card, Field, Input, Skeleton } from '../../../components/ui/ds';
import { formatDuration, formatMoney, type TransportDraftField } from '../../../utils/transportSimulation';
import type { TransportMode } from '../../../../../shared/modules/transport-simulation.js';

const MODE = {
  // Sites onde a empresa compra (pontuação). A busca começa só neles; outros sites são o último recurso.
  BUS: { title: 'Ônibus', icon: Bus, terminal: 'rodoviária', sites: 'na ClickBus e na Quero Passagem', notFound: 'na ClickBus nem na Quero Passagem' },
  PLANE: { title: 'Avião', icon: Plane, terminal: 'aeroporto', sites: 'na Decolar', notFound: 'na Decolar' }
} as const;

const TIME_ERROR = 'Use horas e minutos, como 18h30.';
const MONEY_ERROR = 'Informe um valor em reais, como 289,90.';

export interface TransportTicketsState {
  /** A busca nos sites de compra veio vazia; estas são as de outros sites. */
  otherSites: boolean;
  searched: boolean;
  loading: boolean;
  error: string | null;
  options: TicketOption[];
}

function stopsText(stops: number | null) {
  if (stops === null) return null;
  return stops === 0 ? 'direto' : `${stops} ${stops === 1 ? 'parada' : 'paradas'}`;
}

function SourceLink({ source }: { source: TicketLeg['source'] }) {
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer">
      {source.site} <ExternalLink size={13} aria-hidden="true" /><span className="sr-only">(abre em nova aba)</span>
    </a>
  );
}

function peopleText(count: number) {
  return count === 1 ? 'Melhor para 1 colaborador' : `Melhor para ${count} colaboradores`;
}

function TicketChoice({ mode, option, selected, chosenBy, onSelect }: { mode: TransportMode; option: TicketOption; selected: boolean; chosenBy: number; onSelect: () => void }) {
  const { toTerminal, fromTerminal } = option.transfers;
  const drive = [toTerminal && `${toTerminal.km} km até o embarque`, fromTerminal && `${fromTerminal.km} km até o destino`].filter(Boolean).join(' · ');
  const legs = option.legs && option.legs.length > 1 ? option.legs : null;
  return (
    <div className={`transport-ticket${selected ? ' is-selected' : ''}`}>
      <label>
        <input type="radio" name={`transport-ticket-${mode}`} checked={selected} onChange={onSelect} />
        <span className="transport-ticket__body">
          <span className="transport-ticket__head">
            <strong>{option.company}</strong>
            <strong className="transport-ticket__fare">{formatMoney(option.fare)}</strong>
          </span>
          <span>{[formatDuration(option.travelMinutes), legs ? `${legs.length} trechos` : stopsText(option.stops)].filter(Boolean).join(' · ')}</span>
          <span className="transport-ticket__route">{option.departure.name} ({option.departure.city}) → {option.arrival.name} ({option.arrival.city})</span>
          {drive ? <span className="transport-ticket__route">De carro: {drive}</span> : null}
          {option.note ? <span className="transport-ticket__route">{option.note}</span> : null}
        </span>
      </label>
      {legs ? (
        <ol className="transport-ticket__legs" aria-label="Trechos">
          {legs.map((leg, index) => (
            <li key={index}>
              <span>{leg.departure.city} → {leg.arrival.city} · {leg.company}</span>
              <span className="transport-ticket__fare">{formatMoney(leg.fare)} · {formatDuration(leg.travelMinutes)}</span>
              <SourceLink source={leg.source} />
            </li>
          ))}
        </ol>
      ) : null}
      <div className="transport-ticket__foot">
        <span className="transport-ticket__badges">
          <Badge tone={option.fareKind === 'ON_DATE' ? 'success' : 'warning'}>{option.fareKind === 'ON_DATE' ? 'Preço para a data' : 'Preço de referência'}</Badge>
          {option.otherSite ? <Badge tone="warning">Outro site</Badge> : null}
          {chosenBy ? <Badge tone="info">{peopleText(chosenBy)}</Badge> : null}
        </span>
        {legs ? null : <SourceLink source={option.source} />}
      </div>
    </div>
  );
}

export function TransportModeCard({ mode, tickets, selectedIndex, fields, invalid, choices, teamSize, onSelect, onFieldChange, onRetry }: {
  mode: TransportMode;
  tickets: TransportTicketsState;
  selectedIndex: number;
  fields: Record<TransportDraftField, string>;
  invalid: Set<TransportDraftField>;
  /** Quantos colaboradores ficaram com cada opção ("BUS:0" → 2). */
  choices: Record<string, number>;
  teamSize: number;
  onSelect: (index: number) => void;
  onFieldChange: (field: TransportDraftField, value: string) => void;
  onRetry: () => void;
}) {
  const { title, icon: Icon, terminal, sites, notFound } = MODE[mode];
  const option = tickets.options[selectedIndex];
  const missingTransfer = Boolean(option) && !fields.transfer.trim();
  const chosen = Object.entries(choices).filter(([key]) => key.startsWith(`${mode}:`)).reduce((sum, [, count]) => sum + count, 0);
  const field = (name: TransportDraftField, label: string, options: { placeholder: string; helper?: string; money?: boolean }) => (
    <Field id={`transport-${mode}-${name}`} label={label} optionalText="" helperText={options.helper}
      errorText={invalid.has(name) ? (options.money ? MONEY_ERROR : TIME_ERROR) : undefined}>
      <Input id={`transport-${mode}-${name}-control`} size="sm" value={fields[name]} placeholder={options.placeholder} prefix={options.money ? 'R$' : undefined}
        inputMode={options.money ? 'decimal' : 'text'} autoComplete="off" onChange={event => onFieldChange(name, event.target.value)} />
    </Field>
  );

  return (
    <Card className="transport-mode" padding="md" elevation="none" selected={chosen > 0} aria-label={title} data-transport-mode={mode}>
      <header className="transport-mode__head">
        <h2><Icon size={20} aria-hidden="true" /> {title}</h2>
        {teamSize && chosen ? <Badge tone="success">{chosen === teamSize ? 'Melhor para toda a equipe' : peopleText(chosen)}</Badge> : null}
      </header>

      {tickets.loading ? (
        <div aria-busy="true" role="status" className="transport-mode__loading">
          <p>{tickets.otherSites ? `Nada encontrado ${sites}. Pesquisando em outros sites.` : `Pesquisando passagens ${sites}.`} Pode levar até um minuto.</p>
          <Skeleton height={72} /><Skeleton height={72} />
        </div>
      ) : tickets.error ? (
        <Alert tone="warning" title={tickets.otherSites ? `Não encontrada ${notFound}; a busca em outros sites falhou` : 'Passagens não encontradas'} action={<Button variant="secondary" size="sm" onClick={onRetry}>Tentar de novo</Button>}>{tickets.error}</Alert>
      ) : tickets.options.length ? (
        <>
          {tickets.options.some(item => item.otherSite) ? (
            <Alert tone="warning" title={`Não encontrada ${notFound}`}>
              As opções marcadas como outro site servem de referência: a compra é feita {sites}. Confira lá antes de comprar.
            </Alert>
          ) : null}
          <fieldset className="transport-mode__tickets">
            <legend>Opções encontradas. Todas entram na conta; selecione uma para conferir ou ajustar os valores.</legend>
            {tickets.options.map((item, index) => (
              <TicketChoice key={`${item.company}-${item.source.url}-${index}`} mode={mode} option={item} selected={index === selectedIndex}
                chosenBy={choices[`${mode}:${index}`] || 0} onSelect={() => onSelect(index)} />
            ))}
          </fieldset>
        </>
      ) : tickets.searched ? (
        <Alert tone="info">Nenhuma passagem com preço e duração confirmados {tickets.otherSites ? `${sites} nem em outros sites` : sites}. Preencha os valores abaixo.</Alert>
      ) : (
        <p className="transport-hint">Busque as passagens ou preencha os valores à mão.</p>
      )}

      <section className="transport-mode__edit" aria-label={option ? `Valores de ${option.company}` : `Passagem de ${title.toLowerCase()} informada à mão`}>
        <h3>{option ? `Valores de ${option.company}` : 'Passagem informada à mão'}</h3>
        <div className="transport-mode__fields">
          {field('fare', 'Passagem por pessoa', { placeholder: '0,00', money: true })}
          {field('travel', 'Tempo de viagem', { placeholder: mode === 'BUS' ? '18h30' : '2h10' })}
          {field('transfer', 'Tempo de traslado', { placeholder: '1h00', helper: missingTransfer ? 'Não calculado. Informe o tempo.' : `De carro até ${mode === 'BUS' ? 'a' : 'o'} ${terminal} e dali ao destino.` })}
          {field('transferCost', 'Custo do traslado por pessoa', { placeholder: '0,00', money: true, helper: 'Táxi, Uber ou van nas duas pontas. Opcional.' })}
        </div>
      </section>
      <div className="transport-mode__fields">
        {field('wait', 'Espera antes do embarque', { placeholder: '0h30', helper: `Vale para todas as opções de ${title.toLowerCase()}.` })}
      </div>
      {!teamSize ? <p className="transport-hint">Selecione a equipe para calcular.</p> : null}
    </Card>
  );
}
