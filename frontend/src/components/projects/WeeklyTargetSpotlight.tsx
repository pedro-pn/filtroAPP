import { useState } from 'react';
import { ChevronRight, Target } from 'lucide-react';

import { corporateToday, currentWeeklyProgressComparison, type WeeklyProgressComparison, type WeeklyServiceHistoryPoint } from '../../../../shared/modules/mission-weekly-progress.js';
import type { ProgressHistoryPoint } from '../../api/acompanhamentoComercial';
import type { WeeklyTargetOwner } from '../../api/weeklyProgressTargets';
import { formatDateOnly } from '../../utils/dateOnly';
import { AppIcon } from '../icons/AppIcon';
import { Alert, Badge, Button, Card, Skeleton } from '../ui/ds';
import type { SemanticTone } from '../ui/ds';
import { ProjectDetailSection } from './ProjectDetailSection';
import { WeeklyTargetDialog, type WeeklyTargetRequest } from './WeeklyTargetDialog';
import { useWeeklyTargets } from './useWeeklyTargets';
import { weeklyGoalLabel, weeklyValueLabel } from './weeklyTargetPresentation';
import './weekly-target-spotlight.css';

const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const short = (date: string) => formatDateOnly(date).slice(0, 5);
const period = (row: WeeklyProgressComparison) => `${short(row.periodStartDate)} a ${short(row.periodEndDate)}`;
const reached = (row: WeeklyProgressComparison) => row.status === 'ON_TARGET' || row.status === 'ABOVE';
const perDay = (row: WeeklyProgressComparison) => row.goals.length === 1 && row.basis === 'PER_PRODUCTIVE_DAY';

function spotlightStatus(row: WeeklyProgressComparison): { label: string; tone: SemanticTone } {
  if (!row.target) return { label: 'Sem meta definida', tone: 'neutral' };
  if (row.status === 'PLANNED') return { label: 'Aguardando início', tone: 'neutral' };
  if (row.status === 'NO_DATA') return { label: row.inProgress ? 'Aguardando RDOs' : 'Sem dados suficientes', tone: 'neutral' };
  if (row.status === 'NO_RULE') return { label: 'Sem cenário aplicável', tone: 'neutral' };
  if (!row.inProgress) return reached(row) ? { label: 'Meta atingida', tone: 'success' }
    : row.status === 'PARTIAL' ? { label: 'Meta parcial', tone: 'warning' } : { label: 'Meta não atingida', tone: 'danger' };
  // Metas por colaborador/dia crescem com os RDOs: o parcial já é comparável.
  const comparable = perDay(row) || row.goals.length > 1;
  if (reached(row)) return comparable ? { label: 'Dentro da meta até agora', tone: 'success' } : { label: 'Meta atingida', tone: 'success' };
  if (row.status === 'PARTIAL') return { label: 'Meta parcial até agora', tone: 'warning' };
  return comparable ? { label: 'Abaixo da meta até agora', tone: 'warning' } : { label: 'Em andamento', tone: 'info' };
}

// Soma o realizado por dia; com vários serviços, a equipe do RDO conta uma vez
// para calcular a meta diária.
function dailyBreakdown(history: WeeklyServiceHistoryPoint[], row: WeeklyProgressComparison, today: string) {
  const goal = row.goals[0];
  if (goal.metric !== 'M' && goal.metric !== 'L' && goal.metric !== 'UN') return [];
  const byDate = new Map<string, { collaborators: number; actualValue: number }>();
  for (const point of history) {
    if (point.date < row.periodStartDate || point.date > row.periodEndDate || point.date > today) continue;
    if (goal.serviceType && point.serviceType !== goal.serviceType) continue;
    const day = byDate.get(point.date) ?? { collaborators: 0, actualValue: 0 };
    day.actualValue += point.quantities[goal.metric] ?? 0;
    if (typeof point.productivePersonDays === 'number' && point.productivePersonDays > 0) {
      day.collaborators = Math.max(day.collaborators, point.productivePersonDays);
    }
    byDate.set(point.date, day);
  }
  return [...byDate].filter(([, day]) => day.collaborators > 0).sort(([a], [b]) => a.localeCompare(b))
    .map(([date, day]) => ({ date, collaborators: day.collaborators,
      actualValue: Math.round(day.actualValue * 100) / 100,
      plannedValue: Math.round(day.collaborators * goal.value * 100) / 100 }));
}

