import type { ReactNode } from 'react';
import type { BudgetBreakdownSlice, ProjectDetail } from '../../api/acompanhamentoComercial';
import { BarList, Button, Card } from '../ui/ds';
import { HelpTip } from '../ui/HelpTip';
import { PortalTip } from '../ui/PortalTip';
import { AppIcon } from '../icons/AppIcon';
import { CalendarClock, ClipboardList, Clock3, Coins, FileText, HardHat, Hourglass, Wallet } from 'lucide-react';
import { brl, DAY_META, fmtDate, fmtHM, fmtHours, toNum } from './projectDetailModel';
import { ProposalContributionDetails } from './ProjectDetailVisuals';
import { ProjectDetailSection } from './ProjectDetailSection';
import { dateGapDays, durationLabel, plannedWorkedDays, type MeetingEndSimulation } from './projectMeetingModel';
import './ProjectDetailStory.css';

function pct(value: number | null) {
  return value == null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

const weekPace = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p./semana`;

export function ProjectTimelineCard({ data, simulation = null }: { data: ProjectDetail; simulation?: MeetingEndSimulation | null }) {
  if (data.rentalTracking) return <Card padding="sm" className="acp-story-timeline"><h3>Período da locação</h3><p>{fmtDate(data.rentalTracking.startDate)} a {fmtDate(data.rentalTracking.endDate)}</p></Card>;
  const projectedEnd = simulation?.date ?? data.footer.projectedEndByPace;
  const gap = dateGapDays(projectedEnd, data.footer.expectedEndDate);
  const milestones = [
    { label: data.division ? 'Mobilização do escopo' : 'Mobilização', date: data.division ? data.division.mobilizationDate : data.footer.mobilizationDate, icon: HardHat },
    { label: data.division ? 'Início do escopo' : 'Início real', date: data.division ? data.division.startDate : data.footer.startDate, icon: CalendarClock },
    { label: simulation ? 'Término simulado' : 'Projeção pelo ritmo', date: projectedEnd, icon: Hourglass },
    { label: data.division ? 'Fim do escopo' : 'Término previsto', date: data.division ? data.division.endDate : data.footer.expectedEndDate, icon: CalendarClock }
  ];
  return <Card padding="sm" className="acp-story-timeline" data-acp-timeline>
    <div className="acp-story-card-head"><div><p>{data.division ? 'Linha do tempo da divisão' : 'Linha do tempo da missão'}</p><h3>{data.division ? 'A divisão em relação ao cronograma' : 'O projeto em relação ao cronograma'}</h3></div>
      <span className={`acp-story-status ${gap == null ? 'is-neutral' : gap > 0 ? 'is-warning' : 'is-success'}`}>
        {gap == null ? 'Sem projeção comparável' : gap > 0 ? `${durationLabel(gap)} após o previsto` : gap < 0 ? `${durationLabel(Math.abs(gap))} antes do previsto` : 'Na data prevista'}
      </span>
    </div>
    <ol className="acp-story-milestones">{milestones.map((milestone, index) => <li key={milestone.label} className={milestone.date ? index < 2 ? 'is-recorded' : index === 2 ? 'is-projected' : '' : ''}>
      <span className="acp-story-milestone-icon"><AppIcon icon={milestone.icon} size="sm" /></span>
      <span>{milestone.label}</span><strong>{fmtDate(milestone.date)}</strong>
    </li>)}</ol>
    {simulation ? <p className="acp-story-timeline-note" data-acp-end-simulation-note>
      Simulação: {gap == null ? `término em ${fmtDate(simulation.date)}.` : gap > 0 ? `${durationLabel(gap)} após a data prevista.` : gap < 0 ? `${durationLabel(Math.abs(gap))} antes da data prevista.` : 'conclusão na data prevista.'}
      {simulation.paceEnd ? ` Pelo ritmo, a projeção seria ${fmtDate(simulation.paceEnd)}.` : ''}
      {simulation.remainingDays != null && simulation.remainingDays <= 0 ? ' A data simulada já passou.'
        : simulation.requiredPctPerWeek != null ? ` Para terminar nessa data, o avanço precisa de ${weekPace(simulation.requiredPctPerWeek)}${simulation.currentPctPerWeek != null ? ` (atual: ${weekPace(simulation.currentPctPerWeek)})` : ''}.` : ''}
    </p> : <p className="acp-story-timeline-note">{gap == null ? 'A projeção aparece quando há dados suficientes de prazo e avanço.' : gap > 0 ? 'O ritmo acumulado projeta conclusão depois da data prevista.' : gap < 0 ? 'O ritmo acumulado projeta conclusão antes da data prevista.' : 'O ritmo acumulado projeta conclusão na data prevista.'}</p>}
  </Card>;
}

function LastDaysBar({ days }: { days: ProjectDetail['ultimosDias'] }) {
  return <div className="acp-story-time-days">
    <strong><HelpTip help="Status dos dias mais recentes com relatório de execução: verde = trabalhado, amarelo = trabalhado com standby, vermelho = totalmente parado. Passe o mouse para ver as horas.">Últimos dias</HelpTip></strong>
    {days.length === 0 ? <span className="acp-story-time-empty">Sem relatórios de execução.</span>
      : <div className="acp-story-time-bar" role="group" aria-label="Situação dos últimos dias">
        {days.map((day, index) => <PortalTip
          key={`${day.date}-${index}`}
          triggerClassName={`acp-story-time-segment ${DAY_META[day.status].cls}`}
          ariaLabel={`${fmtDate(day.date)}: ${DAY_META[day.status].label}`}
          content={<>
            <div className="acp-detail-tip-date">{fmtDate(day.date)}</div>
            <div className="acp-detail-tip-status"><span className={`acp-detail-tip-dot ${DAY_META[day.status].cls}`} />{DAY_META[day.status].label}</div>
            <div className="acp-detail-tip-row"><span>Trabalhado</span><strong>{fmtHM(day.workedMinutes)}</strong></div>
            <div className="acp-detail-tip-row"><span>Standby cliente</span><strong>{fmtHM(day.standbyMinutes)}</strong></div>
            {day.internalStandbyMinutes ? <div className="acp-detail-tip-row"><span>Pausa nossa conta</span><strong>{fmtHM(day.internalStandbyMinutes)}</strong></div> : null}
          </>}
        ><span aria-hidden="true" /></PortalTip>)}
      </div>}
  </div>;
}

type TimeItem = { label: string; value: string; sub: string; percent?: number | null; icon: typeof CalendarClock; help?: string; extra?: ReactNode };

function TimeItems({ items }: { items: TimeItem[] }) {
  return <div className="acp-story-time-grid">{items.map(item => <div className="acp-story-time-item" key={item.label}>
    <span className="acp-story-time-icon"><AppIcon icon={item.icon} size="sm" /></span><span>{item.help ? <HelpTip help={item.help}>{item.label}</HelpTip> : item.label}</span><strong>{item.value}</strong><small>{item.sub}</small>
    {item.extra ?? (item.percent != null ? <div className="acp-story-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, item.percent))}%` }} /></div> : null)}
  </div>)}</div>;
}

