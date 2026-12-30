import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { CalendarCog, Check, ChevronRight, X } from 'lucide-react';

import { dateInputValue, todayDateOnly } from '../../utils/dateOnly';
import { AppIcon } from '../icons/AppIcon';
import { Badge, Button, IconButton, Input } from '../ui/ds';
import { brl, clampPct, fmtDate, fmtPct } from './projectDetailModel';
import { dateGapDays, type MeetingKpiKey, type MeetingWorkedDays, type MeetingTone, type ProjectMeeting } from './projectMeetingModel';
import './ProjectMeetingSummary.css';

const KPI_LABELS: Record<MeetingKpiKey, string> = { cost: 'Gastos', scope: 'Avanço do escopo', rdo: 'Relatórios assinados', time: 'Prazo' };
const KPI_LINKS: Record<MeetingKpiKey, string> = { cost: 'Ver custo', scope: 'Ver avanço', rdo: 'Ver RDOs', time: 'Ver prazo' };
const DETAIL_HINTS: Record<MeetingKpiKey, string> = {
  cost: 'Origem, propostas e maiores gastos', scope: 'Histórico e serviços',
  rdo: 'Assinaturas e últimos dias', time: 'Linha do tempo, horas e standby'
};

/** A meta da semana abre o próprio detalhe, abaixo da faixa; os demais abrem abaixo da fileira. */
type MeetingDetailKey = MeetingKpiKey | 'weekly';