function SingleResult({ row, history, today }: { row: WeeklyProgressComparison; history: WeeklyServiceHistoryPoint[]; today: string }) {
  const status = spotlightStatus(row);
  const goal = row.goals[0];
  const pct = row.plannedValue ? Math.min(100, Math.max(0, (row.actualValue ?? 0) / row.plannedValue * 100)) : 0;
  const days = perDay(row) && goal ? dailyBreakdown(history, row, today) : [];
  const diff = row.differenceValue == null ? '' : ` · diferença ${weeklyValueLabel(row.differenceValue, row.metric, true)}`;
  let caption: React.ReactNode = row.inProgress ? 'Semana em andamento.' : `Semana encerrada${diff}.`;
  if (row.status === 'NO_DATA' && perDay(row) && goal) caption = `A meta é ${weeklyValueLabel(goal.value, goal.metric)} por colaborador em cada dia com RDO e começa a contar no primeiro RDO do período.`;
  else if (row.status === 'NO_DATA') caption = row.inProgress ? 'Nenhum RDO com serviço neste período ainda.' : 'Sem RDOs suficientes para avaliar o período.';
  else if (perDay(row) && goal?.personDays != null) caption = <>{row.inProgress ? 'Até agora: ' : 'Meta: '}{weeklyValueLabel(goal.value, goal.metric)} × <strong>{fmt.format(goal.personDays)} colaboradores-dia</strong> (equipe dos RDOs){diff}</>;
  else if (row.inProgress && row.plannedValue != null && row.actualValue != null && row.actualValue < row.plannedValue) {
    caption = <>Faltam <strong>{weeklyValueLabel(row.plannedValue - row.actualValue, row.metric)}</strong> até {formatDateOnly(row.periodEndDate)}.</>;
  }
  return <div className="wts-now">
    <div className="wts-figure">
      <strong>{row.plannedValue == null ? weeklyValueLabel(row.actualValue ?? 0, row.metric) : fmt.format(row.actualValue ?? 0)}</strong>
      <span>{row.plannedValue == null ? row.status === 'NO_DATA' ? 'nenhum dia trabalhado ainda' : 'meta a calcular' : `de ${weeklyValueLabel(row.plannedValue, row.metric)}`}</span>
      <Badge tone={status.tone}>{status.label}</Badge>
    </div>
    <div className="wts-track" role="progressbar" aria-label="Realizado da meta" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <i className={`wts-fill tone-${status.tone}`} style={{ width: `${pct}%` }} />
    </div>
    <p className="wts-caption">{caption}</p>
    {days.length ? <>
      <p className="wts-caption">Feito / meta por dia</p>
      <ul className="wts-days" aria-label="Feito e meta por dia com RDO">{days.map(({ date, collaborators, actualValue, plannedValue }) => <li key={date}>
        <span>{short(date)}</span><strong>{weeklyValueLabel(actualValue, goal.metric)} / {weeklyValueLabel(plannedValue, goal.metric)}</strong>
        <small>{plannedValue > 0 ? `${fmt.format(actualValue / plannedValue * 100)}% da meta` : '—'}</small>
        <small>{collaborators} {collaborators === 1 ? 'colaborador' : 'colaboradores'}</small>
      </li>)}</ul>
    </> : null}
  </div>;
}