/** Detalhe do card Prazo: linha do tempo, dias e horas da execução registrada. */
export function ProjectTimeDetail({ data, onOpenStandbyHistory, simulation = null }: {
  data: ProjectDetail; onOpenStandbyHistory?: () => void;
  /** Simulação de término ativa (feita no card Prazo); troca a projeção na linha do tempo. */
  simulation?: MeetingEndSimulation | null;
}) {
  if (data.rentalTracking) return <div className="acp-story-time-detail" data-acp-time-detail><ProjectTimelineCard data={data} />
    <TimeItems items={[
      { label: 'Dias de locação', value: `${data.rentalTracking.elapsedDays ?? '—'} / ${data.rentalTracking.plannedDays ?? '—'}`, sub: 'Dias corridos do período', icon: CalendarClock },
      { label: 'Dias restantes', value: `${data.rentalTracking.remainingDays ?? '—'}`, sub: data.rentalTracking.remainingDays == null ? 'Informe início e fim no cadastro do projeto.' : 'Até o fim da locação', icon: Hourglass }
    ]} /></div>;
  const hours = data.workedHours;
  const workedDays = plannedWorkedDays(data);
  const workedHoursPct = hours?.plannedTotalHours != null && hours.plannedTotalHours > 0
    ? hours.totalPct ?? Math.round((hours.totalWorkedHours / hours.plannedTotalHours) * 100)
    : null;
  const normalHours = Math.max(0, hours?.normalWorkedHours ?? 0);
  const overtimeHours = Math.max(0, hours?.overtimeWorkedHours ?? 0);
  const hoursScale = Math.max(hours?.plannedTotalHours ?? 0, normalHours + overtimeHours, 1);
  const normalWidth = Math.min(100, Math.round(normalHours / hoursScale * 1000) / 10);
  const overtimeWidth = Math.min(100 - normalWidth, Math.round(overtimeHours / hoursScale * 1000) / 10);
  const items: TimeItem[] = [
    { label: 'Dias corridos', value: `${data.diasCorridos.elapsed ?? '—'} / ${data.diasCorridos.planned ?? '—'}`, sub: `${pct(data.diasCorridos.pct)} do prazo`, percent: data.diasCorridos.pct, icon: CalendarClock },
    { label: 'Dias trabalhados', value: `${workedDays.worked} / ${workedDays.planned ?? '—'}`,
      sub: workedDays.planned == null ? 'Previsão de dias de trabalho não informada na proposta'
        : `${pct(data.diasTrabalhados.pct)} dos dias de trabalho previstos${workedDays.partial ? ' (parcial)' : ''}`,
      percent: workedDays.planned == null ? null : data.diasTrabalhados.pct, icon: HardHat,
      help: 'Dias com relatório de execução, comparados aos dias de trabalho previstos na proposta (Access) ou no cronograma da divisão. O Precifica não envia esse total por projeto.' },
    { label: 'Horas trabalhadas', value: `${fmtHours(hours?.totalWorkedHours ?? 0)}${workedHoursPct != null ? ` · ${pct(workedHoursPct)}` : ''}`, sub: hours?.plannedTotalHours != null ? `de ${fmtHours(hours.plannedTotalHours)} previstas` : 'Sem previsão de horas', icon: Clock3,
      help: 'Soma das horas-homem dos relatórios de execução, separando horas normais e horas extras. Cada turno é multiplicado pela quantidade de colaboradores daquele turno. O percentual compara o total trabalhado com as horas previstas.',
      extra: <div className="acp-story-hours-breakdown" role="group" aria-label="Composição das horas trabalhadas">
        <div className="acp-story-hours-meter" aria-hidden="true">
          <span className="is-normal" style={{ width: `${normalWidth}%` }} />
          <span className="is-overtime" style={{ width: `${overtimeWidth}%` }} />
        </div>
        <div className="acp-story-hours-legend">
          <span><i className="is-normal" />Normais {fmtHours(normalHours)}</span>
          <span><i className="is-overtime" />HE {fmtHours(overtimeHours)}</span>
        </div>
      </div> },
    { label: 'Dias úteis', value: `${data.businessDays ?? '—'}`, sub: 'Dias úteis decorridos', icon: CalendarClock, help: 'Dias de segunda a sexta decorridos desde o início, sem descontar feriados. Segue o mesmo período dos dias corridos.' },
    { label: 'Dias parados', value: data.stoppedDays == null ? '—' : `${data.stoppedDays} ${data.stoppedDays === 1 ? 'dia' : 'dias'}`, sub: `${fmtHM(data.standby.minutes)} de standby do cliente`, icon: Hourglass, help: 'Datas distintas em que o standby por conta do cliente cobriu a jornada completa. O tempo de standby inclui também as paradas parciais e é contado em horas-homem.' },
    { label: 'Pausas por nossa conta', value: fmtHM(data.internalStandby?.minutes ?? 0), sub: `${data.internalStandby?.count ?? 0} ${(data.internalStandby?.count ?? 0) === 1 ? 'relatório' : 'relatórios'} · uso interno`, icon: Hourglass, help: 'Paradas causadas por nós (falha em nossos equipamentos, acidentes, falta de recurso nosso), em horas-homem. Registro interno: não aparece no RDO nem é cobrado como standby.' }
  ];
  return <div className="acp-story-time-detail" data-acp-time-detail>
    <ProjectTimelineCard data={data} simulation={simulation} />
    <TimeItems items={items} />
    {onOpenStandbyHistory ? <div className="acp-story-time-actions">
      <Button type="button" size="sm" variant="secondary" aria-haspopup="dialog" data-acp-standby-history-trigger onClick={onOpenStandbyHistory}>Ver histórico de standby</Button>
    </div> : null}
  </div>;
}

