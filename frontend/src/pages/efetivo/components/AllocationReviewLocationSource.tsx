import type { ReviewLocation, ReviewLocationFlag, ReviewLocationPunch, ReviewProject } from '../../../api/allocationReview';
import { Badge } from '../../../components/ui/ds';
import {
  formatDistance,
  LOCATION_FLAG_LABELS,
  LOCATION_STATE_LABELS,
  locationSourceState,
  locationStateTone,
  mapUrl,
  projectShortLabel,
  PUNCH_SOURCE_LABELS
} from './allocationReviewPresentation';

/*
 * Fonte "Localização" no painel do dia da conferência (feature 043). Só informativa: mostra
 * onde cada batida foi registrada, sem mudar a sugestão nem as pendências (D2).
 */

const WARNING_FLAGS = new Set<ReviewLocationFlag>(['NO_FIX', 'LOW_ACCURACY', 'WHATSAPP']);

function placeOf(punch: ReviewLocationPunch) {
  if (punch.city) return punch.city;
  if (punch.address) return punch.address;
  if (punch.latitude != null) return 'Fora de endereço conhecido';
  return 'Sem localização';
}

function nearestLabel(punch: ReviewLocationPunch, projectsById: Map<string, ReviewProject>) {
  const nearest = punch.nearest;
  const distance = formatDistance(nearest?.distanceM);
  if (!nearest || !distance) return null;
  const target = nearest.isSede ? 'Sede' : projectShortLabel(projectsById.get(nearest.projectId || ''), nearest.projectId || '');
  return nearest.inside ? `no local de ${target} (${distance} do centro)` : `a ${distance} de ${target}`;
}

function PunchItem({ punch, projectsById }: { punch: ReviewLocationPunch; projectsById: Map<string, ReviewProject> }) {
  const place = placeOf(punch);
  const url = mapUrl(punch.latitude, punch.longitude);
  const distance = nearestLabel(punch, projectsById);
  return (
    <li className="allocation-review-location__punch">
      <span className="allocation-review-location__time">{punch.time}</span>
      <span className="allocation-review-location__place" title={punch.address || place}>
        {punch.type ? `${punch.type} · ` : ''}{place}
      </span>
      {url ? (
        <a className="allocation-review-location__map" href={url} target="_blank" rel="noopener noreferrer"
          aria-label={`Ver no mapa a batida das ${punch.time}`}>
          ver no mapa
        </a>
      ) : null}
      <span className="allocation-review-location__meta">
        <span>{PUNCH_SOURCE_LABELS[punch.source]}</span>
        {distance ? <span>{distance}</span> : null}
        {punch.flags.map(flag => (
          <Badge key={flag} tone={WARNING_FLAGS.has(flag) ? 'warning' : 'neutral'}>{LOCATION_FLAG_LABELS[flag]}</Badge>
        ))}
      </span>
      {punch.declaredAddress ? (
        <span className="allocation-review-location__declared">Informado pelo colaborador: {punch.declaredAddress}</span>
      ) : null}
    </li>
  );
}

export function AllocationReviewLocationSource({ location, projectsById }: {
  location: ReviewLocation | undefined;
  projectsById: Map<string, ReviewProject>;
}) {
  if (!location) return null;
  const state = locationSourceState(location.state);
  const icon = state === 'confirms' ? '✓' : state === 'diverges' ? '!' : '–';
  return (
    <div className={`allocation-review-source allocation-review-location is-${state}`} data-location-state={location.state}>
      <span className="allocation-review-source__icon" aria-hidden="true">{icon}</span>
      <div className="allocation-review-location__body">
        <span className="allocation-review-location__heading">
          <strong>Localização</strong>
          <Badge tone={locationStateTone(location.state)}>{LOCATION_STATE_LABELS[location.state]}</Badge>
        </span>
        {location.reason ? <p>{location.reason}</p> : null}
        {location.travel && (location.travel.fromCity || location.travel.toCity) ? (
          <p>Trajeto: de {location.travel.fromCity || 'local sem cidade'} para {location.travel.toCity || 'local sem cidade'}.</p>
        ) : null}
        {location.unconfirmedSite ? <p className="allocation-review-location__unconfirmed">Usou um local ainda não confirmado (veja em Locais).</p> : null}
        {location.punches.length ? (
          <ul className="allocation-review-location__list" aria-label="Batidas do dia">
            {location.punches.map(punch => <PunchItem key={punch.sequence} punch={punch} projectsById={projectsById} />)}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
