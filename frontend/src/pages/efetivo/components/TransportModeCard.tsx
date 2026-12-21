import { Bus, ExternalLink, Plane } from 'lucide-react';
import type { ReactNode } from 'react';

import type { TicketLeg, TicketOption, TravelEstimateSource } from '../../../api/transportSimulation';
import { Alert, Badge, Button, Card, Field, Input, Skeleton } from '../../../components/ui/ds';
import { formatDuration, formatMoney, MAX_PLANE_PASSENGERS, purchaseLinks, routeLabel, searchPassengers, type TransportDraftField } from '../../../utils/transportSimulation';
import type { TransportMode, TransportPath } from '../../../../../shared/modules/transport-simulation.js';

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

function ExternalAnchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink size={13} aria-hidden="true" /><span className="sr-only">(abre em nova aba)</span>
    </a>
  );
}

// Preço da data, no site onde a empresa compra. A página da pesquisa só aparece quando o trajeto foi visto em outro site.
function LegLinks({ mode, leg, date, teamSize, otherSite }: { mode: TransportMode; leg: TicketLeg; date: string; teamSize: number; otherSite: boolean }) {
  return (
    <span className="transport-ticket__links">
      {purchaseLinks(mode, leg, date, teamSize).map(link => <ExternalAnchor key={link.site} href={link.url}>Ver preço na {link.site}</ExternalAnchor>)}
      {otherSite ? <ExternalAnchor href={leg.source.url}>Trajeto visto em {leg.source.site}</ExternalAnchor> : null}
    </span>
  );
}

function peopleText(count: number) {
  return count === 1 ? 'Melhor para 1 colaborador' : `Melhor para ${count} colaboradores`;
}

function TicketChoice({ mode, option, path, missing, date, teamSize, selected, chosenBy, onSelect }: {
  mode: TransportMode;
  option: TicketOption;
  /** Opção já com preço e tempo. */
  path: TransportPath | undefined;
  /** O que falta para calcular ("Falta preço"). */
  missing: string | null;
  date: string;
  teamSize: number;
  selected: boolean;
  chosenBy: number;
  onSelect: () => void;
}) {
  const { toTerminal, fromTerminal } = option.transfers;
  const drive = [toTerminal && `${toTerminal.km} km até o embarque`, fromTerminal && `${fromTerminal.km} km até o destino`].filter(Boolean).join(' · ');
  const severalLegs = option.legs.length > 1;
  const minutes = path?.travelMinutes ?? option.estimatedMinutes;
  const time = minutes ? `${minutes === option.estimatedMinutes ? 'cerca de ' : ''}${formatDuration(minutes)}` : null;
  return (
    <div className={`transport-ticket${selected ? ' is-selected' : ''}`}>
      <label>
        <input type="radio" name={`transport-ticket-${mode}`} checked={selected} onChange={onSelect} />
        <span className="transport-ticket__body">
          <span className="transport-ticket__head">
            <strong>{routeLabel(option)}</strong>
            {path ? <strong className="transport-ticket__fare">{formatMoney(path.fare ?? 0)}</strong> : null}
          </span>
          <span>{[severalLegs ? `${option.legs.length} trechos` : null, time].filter(Boolean).join(' · ')}</span>
          <span className="transport-ticket__route">{option.departure.name} → {option.arrival.name}</span>
          {drive ? <span className="transport-ticket__route">De carro: {drive}</span> : null}
        </span>
      </label>
      {severalLegs ? (
        <>
          <ol className="transport-ticket__legs" aria-label="Trechos">
            {option.legs.map((leg, index) => (
              <li key={index}>
                <span>{routeLabel(leg)}</span>
                <LegLinks mode={mode} leg={leg} date={date} teamSize={teamSize} otherSite={option.otherSite} />
              </li>
            ))}
          </ol>
          <p className="transport-ticket__route">Os links abrem na data da viagem. Se um trecho chegar no dia seguinte, mude a data do próximo.</p>
        </>
      ) : null}
      <div className="transport-ticket__foot">
        <span className="transport-ticket__badges">
          {missing ? <Badge tone="warning">{missing}</Badge> : null}
          {option.otherSite ? <Badge tone="warning">Outro site</Badge> : null}
          {chosenBy ? <Badge tone="info">{peopleText(chosenBy)}</Badge> : null}
        </span>
        {severalLegs ? null : <LegLinks mode={mode} leg={option.legs[0]} date={date} teamSize={teamSize} otherSite={option.otherSite} />}
      </div>
    </div>
  );
}

function fareHelper(mode: TransportMode, option: TicketOption | undefined, teamSize: number) {
  if (!option) return undefined;
  const passengers = searchPassengers(teamSize);
  const several = option.legs.length > 1 ? ' Some os trechos.' : '';
  if (mode === 'BUS') return `Preço no site para a data, com taxas.${several}`;
  return `${passengers > 1 ? `Preço final na Livelo, com taxas, dividido por ${passengers} passageiros.` : 'Preço final na Livelo, com taxas.'}${several}`;
}