function MultiResult({ row }: { row: WeeklyProgressComparison }) {
  const status = spotlightStatus(row);
  const met = row.goals.filter(goal => goal.outcome === 'MET').length;
  return <div className="wts-now">
    <div className="wts-figure">
      <strong>{met} de {row.goals.length}</strong>
      <span>metas cumpridas</span>
      <Badge tone={status.tone}>{status.label}</Badge>
    </div>
    <p className="wts-caption">{row.logic === 'ANY' ? 'Basta uma ser cumprida (OU).' : 'Todas precisam ser cumpridas (E).'}</p>
    <ul className="wts-goals">{row.goals.map((goal, index) => {
      const done = goal.outcome === 'MET';
      const pending = row.inProgress && goal.outcome === 'BELOW';
      const tone = done ? 'success' : goal.outcome === 'BELOW' ? pending ? 'warning' : 'danger' : 'neutral';
      const pct = goal.plannedValue ? Math.min(100, Math.max(0, (goal.actualValue ?? 0) / goal.plannedValue * 100)) : done ? 100 : 0;
      const outcome = done ? 'Cumprida' : goal.outcome === 'NO_DATA' ? 'Sem dados' : goal.outcome === 'PLANNED' ? 'Futura'
        : pending ? goal.executed === false ? 'Pendente' : 'Abaixo até agora' : 'Não cumprida';
      return <li key={index} className={`tone-${tone}`}>
        <div className="wts-goal-head">
          <strong>{weeklyGoalLabel(goal)}</strong>
          <span>{weeklyValueLabel(goal.actualValue, goal.metric)}{goal.plannedValue != null ? ` de ${weeklyValueLabel(goal.plannedValue, goal.metric)}` : ''}</span>
          <em>{outcome}</em>
        </div>
        <div className="wts-track wts-track--thin" aria-hidden="true"><i className={`wts-fill tone-${tone}`} style={{ width: `${pct}%` }} /></div>
        {goal.kind === 'SERVICE' && goal.executed === false ? <small>Sem RDO deste serviço no período.</small>
          : goal.basis === 'PER_PRODUCTIVE_DAY' && goal.personDays != null ? <small>{weeklyValueLabel(goal.value, goal.metric)} por colaborador × {fmt.format(goal.personDays)} colaboradores-dia</small> : null}
      </li>;
    })}</ul>
  </div>;
}

function HistoryBars({ rows, selected }: { rows: WeeklyProgressComparison[]; selected: string }) {
  // Uma meta: barras na unidade dela. Várias: % da meta (pior na regra E, melhor na OU).
  const withTarget = rows.filter(row => row.target && row.goals.length);
  const percent = withTarget.some(row => row.goals.length > 1) || new Set(withTarget.map(row => row.metric)).size > 1;
  const value = (row: WeeklyProgressComparison) => percent ? row.achievementPct : row.actualValue;
  const target = (row: WeeklyProgressComparison) => percent ? (row.target ? 100 : null) : row.plannedValue;
  const max = Math.max(1, ...rows.map(row => Math.max(value(row) ?? 0, target(row) ?? 0))) * 1.12;
  return <ol className="wts-bars" aria-label="Resultado das últimas semanas">
    {rows.map(row => {
      const state = row.inProgress ? 'is-current' : reached(row) ? 'is-hit' : row.status === 'PARTIAL' ? 'is-partial' : row.status === 'BELOW' ? 'is-miss' : 'is-empty';
      const shown = value(row), goal = target(row);
      return <li key={row.weekStartDate} className={`${state}${row.weekStartDate === selected ? ' is-selected' : ''}`}
        aria-label={`${period(row)}: ${spotlightStatus(row).label}`}>
        <span className="wts-bar-value">{shown == null ? '—' : `${fmt.format(shown)}${percent ? '%' : ''}`}</span>
        <span className="wts-bar-track">
          <i className="wts-bar-fill" style={{ height: `${Math.max(0, shown ?? 0) / max * 100}%` }} />
          {goal != null ? <i className="wts-bar-target" style={{ bottom: `${goal / max * 100}%` }} /> : null}
        </span>
        <small>{row.inProgress ? 'Atual' : short(row.periodStartDate)}</small>
      </li>;
    })}
  </ol>;
}

/** Semanas encerradas e avaliadas, da mais recente para a mais antiga. */
const evaluatedWeeks = (closed: WeeklyProgressComparison[]) =>
  closed.filter(row => row.target && ['ON_TARGET', 'ABOVE', 'BELOW', 'PARTIAL'].includes(row.status));

/** Placar das últimas semanas para o card de avanço; a meta em si fica na faixa (WeeklyTargetBanner). */
export function WeeklyTargetSummaryLine({ owner, progressHistory }: { owner: WeeklyTargetOwner; progressHistory?: ProgressHistoryPoint[] }) {
  const { query, rows } = useWeeklyTargets(owner, progressHistory);
  if (query.isPending) return <span className="wts-line"><span>Meta semanal</span><span>Carregando…</span></span>;
  if (query.isError) return null;
  const today = corporateToday();
  const evaluated = evaluatedWeeks(rows.filter(row => row.periodEndDate < today)).slice(0, 5);
  return <span className="wts-line"><span>Metas das últimas semanas</span>
    <strong>{evaluated.length ? `${evaluated.filter(reached).length} de ${evaluated.length} atingidas` : 'Nenhuma avaliada'}</strong></span>;
}

