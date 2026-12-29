import type { ReviewViewMode } from './allocationReviewParams';

// Peças comuns às visões de semana e de mês da conferência de alocação.

export function AllocationReviewViewToggle({ view, onChange }: { view: ReviewViewMode; onChange: (view: ReviewViewMode) => void }) {
  return (
    <div className="efetivo-segmented allocation-review-view-toggle" role="group" aria-label="Visão">
      {([['semana', 'Semana'], ['mes', 'Mês'], ['locais', 'Locais']] as const).map(([value, label]) => (
        <button key={value} type="button" className={view === value ? 'active' : ''} aria-pressed={view === value} onClick={() => onChange(value)} data-allocation-review-work-sites={value === 'locais' ? '' : undefined}>{label}</button>
      ))}
    </div>
  );
}

const LEGEND: Array<[string, string]> = [
  ['project', 'Projeto'],
  ['travel', 'Viagem'],
  ['visit', 'Visita técnica'],
  ['sede', 'Sede'],
  ['folga', 'Folga'],
  ['absence', 'Falta / férias / afastamento'],
  ['pending', 'Divergência'],
  ['none', 'Sem informação']
];

export function AllocationReviewLegend({ showDots = false }: { showDots?: boolean }) {
  return (
    <ul className="allocation-review-legend" aria-label="Legenda">
      {LEGEND.map(([tone, label]) => (
        <li key={tone}><i className={`allocation-review-swatch is-${tone}`} aria-hidden="true" />{label}</li>
      ))}
      {showDots ? (
        <li className="allocation-review-legend__dots">
          Pontinhos, na ordem Ponto, RDO e Efetivo:
          <span><i className="allocation-review-dot is-confirms" aria-hidden="true" />confirma</span>
          <span><i className="allocation-review-dot is-diverges" aria-hidden="true" />diverge</span>
          <span><i className="allocation-review-dot is-none" aria-hidden="true" />sem dado</span>
          <span><i className="allocation-review-dot allocation-review-dot--location is-location-confirms" aria-hidden="true" />quadradinho: localização das batidas</span>
        </li>
      ) : null}
    </ul>
  );
}
