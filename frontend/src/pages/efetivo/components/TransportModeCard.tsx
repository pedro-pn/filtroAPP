import { Bus, ExternalLink, Plane } from 'lucide-react';

import type { TicketOption } from '../../../api/transportSimulation';
import { Alert, Badge, Button, Card, Field, Input, Skeleton } from '../../../components/ui/ds';
import { formatDuration, formatMoney, type TransportDraftField } from '../../../utils/transportSimulation';
import type { TransportMode, TransportModeCost } from '../../../../../shared/modules/transport-simulation.js';

const MODE = {
  BUS: { title: 'Ônibus', icon: Bus, terminal: 'rodoviária' },
  PLANE: { title: 'Avião', icon: Plane, terminal: 'aeroporto' }
} as const;

const TIME_ERROR = 'Use horas e minutos, como 18h30.';
const MONEY_ERROR = 'Informe um valor em reais, como 289,90.';

export interface TransportTicketsState {
  searched: boolean;
  loading: boolean;
  error: string | null;
  options: TicketOption[];
}

function stopsText(stops: number | null) {
  if (stops === null) return null;
  return stops === 0 ? 'direto' : `${stops} ${stops === 1 ? 'parada' : 'paradas'}`;
}

function TicketChoice({ mode, option, selected, onSelect }: { mode: TransportMode; option: TicketOption; selected: boolean; onSelect: () => void }) {
  const { toTerminal, fromTerminal } = option.transfers;
  const legs = [toTerminal && `${toTerminal.km} km até o embarque`, fromTerminal && `${fromTerminal.km} km até o destino`].filter(Boolean).join(' · ');
  return (
    <div className={`transport-ticket${selected ? ' is-selected' : ''}`}>
      <label>
        <input type="radio" name={`transport-ticket-${mode}`} checked={selected} onChange={onSelect} />
        <span className="transport-ticket__body">
          <span className="transport-ticket__head">
            <strong>{option.company}</strong>
            <strong className="transport-ticket__fare">{formatMoney(option.fare)}</strong>
          </span>
          <span>{[formatDuration(option.travelMinutes), stopsText(option.stops)].filter(Boolean).join(' · ')}</span>
          <span className="transport-ticket__route">{option.departure.name} ({option.departure.city}) → {option.arrival.name} ({option.arrival.city})</span>
          {legs ? <span className="transport-ticket__route">De carro: {legs}</span> : null}
          {option.note ? <span className="transport-ticket__route">{option.note}</span> : null}
        </span>
      </label>
      <div className="transport-ticket__foot">
        <Badge tone={option.fareKind === 'ON_DATE' ? 'success' : 'warning'}>{option.fareKind === 'ON_DATE' ? 'Preço para a data' : 'Preço de referência'}</Badge>
        <a href={option.source.url} target="_blank" rel="noopener noreferrer">
          {option.source.site} <ExternalLink size={13} aria-hidden="true" /><span className="sr-only">(abre em nova aba)</span>
        </a>
      </div>
    </div>
  );
}

export function TransportModeCard({ mode, tickets, selectedIndex, fields, invalid, cost, teamSize, cheapest, onSelect, onFieldChange, onRetry }: {
  mode: TransportMode;
  tickets: TransportTicketsState;
  selectedIndex: number;
  fields: Record<TransportDraftField, string>;
  invalid: Set<TransportDraftField>;
  cost: TransportModeCost | null;
  teamSize: number;
  cheapest: boolean;
  onSelect: (index: number) => void;
  onFieldChange: (field: TransportDraftField, value: string) => void;
  onRetry: () => void;
}) {
  const { title, icon: Icon, terminal } = MODE[mode];
  const option = tickets.options[selectedIndex];
  const missingTransfer = Boolean(option) && !fields.transfer.trim();
  const field = (name: TransportDraftField, label: string, options: { placeholder: string; helper?: string; money?: boolean }) => (
    <Field id={`transport-${mode}-${name}`} label={label} optionalText="" helperText={options.helper}
      errorText={invalid.has(name) ? (options.money ? MONEY_ERROR : TIME_ERROR) : undefined}>
      <Input id={`transport-${mode}-${name}-control`} size="sm" value={fields[name]} placeholder={options.placeholder} prefix={options.money ? 'R$' : undefined}
        inputMode={options.money ? 'decimal' : 'text'} autoComplete="off" onChange={event => onFieldChange(name, event.target.value)} />
    </Field>
  );

  return (
    <Card className="transport-mode" padding="md" elevation="none" selected={cheapest} aria-label={title} data-transport-mode={mode}>
      <header className="transport-mode__head">
        <h2><Icon size={20} aria-hidden="true" /> {title}</h2>
        {cheapest ? <Badge tone="success">Menor custo total</Badge> : null}
      </header>

      {tickets.loading ? (
        <div aria-busy="true" role="status" className="transport-mode__loading">
          <p>Pesquisando passagens na web. Pode levar até um minuto.</p>
          <Skeleton height={72} /><Skeleton height={72} />
        </div>
      ) : tickets.error ? (
        <Alert tone="warning" title="Passagens não encontradas" action={<Button variant="secondary" size="sm" onClick={onRetry}>Tentar de novo</Button>}>{tickets.error}</Alert>
      ) : tickets.options.length ? (
        <fieldset className="transport-mode__tickets">
          <legend>Opções encontradas</legend>
          {tickets.options.map((item, index) => (
            <TicketChoice key={`${item.company}-${item.source.url}-${index}`} mode={mode} option={item} selected={index === selectedIndex} onSelect={() => onSelect(index)} />
          ))}
        </fieldset>
      ) : tickets.searched ? (
        <Alert tone="info">Nenhuma passagem com preço e duração confirmados. Preencha os valores abaixo.</Alert>
      ) : (
        <p className="transport-hint">Busque as passagens ou preencha os valores à mão.</p>
      )}

      <div className="transport-mode__fields">
        {field('fare', 'Passagem por pessoa', { placeholder: '0,00', money: true })}
        {field('travel', 'Tempo de viagem', { placeholder: mode === 'BUS' ? '18h30' : '2h10' })}
        {field('transfer', 'Tempo de traslados', { placeholder: '1h00', helper: missingTransfer ? 'Não calculado. Informe o tempo.' : `Até ${mode === 'BUS' ? 'a' : 'o'} ${terminal} e dali ao destino.` })}
        {field('wait', 'Espera antes do embarque', { placeholder: '0h30' })}
        {field('transferCost', 'Custo dos traslados', { placeholder: '0,00', money: true, helper: 'Total do grupo, dividido entre a equipe.' })}
      </div>

      <dl className="transport-mode__total">
        {cost ? (
          <>
            <div><dt>Passagens</dt><dd>{formatMoney(cost.fare)}</dd></div>
            {cost.transfer ? <div><dt>Traslados</dt><dd>{formatMoney(cost.transfer)}</dd></div> : null}
            <div><dt>Horas em viagem ({formatDuration(cost.minutes)} por pessoa)</dt><dd>{formatMoney(cost.labor)}</dd></div>
            <div className="transport-mode__sum"><dt>Custo total</dt><dd>{cost.total === null ? 'Incompleto' : formatMoney(cost.total)}</dd></div>
          </>
        ) : (
          <div className="transport-mode__sum"><dt>Custo total</dt><dd>—</dd></div>
        )}
      </dl>
      {!cost ? <p className="transport-hint">{teamSize ? 'Falta informar a passagem e o tempo de viagem.' : 'Selecione a equipe para calcular.'}</p> : null}
    </Card>
  );
}