type ComparedGoal = WeeklyProgressComparison['goals'][number];

function BannerGoal({ goal, row }: { goal: ComparedGoal; row: WeeklyProgressComparison }) {
  const basis = goal.basis ?? row.basis;
  const attendance = goal.metric === 'COLLABORATORS';
  // A unidade de presença já é "colab./dia"; na faixa, a quantidade aparece por extenso.
  const label = (value: number) => attendance ? `${fmt.format(value)} ${value === 1 ? 'colaborador' : 'colaboradores'}` : weeklyValueLabel(value, goal.metric);
  const { plannedValue, actualValue } = goal;
  const compared = plannedValue != null && actualValue != null;
  const difference = compared ? Math.round((actualValue - plannedValue) * 100) / 100 : null;
  const tone = difference == null ? 'neutral' : difference >= 0 ? 'success' : row.inProgress ? 'info' : 'danger';
  const pct = !compared ? 0 : plannedValue > 0 ? actualValue / plannedValue * 100 : 100;
  let result: React.ReactNode = row.status === 'PLANNED' ? 'Aguardando início' : row.inProgress ? 'Aguardando RDOs' : 'Sem dados suficientes';
  // Sem RDO do serviço, a meta por colaborador/dia não tem total calculado, mas não foi cumprida.
  if (goal.outcome === 'BELOW' && goal.executed === false) result = 'Sem RDO deste serviço';
  else if (difference != null) result = difference === 0 ? 'Meta atingida'
    : difference > 0 ? <>Acima em <strong>{label(difference)}</strong></>
      : <>{row.inProgress ? 'Faltam' : 'Faltaram'} <strong>{label(-difference)}</strong></>;
  return <li className="wtb-goal">
    <span className="wtb-goal__name">{weeklyGoalLabel(goal)}</span>
    <span className="wtb-goal__value">{label(goal.value)}
      <small> {basis === 'PER_PRODUCTIVE_DAY' ? 'por colaborador/dia' : attendance ? 'por dia' : 'na semana'}</small></span>
    <span className="wts-track" aria-hidden="true"><i className={`wts-fill tone-${tone}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} /></span>
    <span className="wtb-goal__result">
      {actualValue != null ? <span>{attendance ? 'Menor equipe no dia' : 'Feito'} <strong>{label(actualValue)}</strong>
        {compared ? <>{basis === 'PER_PRODUCTIVE_DAY' ? ` de ${label(plannedValue)}` : ''} ({fmt.format(pct)}%)</> : null}</span> : null}
      <span>{result}</span>
    </span>
  </li>;
}

/**
 * Faixa com a meta da semana, logo abaixo dos indicadores. Segue o detalhe: mostra a
 * última semana fechada (a da reunião de sexta); sem meta nela, mostra a semana atual.
 */
export function WeeklyTargetBanner({ owner, progressHistory, canManage = false, contextLabel, detailOpen = false, onToggleDetail }: {
  owner: WeeklyTargetOwner; progressHistory?: ProgressHistoryPoint[]; canManage?: boolean; contextLabel?: string; detailOpen?: boolean; onToggleDetail?: () => void;
}) {
  const { query, rows, serviceHistory } = useWeeklyTargets(owner, progressHistory);
  const heading = <>Meta da semana{contextLabel ? <span> · {contextLabel}</span> : null}</>;
  // Como nos indicadores, o botão do título cobre o card inteiro e a seta indica o detalhe.
  const title = (clickable: boolean) => <h2>{clickable && onToggleDetail
    ? <button type="button" className="acp-meeting-kpi__toggle" aria-expanded={detailOpen} aria-controls="acp-meeting-detail-weekly" onClick={onToggleDetail}>{heading}</button> : heading}</h2>;
  const more = (label: string) => onToggleDetail ? <span className="wtb-more">{label}<AppIcon icon={ChevronRight} size="sm" /></span> : null;
  const cardClass = (clickable: boolean) => clickable && onToggleDetail ? ` is-clickable${detailOpen ? ' is-open' : ''}` : '';
  const icon = <span className="wts-icon" aria-hidden="true"><AppIcon icon={Target} size="sm" /></span>;
  const message = (text: string, action?: React.ReactNode, { empty = false, clickable = false } = {}) => <Card padding="sm" className={`wtb wtb--message${empty ? ' is-empty' : ''}${cardClass(clickable)}`} data-acp-weekly-banner>
    <div className="wtb-head">{icon}<div>{title(clickable)}<p role="status">{text}</p></div></div>{action}
  </Card>;
  if (query.isPending) return message('Carregando a meta semanal…');
  if (query.isError) return message('Não foi possível carregar a meta semanal.',
    <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Tentar novamente</Button>);
  const today = corporateToday();
  const current = currentWeeklyProgressComparison(rows, today);
  if (!current) return null;
  const previous = rows.find(row => row.periodEndDate < today);
  const shown = previous?.target ? previous : current;
  if (!shown.target) return message('Nenhuma meta cadastrada.', canManage ? more('Definir meta') : null, { empty: true, clickable: canManage });
  const status = spotlightStatus(shown);
  // Meta por colaborador/dia: um bloco por dia com RDO, como o "Feito / meta por dia" do detalhe.
  const goal = shown.goals[0];
  const days = perDay(shown) && goal ? dailyBreakdown(serviceHistory, shown, today) : [];
  const hits = days.filter(day => day.actualValue >= day.plannedValue).length;
  return <Card padding="sm" className={`wtb${cardClass(true)}`} data-acp-weekly-banner>
    <div className="wtb-head">{icon}<div>
      {title(true)}
      <p>{shown === previous ? 'Semana fechada' : 'Semana atual'} · {period(shown)}</p>
      <Badge tone={status.tone}>{status.label}</Badge>
    </div></div>
    <div className="wtb-main">
      {shown.goals.length ? <ul className={`wtb-goals${shown.goals.length === 1 ? ' is-single' : ''}`} aria-label="Metas da semana">
        {shown.goals.map((item, index) => <BannerGoal key={index} goal={item} row={shown} />)}
      </ul> : <p className="wts-caption">Nenhum cenário da meta se aplica aos serviços desta semana.</p>}
      {shown.goals.length > 1 && shown.logic === 'ANY' ? <p className="wts-caption">Basta uma ser cumprida (OU).</p> : null}
      {days.length ? <div className="wts-line wts-line--days">
        <span>Por dia</span>
        <span className="wts-day-strip" role="img" aria-label={`Feito e meta por dia: ${hits} de ${days.length} dias na meta. ${days.map(day =>
          `${short(day.date)}: ${weeklyValueLabel(day.actualValue, goal.metric)} de ${weeklyValueLabel(day.plannedValue, goal.metric)}`).join('; ')}`}>
          {days.map(day => <span key={day.date} className={day.actualValue >= day.plannedValue ? 'is-hit' : 'is-miss'}
            title={`${short(day.date)}: ${weeklyValueLabel(day.actualValue, goal.metric)} / ${weeklyValueLabel(day.plannedValue, goal.metric)}`}>
            <i aria-hidden="true" /><small aria-hidden="true">{short(day.date)}</small>
          </span>)}
        </span>
        <strong>{hits} de {days.length} dias</strong>
      </div> : null}
    </div>
    {more('Detalhe da meta')}
  </Card>;
}

/**
 * Meta semanal completa (no detalhe do card da meta, `embedded`, e no Efetivo). Abre na última semana
 * fechada (a da reunião de sexta) e alterna para a semana em andamento.
 */
export function WeeklyTargetSpotlight({ owner, progressHistory, canManage = false, onOpenHistory, contextLabel, embedded = false }: {
  owner: WeeklyTargetOwner; progressHistory?: ProgressHistoryPoint[]; canManage?: boolean; onOpenHistory: () => void; contextLabel?: string; embedded?: boolean;
}) {
  const [view, setView] = useState<'closed' | 'current'>('closed');
  const [request, setRequest] = useState<WeeklyTargetRequest | null>(null);
  const { query, targets, rows, serviceHistory, workdays } = useWeeklyTargets(owner, progressHistory);
  const today = corporateToday();
  const current = currentWeeklyProgressComparison(rows, today);
  const closed = rows.filter(row => row.periodEndDate < today);
  const previous = closed[0];
  const dialog = canManage ? <WeeklyTargetDialog owner={owner} request={request} targets={targets} workdays={workdays} onClose={() => setRequest(null)} /> : null;
  // No detalhe do dashboard, o painel já traz título, moldura e o botão de fechar.
  const cardClass = `wts${embedded ? ' wts--embedded' : ''}`;
  const head = (subtitle: React.ReactNode, actions?: React.ReactNode, status?: React.ReactNode) => embedded ? <header className="wts-head">
    <div>{contextLabel ? <h3>{contextLabel}</h3> : null}<p>{subtitle}</p></div>
    {actions ? <div className="wts-actions">{actions}</div> : null}
  </header> : <header className="wts-head">
    <span className="wts-icon" aria-hidden="true"><AppIcon icon={Target} size="sm" /></span>
    <div><h2>{contextLabel ? `${contextLabel} · ` : ''}Meta da semana{status}</h2><p>{subtitle}</p></div>
    {actions ? <div className="wts-actions">{actions}</div> : null}
  </header>;

  if (query.isPending) return <Card padding="sm" className={cardClass} data-acp-weekly-spotlight>{head('Carregando a meta semanal…')}<Skeleton variant="text" lines={2} label="Carregando meta semanal" /></Card>;
  if (query.isError) return <Card padding="sm" className={cardClass} data-acp-weekly-spotlight>{head('Meta semanal')}
    <Alert tone="warning" title="Não foi possível carregar a meta semanal." action={<Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Tentar novamente</Button>} /></Card>;
  if (!current) return null;
  // Sem meta na semana fechada nem na atual: só quem pode cadastrar vê o convite.
  if (!previous?.target && !current.target) {
    if (!canManage) return null;
    return <Card padding="sm" className={`${cardClass} wts--empty`} data-acp-weekly-spotlight>
      {head(`Nenhuma meta cadastrada para ${period(current)}.`, <>
        <Button size="sm" variant="secondary" onClick={() => setRequest({ weekStartDate: current.weekStartDate, referenceDate: today })}>Definir meta</Button>
        <Button size="sm" variant="ghost" onClick={onOpenHistory}>Histórico</Button>
      </>)}
      {dialog}
    </Card>;
  }
  const shown = view === 'closed' && previous ? previous : current;
  const evaluated = evaluatedWeeks(closed);
  const history = [...evaluated.slice(0, 5).reverse(), current];
  const definition = shown.target?.definition;

  // Recolhível como as demais seções; fechado, o status continua no título.
  const status = spotlightStatus(shown);
  const header = head(<>{formatDateOnly(shown.periodStartDate)} a {formatDateOnly(shown.periodEndDate)}
      {shown.goals.length === 1 ? ` · ${weeklyGoalLabel(shown.goals[0])}` : shown.goals.length > 1 ? ` · ${shown.goals.length} metas` : ''}
      {definition?.repeatWeekly || shown.target?.repeatedFromWeekStartDate ? ' · repete toda semana' : ''}</>, <>
      {previous ? <div className="wts-switch" role="group" aria-label="Semana exibida">
        <button type="button" aria-pressed={shown === previous} onClick={() => setView('closed')}>Fechada <span>{period(previous)}</span></button>
        <button type="button" aria-pressed={shown === current} onClick={() => setView('current')}>Atual <span>{period(current)}</span></button>
      </div> : null}
      {canManage ? <Button size="sm" variant="secondary" onClick={() => setRequest({ weekStartDate: current.weekStartDate, referenceDate: today })}>{current.target ? 'Editar meta' : 'Definir meta'}</Button> : null}
      <Button size="sm" variant="ghost" onClick={onOpenHistory}>Histórico</Button>
    </>, <Badge tone={status.tone} className="wts-head-status">{status.label}</Badge>);
  const body = <div className="wts-body">
    {shown.target ? shown.goals.length > 1 ? <MultiResult row={shown} /> : <SingleResult row={shown} history={serviceHistory} today={today} />
      : <div className="wts-now wts-now--empty"><p>Nenhuma meta valia para {period(shown)}.</p></div>}
    <div className="wts-history">
      <div className="wts-history-head"><span>Últimas semanas <em className="wts-legend"><i />meta</em></span>
        <strong>{evaluated.filter(reached).length} de {evaluated.length} atingidas</strong></div>
      <HistoryBars rows={history} selected={shown.weekStartDate} />
    </div>
  </div>;
  return <Card padding="sm" className={cardClass} data-acp-weekly-spotlight>
    {embedded ? <>{header}{body}</> : <ProjectDetailSection label="Meta da semana" header={header}>{body}</ProjectDetailSection>}
    {dialog}
  </Card>;
}