/** Detalhe do card Relatórios: assinaturas, último RDO e situação dos últimos dias. */
export function ProjectReportsDetail({ data, reportsAction }: { data: ProjectDetail; reportsAction?: ReactNode }) {
  const signed = data.rdoSignatures?.signed;
  const total = data.rdoSignatures?.total;
  const pending = signed != null && total != null ? Math.max(0, total - signed) : null;
  return <div className="acp-story-reports-detail" data-acp-reports-detail>
    <TimeItems items={[
      { label: 'RDOs assinados', value: `${signed ?? '—'} / ${total ?? '—'}`, sub: 'Assinados / total de RDOs', percent: total ? (signed ?? 0) / total * 100 : null, icon: ClipboardList },
      { label: 'Aguardando assinatura', value: pending == null ? '—' : `${pending}`, sub: pending ? 'RDOs ainda sem assinatura' : 'Nenhum RDO pendente', icon: FileText },
      { label: 'Último RDO', value: fmtDate(data.header.lastRdoDate), sub: data.header.lastRdoDate ? 'Último lançamento registrado' : 'Sem relatório registrado', icon: ClipboardList }
    ]} />
    <LastDaysBar days={data.ultimosDias} />
    {reportsAction ? <div className="acp-story-time-actions">{reportsAction}</div> : null}
  </div>;
}

