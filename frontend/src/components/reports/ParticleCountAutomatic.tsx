import { useEffect, type ReactNode } from 'react';

import {
  PARTICLE_COUNT_MODES,
  formatParticleClass,
  formatTicketDate,
  particleCountFieldValues,
  particleCountWarnings,
  particleStandardLabel,
  resolveParticleCountMode,
  type ParticleCheckedEntry,
  type ParticleSelection
} from '../../../../shared/modules/particle-count.js';
import type { UploadedFile } from '../../api/uploads';
import { useParticleCountReadings, type ParticlePhotoStatus } from '../../hooks/useParticleCountReadings';
import { Alert, Badge, Button, Spinner, Switch } from '../ui/ds';
import type { UploadPreviewFile } from '../ui/UploadField';
import { RdoParticleCountNovelty } from './RdoParticleCountNovelty';
import './particleCount.css';

// Leitura automática das fotos do laudo (feature 045): selo por foto, cartão com inicial × final e a troca para o
// preenchimento manual. Carregado sob demanda pelo ParticulasBlock (só com "Houve contagem de partículas?" = Sim).

const FIELD_KEYS = { initialNas: 'contagemInicialNas', finalNas: 'contagemFinalNas', initialIso: 'contagemInicialIso', finalIso: 'contagemFinalIso' } as const;
const EMPTY_VALUES = { contagemInicialNas: '', contagemFinalNas: '', contagemInicialIso: '', contagemFinalIso: '' };