const ESTIMATE_TEXT: Record<TravelEstimateSource, string> = {
  BUS_LINE: 'Estimado pelas linhas de ônibus no Google Maps. Ajuste se o site mostrar outro.',
  ROAD: 'Estimado pelo tempo de carro mais 40%. Confira no site.',
  FLIGHT: 'Estimado pelos voos diretos registrados na ANAC. Ajuste se o do site tiver conexão.',
  FLIGHT_CONNECTION: 'Estimado com uma conexão de 2h, pelos voos da ANAC. Ajuste se o site mostrar outro.'
};

function travelHelper(mode: TransportMode, option: TicketOption | undefined, travel: string) {
  if (!option) return undefined;
  if (option.estimateSource && travel === formatDuration(option.estimatedMinutes)) {
    return `${ESTIMATE_TEXT[option.estimateSource]}${option.legs.length > 1 ? ` Inclui ${mode === 'BUS' ? '1h' : '2h'} em cada troca de bilhete.` : ''}`;
  }
  return option.legs.length > 1 ? 'Do primeiro embarque ao último desembarque.' : 'Da mesma viagem do preço, com as conexões.';
}

export function TransportModeCard({ mode, tickets, selectedIndex, fields, paths, missing, date, invalid, choices, teamSize, onSelect, onFieldChange, onRetry }: {
  mode: TransportMode;
  tickets: TransportTicketsState;
  selectedIndex: number;
  fields: Record<TransportDraftField, string>;
  /** Opções com preço e tempo. */
  paths: readonly TransportPath[];
  /** O que falta em cada opção, na ordem delas. */
  missing: ReadonlyArray<string | null>;
  /** Data da viagem pesquisada, que vai nos links dos sites. */
  date: string;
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
          <p>{tickets.otherSites ? `Nada encontrado ${sites}. Pesquisando em outros sites.` : `Pesquisando trajetos ${sites}.`} Pode levar até um minuto.</p>
          <Skeleton height={72} /><Skeleton height={72} />
        </div>
      ) : tickets.error ? (
        <Alert tone="warning" title={tickets.otherSites ? `Não encontrada ${notFound}; a busca em outros sites falhou` : 'Trajetos não encontrados'} action={<Button variant="secondary" size="sm" onClick={onRetry}>Tentar de novo</Button>}>{tickets.error}</Alert>
      ) : tickets.options.length ? (
        <>
          {tickets.options.some(item => item.otherSite) ? (
            <Alert tone="warning" title={`Não encontrada ${notFound}`}>
              O trajeto foi visto em outro site, mas a compra é feita {sites}. Confira lá se há passagem para a data.
            </Alert>
          ) : null}
          <fieldset className="transport-mode__tickets">
            <legend>Selecione um trajeto, veja o preço da data no site e digite abaixo. O tempo já vem estimado. Só entra na conta o que tiver preço e tempo.</legend>
            {tickets.options.map((item, index) => (
              <TicketChoice key={`${routeLabel(item)}-${index}`} mode={mode} option={item} path={paths.find(path => path.key === `${mode}:${index}`)} missing={missing[index]}
                date={date} teamSize={teamSize} selected={index === selectedIndex} chosenBy={choices[`${mode}:${index}`] || 0} onSelect={() => onSelect(index)} />
            ))}
          </fieldset>
          {mode === 'PLANE' ? (
            <p className="transport-hint">
              {teamSize > MAX_PLANE_PASSENGERS ? `A Livelo busca até ${MAX_PLANE_PASSENGERS} passageiros por vez; os links abrem com ${MAX_PLANE_PASSENGERS}. ` : ''}
              Sem voo no aeroporto, a Livelo mostra voos de outro próximo: nesse caso, ajuste o tempo de traslado.
            </p>
          ) : null}
        </>
      ) : tickets.searched ? (
        <Alert tone="info">Nenhum trajeto encontrado {tickets.otherSites ? `${sites} nem em outros sites` : sites}. Se houver passagem, preencha os valores abaixo.</Alert>
      ) : (
        <p className="transport-hint">Busque os trajetos ou preencha os valores à mão.</p>
      )}

      <section className="transport-mode__edit" aria-label={option ? `Valores de ${routeLabel(option)}` : `Passagem de ${title.toLowerCase()} informada à mão`}>
        <h3>{option ? `Valores de ${routeLabel(option)}` : 'Passagem informada à mão'}</h3>
        <div className="transport-mode__fields">
          {field('fare', 'Passagem por pessoa', { placeholder: '0,00', money: true, helper: fareHelper(mode, option, teamSize) })}
          {field('travel', 'Tempo de viagem', { placeholder: mode === 'BUS' ? '18h30' : '2h10', helper: travelHelper(mode, option, fields.travel) })}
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