const number = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const signedPoints = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${number(Math.abs(value))} p.p.`;

function Meter({ value, tone, reference }: { value: number | null; tone: MeetingTone; reference?: { value: number; label: string } | null }) {
  return <span className="acp-meeting-meter" aria-hidden="true">
    <span className={`acp-meeting-meter__fill is-${tone}`} style={{ width: `${clampPct(value)}%` }} />
    {reference ? <span className={`acp-meeting-meter__ref${reference.value > 70 ? ' is-end' : ''}`} style={{ left: `${clampPct(reference.value)}%` }}>
      <span>{reference.label}</span>
    </span> : null}
  </span>;
}

function daysAgo(date: string | null) {
  const gap = date ? dateGapDays(todayDateOnly(), date.slice(0, 10)) : null;
  return gap == null || gap < 0 ? null : gap === 0 ? 'hoje' : gap === 1 ? 'há 1 dia' : `há ${gap} dias`;
}

/** Dias corridos e dias trabalhados (datas com RDO) lado a lado, com o mesmo destaque, no card Prazo. */
function TimeDaysValues({ elapsed, planned, pct, workedDays, simulatedPlanned }: {
  elapsed: number | null; planned: number | null; pct: number | null; workedDays: MeetingWorkedDays; simulatedPlanned: number | null;
}) {
  const plannedWorked = simulatedPlanned ?? workedDays.planned;
  const workedPct = plannedWorked != null && plannedWorked > 0 ? workedDays.worked / plannedWorked * 100 : null;
  return <span className="acp-meeting-kpi__split">
    <span className="acp-meeting-kpi__split-item" data-acp-calendar-days>
      <span className="acp-meeting-kpi__split-label">Dias corridos</span>
      <span className="acp-meeting-kpi__value">{elapsed ?? '—'}<small> / {planned ?? '—'}</small></span>
      <Meter value={pct} tone="neutral" />
    </span>
    <span className="acp-meeting-kpi__split-item" data-acp-worked-days>
      <span className="acp-meeting-kpi__split-label">Dias trabalhados (RDO)</span>
      <span className="acp-meeting-kpi__value">{workedDays.worked}<small> / {plannedWorked ?? '—'}</small></span>
      {workedPct != null ? <Meter value={workedPct} tone="neutral" /> : null}
      <span className="acp-meeting-kpi__split-hint">
        {plannedWorked == null ? 'Previsão não informada na proposta' : simulatedPlanned != null ? 'Previstos na simulação' : 'Previstos na proposta'}
        {plannedWorked != null && workedDays.partial ? <Badge tone="warning">Parcial</Badge> : null}
      </span>
    </span>
  </span>;
}

/** Simulação de término feita no card Prazo: troca a projeção pelo ritmo por uma data escolhida. */
export interface EndSimulationControl {
  onSimulate: (date: string | null) => void;
  /** Início do projeto (ou mobilização da divisão): a data simulada não pode ser anterior. */
  startDate: string | null;
}

/** Mini formulário do card Prazo; fica acima do botão que cobre o card. */
function EndSimulationEditor({ initial, startDate, active, onSimulate, onClose }: {
  initial: string; startDate: string | null; active: boolean;
  onSimulate: (date: string | null) => void; onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) { setError('Informe a data de término.'); return; }
    const start = dateInputValue(startDate);
    if (start && value < start) { setError('A data precisa ser posterior ao início.'); return; }
    onSimulate(value);
    onClose();
  };
  return <form className="acp-meeting-simulation-form" onSubmit={submit} data-acp-end-simulation-form
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <label htmlFor="acp-end-simulation-date">Término simulado</label>
    <span className="acp-meeting-simulation-form__row">
      <Input id="acp-end-simulation-date" size="sm" type="date" value={value} autoFocus aria-invalid={Boolean(error)}
        aria-describedby={error ? 'acp-end-simulation-error' : undefined}
        onChange={event => { setValue(event.target.value); setError(null); }} />
      <IconButton type="submit" size="sm" variant="primary" icon={Check} label="Simular término" />
      <IconButton size="sm" variant="ghost" icon={X} label="Cancelar" onClick={onClose} />
    </span>
    {error ? <small id="acp-end-simulation-error" className="acp-meeting-simulation-form__error">{error}</small> : null}
    {active ? <Button type="button" size="sm" variant="link" onClick={() => { onSimulate(null); onClose(); }}>Voltar à projeção pelo ritmo</Button> : null}
  </form>;
}

/**
 * Resumo de reunião do dashboard do projeto: quatro indicadores, leitura e pontos de
 * atenção. Cada card abre o seu detalhe logo abaixo da fileira, um por vez.
 */
export function ProjectMeetingSummary({ meeting, scopeLabel, weekly, weeklyBanner, weeklyDetail, details, defaultOpen = null, onOpenChange, endSimulation }: {
  meeting: ProjectMeeting;
  /** Habilita o ícone de simulação ao lado da projeção, no card Prazo. */
  endSimulation?: EndSimulationControl;
  scopeLabel?: string;
  weekly?: ReactNode;
  /** Meta da semana, abaixo dos indicadores: o card expande `weeklyDetail` logo abaixo dele. */
  weeklyBanner?: (detail: { open: boolean; onToggle: () => void }) => ReactNode;
  weeklyDetail?: ReactNode;
  details: Partial<Record<MeetingKpiKey, ReactNode>>;
  defaultOpen?: MeetingKpiKey | null;
  onOpenChange?: (key: MeetingKpiKey | 'weekly' | null) => void;
}) {
  const [open, setOpen] = useState<MeetingDetailKey | null>(defaultOpen);
  const [scrollToDetail, setScrollToDetail] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const simulateRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const cardRefs = useRef<Partial<Record<MeetingKpiKey, HTMLButtonElement | null>>>({});
  const { cost, scope, reports, time } = meeting;

  useEffect(() => {
    if (!scrollToDetail || !open) return;
    panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setScrollToDetail(false);
  }, [open, scrollToDetail]);

  const close = () => {
    const key = open;
    setOpen(null);
    onOpenChange?.(null);
    if (key === 'weekly') rootRef.current?.querySelector<HTMLElement>('[data-acp-weekly-banner] .acp-meeting-kpi__toggle')?.focus();
    else if (key) cardRefs.current[key]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Modais abertos a partir do detalhe ficam em portal fora deste bloco.
    if (event.key !== 'Escape' || !open || !(event.target instanceof Node) || !rootRef.current?.contains(event.target)) return;
    event.preventDefault();
    close();
  };

  const cards: Array<{ key: MeetingKpiKey; label?: string; tone: MeetingTone; status: string; value: string; unit?: string; values?: ReactNode; sub: ReactNode; meter: ReactNode; extra?: ReactNode }> = [];
  const toggle = (key: MeetingDetailKey) => {
    const next = open === key ? null : key;
    setOpen(next);
    onOpenChange?.(next);
  };
  cards.push({
    key: 'cost', tone: cost.status.tone, status: cost.status.label,
    value: cost.spentPct != null && !cost.presentation ? number(cost.spentPct) : brl(cost.actual),
    unit: cost.spentPct != null && !cost.presentation ? '%' : undefined,
    sub: cost.presentation ? 'Custo realizado do projeto'
      : cost.planned != null ? <><strong>{brl(cost.actual)}</strong> de {brl(cost.planned)} previstos</> : 'Custo previsto não informado',
    meter: cost.spentPct != null && !cost.presentation ? <Meter value={cost.spentPct} tone={cost.status.tone}
      reference={cost.progressPct != null ? { value: cost.progressPct, label: `avanço ${fmtPct(cost.progressPct)}` } : null} /> : null,
    extra: cost.projection?.showInCard ? <span className={`acp-meeting-kpi__note${(cost.projection.factor ?? 0) > 1 ? ' is-over' : ''}`}>
      {cost.projection.simulated ? 'Com término simulado' : 'No ritmo atual'}: <strong>≈ {brl(cost.projection.amount)}</strong> <Badge tone="info">Estimativa</Badge>
    </span> : null
  });
  if (scope) cards.push({
    key: 'scope', label: scopeLabel ? `Avanço · ${scopeLabel}` : undefined, tone: scope.status.tone, status: scope.status.label,
    value: scope.progressPct != null ? number(scope.progressPct) : '—', unit: scope.progressPct != null ? '%' : undefined,
    sub: scope.gap != null ? <><strong>{signedPoints(scope.gap)}</strong> em relação ao prazo ({fmtPct(scope.timePct)})</>
      : scope.progressPct == null ? 'Aguardando medição do escopo' : 'Sem prazo para comparar',
    meter: <Meter value={scope.progressPct} tone={scope.status.tone}
      reference={scope.timePct != null ? { value: scope.timePct, label: `prazo ${fmtPct(scope.timePct)}` } : null} />,
    extra: weekly ? <span className="acp-meeting-kpi__weekly">{weekly}</span> : null
  });
  const ago = daysAgo(reports.lastRdoDate);
  cards.push({
    key: 'rdo', tone: reports.status.tone, status: reports.status.label,
    value: reports.signed != null ? String(reports.signed) : '—', unit: ` / ${reports.total ?? '—'}`,
    sub: <>Último RDO <strong>{fmtDate(reports.lastRdoDate)}</strong>{ago ? ` · ${ago}` : ''}</>,
    meter: reports.total ? <Meter value={(reports.signed ?? 0) / reports.total * 100} tone={reports.status.tone === 'success' ? 'success' : 'neutral'} /> : null
  });
  cards.push({
    key: 'time', label: time.rental ? 'Dias de locação' : undefined, tone: time.status.tone, status: time.status.label,
    value: time.elapsed != null ? String(time.elapsed) : '—', unit: ` / ${time.planned ?? '—'} dias`,
    values: !time.rental && time.workedDays ? <TimeDaysValues elapsed={time.elapsed} planned={time.planned} pct={time.pct} workedDays={time.workedDays}
      simulatedPlanned={time.simulation?.plannedWorkedDays ?? null} /> : undefined,
    sub: time.rental ? <>Fim <strong>{fmtDate(time.expectedEnd)}</strong>{time.remaining != null && time.remaining >= 0 ? ` · restam ${time.remaining}` : ''}</>
      : <>Término <strong>{fmtDate(time.expectedEnd)}</strong>
        {time.projectedEnd ? <> · {time.simulation ? 'simulado' : 'projeção'} <strong>{fmtDate(time.projectedEnd)}</strong></> : null}
        {endSimulation ? <IconButton ref={simulateRef} size="sm" variant="ghost" icon={CalendarCog}
          className={`acp-meeting-simulate${time.simulation ? ' is-active' : ''}`} aria-expanded={simulating}
          label={time.simulation ? 'Alterar término simulado' : 'Simular data de término'} data-acp-end-simulation-open
          onClick={() => setSimulating(value => !value)} /> : null}</>,
    meter: !time.rental && time.workedDays ? null : <Meter value={time.pct} tone="neutral" />,
    extra: <>{endSimulation && simulating ? <EndSimulationEditor initial={time.projectedEnd ? dateInputValue(time.projectedEnd) : todayDateOnly()}
      startDate={endSimulation.startDate} active={Boolean(time.simulation)} onSimulate={endSimulation.onSimulate}
      onClose={() => { setSimulating(false); simulateRef.current?.focus(); }} /> : null}</>
  });

  const openFromAttention = (key: MeetingKpiKey) => {
    setOpen(key);
    onOpenChange?.(key);
    setScrollToDetail(true);
  };

  return <div className="acp-meeting" ref={rootRef} onKeyDown={onKeyDown} data-acp-meeting-summary>
    {time.simulation ? <div className="acp-meeting-simulation" role="status" data-acp-end-simulation-banner>
      <Badge tone="info">Simulação</Badge>
      <span>Indicadores recalculados com término em <strong>{fmtDate(time.simulation.date)}</strong>
        {time.simulation.paceEnd ? <> no lugar da projeção pelo ritmo ({fmtDate(time.simulation.paceEnd)})</> : null}. Nada foi salvo.</span>
      {endSimulation ? <Button type="button" size="sm" variant="secondary" onClick={() => endSimulation.onSimulate(null)}>Encerrar simulação</Button> : null}
    </div> : null}
    <div className="acp-meeting-kpis" role="group" aria-label="Indicadores do projeto">
      {cards.map(card => <div key={card.key} className={`acp-meeting-kpi is-${card.tone}${open === card.key ? ' is-open' : ''}`}
        data-acp-meeting-kpi={card.key}>
        <span className="acp-meeting-kpi__top">
          {/* O botão cobre o card inteiro; controles internos (simulação) ficam acima dele. */}
          <button type="button" ref={element => { cardRefs.current[card.key] = element; }} className="acp-meeting-kpi__toggle"
            aria-expanded={open === card.key} aria-controls={`acp-meeting-detail-${card.key}`} onClick={() => toggle(card.key)}>
            <span className="acp-meeting-kpi__label">{card.label ?? KPI_LABELS[card.key]}</span>
          </button>
          <Badge tone={card.tone}>{card.status}</Badge>
        </span>
        {card.values ?? <span className="acp-meeting-kpi__value">{card.value}{card.unit ? <small>{card.unit}</small> : null}</span>}
        <span className="acp-meeting-kpi__sub">{card.sub}</span>
        {card.meter}
        {card.extra}
        <span className="acp-meeting-kpi__more">{DETAIL_HINTS[card.key]}<AppIcon icon={ChevronRight} size="sm" /></span>
      </div>)}
    </div>

    {open && open !== 'weekly' ? <section ref={panelRef} id={`acp-meeting-detail-${open}`} className="acp-meeting-detail" data-acp-meeting-detail={open}
      aria-labelledby={`acp-meeting-detail-title-${open}`}>
      <header className="acp-meeting-detail__head">
        <h2 id={`acp-meeting-detail-title-${open}`}>{open === 'time' && time.rental ? 'Dias de locação' : KPI_LABELS[open]}<span> · detalhe</span></h2>
        <Button type="button" size="sm" variant="secondary" onClick={close}>Fechar</Button>
      </header>
      {open === 'cost' && cost.projection ? <p className="acp-meeting-projection">
        <Badge tone="info">{cost.projection.simulated ? 'Simulação' : 'Estimativa'}</Badge>
        {cost.projection.simulated ? <span>Com término em {fmtDate(time.projectedEnd)}, o custo final fica em cerca de <strong>{brl(cost.projection.amount)}</strong>
          {cost.projection.factor != null ? ` (${number(cost.projection.factor)}× o previsto)` : ''}.
          A conta soma ao gasto atual o gasto médio por dia corrido até a data simulada.</span>
          : <span>No ritmo atual, o custo final fica em cerca de <strong>{brl(cost.projection.amount)}</strong>
          {cost.projection.factor != null ? ` (${number(cost.projection.factor)}× o previsto)` : ''}.
          A conta divide o gasto pelo avanço e supõe que o restante custa o mesmo por ponto de avanço.</span>}
      </p> : null}
      <div className="acp-meeting-detail__body">{details[open]}</div>
    </section> : null}

    {weeklyBanner?.({ open: open === 'weekly', onToggle: () => {
      toggle('weekly');
      setScrollToDetail(open !== 'weekly');
    } })}
    {open === 'weekly' && weeklyDetail ? <section ref={panelRef} id="acp-meeting-detail-weekly" className="acp-meeting-detail" data-acp-meeting-detail="weekly"
      aria-labelledby="acp-meeting-detail-title-weekly">
      <header className="acp-meeting-detail__head">
        <h2 id="acp-meeting-detail-title-weekly">Meta da semana<span> · detalhe</span></h2>
        <Button type="button" size="sm" variant="secondary" onClick={close}>Fechar</Button>
      </header>
      <div className="acp-meeting-detail__body">{weeklyDetail}</div>
    </section> : null}

    {meeting.readout.length || meeting.attention.length ? <div className="acp-meeting-brief">
      {meeting.readout.length ? <section className="acp-meeting-readout" aria-labelledby="acp-meeting-readout-title">
        <h2 id="acp-meeting-readout-title">Leitura para a reunião</h2>
        <ul>{meeting.readout.map(sentence => <li key={sentence}>{sentence}</li>)}</ul>
      </section> : null}
      {meeting.attention.length ? <section className="acp-meeting-attention" aria-labelledby="acp-meeting-attention-title">
        <h2 id="acp-meeting-attention-title">Pontos de atenção</h2>
        <ul>{meeting.attention.map(item => <li key={item.label} className={`is-${item.tone}`}>
          <span>{item.label}</span>
          {item.kpi && details[item.kpi] ? <Button type="button" size="sm" variant="link" onClick={() => openFromAttention(item.kpi!)}>{KPI_LINKS[item.kpi]}</Button> : null}
        </li>)}</ul>
      </section> : null}
    </div> : null}
  </div>;
}