function text(value: unknown) {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function PhotoStatus({ status, editable, onRetry }: { status: ParticlePhotoStatus | undefined; editable: boolean; onRetry: () => void }) {
  if (!status) return null;
  const retry = editable ? <Button variant="link" size="sm" onClick={onRetry}>Ler de novo</Button> : null;
  if (status.kind === 'pending') return <Badge tone="neutral">Aguardando leitura</Badge>;
  if (status.kind === 'reading') return <span className="particle-photo-status"><Spinner size="sm" decorative /> Lendo…</span>;
  if (status.kind === 'not-ticket') return <span className="particle-photo-status"><Badge tone="neutral">Não é ticket</Badge>{retry}</span>;
  if (status.kind === 'failed') return <span className="particle-photo-status" title={status.message}><Badge tone="danger">Não foi lida</Badge>{retry}</span>;
  if (status.unconfirmed && !status.confirmed) return <span className="particle-photo-status"><Badge tone="warning">Não confiável</Badge>{retry}</span>;
  const tickets = status.confirmed + status.unconfirmed;
  return (
    <span className="particle-photo-status">
      <Badge tone={status.unconfirmed ? 'warning' : 'success'}>{tickets > 1 ? `Lida · ${tickets} tickets` : 'Lida'}</Badge>
      {status.unconfirmed ? <>{retry}</> : null}
    </span>
  );
}

function CountSummary({ label, entry, emptyText = 'Ainda não lida' }: { label: string; entry: ParticleCheckedEntry | null; emptyText?: string }) {
  const ticket = entry?.ticket;
  return (
    <div className="particle-count-summary__item">
      <span className="particle-count-summary__label">{label}</span>
      {ticket ? (
        <>
          <strong className="particle-count-summary__value">{formatParticleClass(ticket.result) || '—'}</strong>
          <span className="particle-count-summary__meta">
            {[particleStandardLabel(ticket.standard), [formatTicketDate(ticket.date), ticket.time].filter(Boolean).join(' '), ticket.testNumber ? `Teste ${ticket.testNumber}` : '']
              .filter(Boolean).join(' · ')}
          </span>
        </>
      ) : <span className="particle-count-summary__meta">{emptyText}</span>}
    </div>
  );
}

function ignoredText(selection: ParticleSelection) {
  const parts = [];
  if (selection.ignored.unconfirmed) parts.push(`${selection.ignored.unconfirmed} ${selection.ignored.unconfirmed > 1 ? 'leituras não confiáveis ficaram' : 'leitura não confiável ficou'} de fora`);
  if (selection.ignored.duplicates) parts.push(`${selection.ignored.duplicates} ${selection.ignored.duplicates > 1 ? 'repetidas contaram' : 'repetida contou'} uma vez`);
  return parts.join('; ');
}

export default function ParticleCountAutomatic({ data, onChange, disabled, files, reportDate, serviceStartDate, counterSerial, renderUpload, manualFields }: {
  data: Record<string, unknown>;
  onChange: (update: Record<string, unknown>) => void;
  disabled: boolean;
  files: UploadedFile[];
  reportDate?: string | null;
  serviceStartDate?: string | null;
  counterSerial?: string | null;
  renderUpload: (renderFileStatus?: (file: UploadPreviewFile) => ReactNode) => ReactNode;
  manualFields: ReactNode;
}) {
  const mode = resolveParticleCountMode(data);
  const automatic = mode === PARTICLE_COUNT_MODES.AUTO;
  const editable = !disabled;
  const { enabled, statuses, selection, settled, reading, retry } = useParticleCountReadings({
    files, active: automatic, editable, reportDate, serviceStartDate, counterSerial
  });
  const identified = Boolean(selection.fillable && selection.initial);

  // Modo automático: os campos NAS/ISO seguem a leitura (só depois que todas as fotos foram resolvidas).
  const values = particleCountFieldValues(selection);
  const patch = Object.fromEntries(Object.entries(FIELD_KEYS).map(([key, field]) => [field, values[key as keyof typeof values]]));
  const differs = Object.entries(patch).some(([field, value]) => text(data[field]) !== value);
  useEffect(() => {
    if (!automatic || !editable || enabled !== true || !settled || !differs) return;
    onChange({ ...patch, contagemParticulasModo: PARTICLE_COUNT_MODES.AUTO });
    // patch muda junto com differs; repetir a dependência criaria um ciclo.
  }, [automatic, editable, enabled, settled, differs]); // eslint-disable-line react-hooks/exhaustive-deps

  const toManual = () => onChange({ contagemParticulasModo: PARTICLE_COUNT_MODES.MANUAL });
  // Volta à leitura: limpa o que foi digitado; a leitura preenche de novo.
  const toAutomatic = () => onChange({ ...EMPTY_VALUES, contagemParticulasModo: PARTICLE_COUNT_MODES.AUTO });

  const upload = (
    <div className="particle-count-photos" data-tour="particle-count-photos">
      {renderUpload(automatic && enabled !== false
        ? file => <PhotoStatus status={statuses.get(String(file.url || ''))} editable={editable} onRetry={() => retry(String(file.url || ''))} />
        : undefined)}
      <RdoParticleCountNovelty enabled={editable && enabled === true} />
    </div>
  );

  // Servidor sem leitura automática: como antes desta função.
  if (enabled === false) return <>{upload}{manualFields}</>;

  if (!automatic) {
    return (
      <>
        {upload}
        <div className="particle-count-mode" data-tour="particle-count-mode">
          <Switch label="Preencher manualmente" description="Os valores digitados valem para o RDO e o RCPU, sem a tabela das contagens." checked disabled={disabled} onChange={toAutomatic} />
        </div>
        {manualFields}
      </>
    );
  }

  const ignored = ignoredText(selection);
  // Serviço que continua amanhã (não finalizado neste RDO): sem final ainda é o esperado, não é aviso. As fotos dos dias
  // anteriores vêm junto na continuação, e o RCPU (gerado só na finalização) usa as contagens de todos os dias.
  const serviceFinalized = data.finalized === true;
  const warnings = particleCountWarnings(selection, { serviceFinalized });
  const awaitingFinal = !serviceFinalized && !selection.final;
  // No celular o título do selo não aparece: o motivo da falha vai por extenso no cartão.
  const failures = [...new Set([...statuses.values()].flatMap(status => (status.kind === 'failed' ? [status.message] : [])))];
  return (
    <>
      {upload}
      <div className="particle-count-result" aria-live="polite" data-tour="particle-count-result">
        {identified ? (
          <Alert tone={warnings.length ? 'warning' : 'success'} role="status" title="Contagem lida das fotos">
            <div className="particle-count-summary">
              <CountSummary label="Inicial" entry={selection.initial} />
              <CountSummary label={serviceFinalized || !selection.final ? 'Final' : 'Final até agora'} entry={selection.final} emptyText={awaitingFinal ? 'Na finalização do serviço' : undefined} />
            </div>
            {selection.intermediates.length ? (
              <p className="particle-count-result__note">
                Intermediárias: {selection.intermediates.map(item => [item.ticket.testNumber ? `teste ${item.ticket.testNumber}` : formatTicketDate(item.ticket.date), formatParticleClass(item.ticket.result)].filter(Boolean).join(' ')).join(', ')}
              </p>
            ) : null}
            {warnings.length ? <ul className="particle-count-result__warnings">{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul> : null}
            {awaitingFinal ? <p className="particle-count-result__note">Serviço em andamento: as fotos dos próximos dias entram nesta conta, e a última contagem vira a final quando o serviço for finalizado.</p> : null}
            {ignored ? <p className="particle-count-result__note">{ignored}.</p> : null}
            {failures.length && !reading ? <p className="particle-count-result__note">Não foi possível ler: {failures.join(' ')}</p> : null}
            {editable ? <Button variant="link" size="sm" onClick={toManual}>Preencher manualmente</Button> : null}
          </Alert>
        ) : (
          <>
            <p className="particle-count-result__status">
              {reading ? <><Spinner size="sm" decorative /> Lendo {reading > 1 ? `${reading} fotos` : 'a foto'} do laudo…</>
                : selection.initial ? 'As contagens lidas não preenchem sozinhas. Confira o aviso abaixo ou preencha à mão.'
                : files.length ? 'Nenhuma contagem confirmada nas fotos. Confira as fotos ou preencha à mão.'
                : 'Envie as fotos dos tickets do contador: o app lê e preenche NAS/ISO inicial e final.'}
            </p>
            {warnings.length && !reading ? <ul className="particle-count-result__warnings">{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul> : null}
            {ignored && !reading ? <p className="particle-count-result__note">{ignored}.</p> : null}
            {failures.length && !reading ? <p className="particle-count-result__note" role="alert">Não foi possível ler: {failures.join(' ')}</p> : null}
            <div className="particle-count-mode" data-tour="particle-count-mode">
              <Switch label="Preencher manualmente" checked={false} disabled={disabled} onChange={toManual} />
            </div>
          </>
        )}
      </div>
    </>
  );
}