export function ProjectFinancialSnapshot({ data, children, onViewAdditionalContribution, status, costEntriesAction }: {
  data: ProjectDetail; children?: ReactNode;
  /** Abre o detalhamento de cada custo importado (fornecedores, itens e lançamentos). */
  costEntriesAction?: ReactNode;
  onViewAdditionalContribution?: (proposal: BudgetBreakdownSlice) => void;
  /** Selo calculado pelo resumo de reunião (gasto comparado ao avanço); sem ele, compara só com o previsto. */
  status?: { tone: 'success' | 'warning' | 'danger' | 'neutral'; label: string };
}) {
  const presentation = Boolean(data.presentation);
  const actual = data.consumo.gasto + (data.maoDeObra.custo ?? 0);
  const planned = data.consumo.previsto;
  const spentPct = planned != null && planned > 0 ? actual / planned * 100 : null;
  const remaining = planned == null ? null : planned - actual;
  const segments = [
    { label: 'Compras Omie', value: data.consumo.omie ?? 0, className: 'omie' },
    { label: 'Estoque', value: data.consumo.estoque ?? 0, className: 'stock' },
    { label: 'Custos manuais', value: data.consumo.manual ?? 0, className: 'manual' },
    { label: 'Mão de obra', value: data.maoDeObra.custo ?? 0, className: 'labor' }
  ];
  const segmentTotal = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  return <Card padding="sm" className="acp-story-financial" data-acp-financial-snapshot>
    <ProjectDetailSection label="Consumo de gastos" header={<>
      <div className="acp-story-card-head"><div><h3>{presentation ? 'Custo realizado' : 'Consumo de gastos'}</h3>{!presentation ? <p className="acp-detail-section-subtitle">Quanto do previsto já foi usado</p> : null}</div>
        {!presentation ? status ? <span className={`acp-story-status is-${status.tone}`}>{status.label}</span>
          : <span className={`acp-story-status ${spentPct == null ? 'is-neutral' : spentPct > 100 ? 'is-warning' : 'is-success'}`}>{spentPct == null ? 'Sem orçamento' : spentPct > 100 ? 'Acima do previsto' : 'Dentro do previsto'}</span> : null}
      </div>
    </>}>
      <div className="acp-story-amount"><strong>{brl(actual)}</strong>{!presentation ? <span>de {brl(planned)} previstos{spentPct != null ? ` · ${pct(spentPct)}` : ''}</span> : null}</div>
      {!data.division && data.consumo.previstoIntegral != null && data.consumo.previstoIntegral !== planned ? (
        <p className="acp-story-caption">Previsto integral: {brl(data.consumo.previstoIntegral)} · Considerado{data.proposalPercentage != null ? ` (${data.proposalPercentage.toLocaleString('pt-BR')}%)` : ''}: {brl(planned)}</p>
      ) : null}
      {!presentation ? <><div className={`acp-story-meter acp-story-meter--large${spentPct != null && spentPct > 100 ? ' is-over' : ''}`} aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, spentPct ?? 0))}%` }} /></div>
      <p className="acp-story-caption">{remaining == null ? 'Custo previsto não informado.' : remaining >= 0 ? `${brl(remaining)} ainda disponíveis no previsto` : `${brl(Math.abs(remaining))} acima do previsto`}</p></> : null}
      <div className="acp-story-divider" />
      <ProjectDetailSection label="De onde veio o custo" header={<>
        <h4>De onde veio o custo</h4>
      </>}>
        <div className="acp-story-cost-stack" aria-label="Distribuição dos custos informados">{segments.filter(segment => segment.value > 0).map(segment =>
          <span key={segment.label} className={`is-${segment.className}`} style={{ width: `${segmentTotal > 0 ? segment.value / segmentTotal * 100 : 0}%` }} title={`${segment.label}: ${brl(segment.value)}`} />)}</div>
        <div className="acp-story-cost-legend">{segments.map(segment => <div key={segment.label}><span className={`is-${segment.className}`} />{segment.label}<strong>{brl(segment.value)}</strong></div>)}</div>
        {costEntriesAction ? <div className="acp-story-cost-actions">{costEntriesAction}</div> : null}
      </ProjectDetailSection>
      {!presentation ? <ProposalContributionDetails original={data.budgetBreakdown?.original} additionals={data.budgetBreakdown?.additionals}
        onViewAdditionalContribution={onViewAdditionalContribution} /> : null}
      <div className="acp-story-divider" />
      <ProjectDetailSection label="Maiores gastos (Omie + estoque + manual)" header={<>
        <h4><HelpTip help="As 5 maiores categorias de despesa do projeto, somando Omie sem salários, consumo líquido de químicos/filtros do estoque e custos manuais.">Maiores gastos (Omie + estoque + manual)</HelpTip></h4>
      </>}>
        {data.maioresGastos.length === 0 ? <p className="acp-story-caption">Sem gastos registrados.</p> : <BarList
          aria-label="Maiores gastos por categoria"
          items={data.maioresGastos.map((spend, index) => ({
            id: String(index), label: spend.categoria, valueLabel: brl(spend.total),
            percentage: 100 * Math.max(0, spend.total) / Math.max(1, ...data.maioresGastos.map(item => item.total))
          }))}
        />}
      </ProjectDetailSection>
      {children}
    </ProjectDetailSection>
  </Card>;
}

export function ProjectBillingSnapshot({ data }: { data: ProjectDetail }) {
  const expected = toNum(data.faturamento.previsto);
  const invoiced = toNum(data.faturamento.realizado);
  const invoiceCount = data.faturamento.notas ?? 0;
  return <Card padding="sm" className="acp-story-billing" data-acp-billing-snapshot>
    <ProjectDetailSection label="Faturamento e impostos" header={<>
      <div className="acp-story-card-head"><div><h3>Faturamento e impostos</h3><p className="acp-detail-section-subtitle">Venda e documentos sincronizados</p></div><AppIcon icon={FileText} /></div>
    </>}>
      <div className="acp-story-billing-main"><span>Faturado no Omie</span><strong>{brl(invoiced)}</strong><small>de {brl(expected)} previstos</small></div>
      {expected != null && expected > 0 && invoiced != null ? <div className="acp-story-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, invoiced / expected * 100))}%` }} /></div> : null}
      <div className="acp-story-billing-facts">
        <span><AppIcon icon={FileText} size="sm" /> Documentos <strong>{invoiceCount}</strong></span>
        {data.presumedProfitTaxes ? <span><AppIcon icon={Coins} size="sm" /> {data.presentation ? 'Impostos' : 'Impostos estimados'} <strong>{brl(data.presumedProfitTaxes.totalTax)}</strong></span> : null}
        <span><AppIcon icon={Wallet} size="sm" /> Venda prevista <strong>{brl(expected)}</strong></span>
      </div>
      <p className="acp-story-caption">{invoiceCount ? 'Faturamento sincronizado no Omie; consulte os documentos e o recebimento abaixo.' : 'Sem documento de faturamento sincronizado para este projeto.'}</p>
    </ProjectDetailSection>
  </Card>;
}
