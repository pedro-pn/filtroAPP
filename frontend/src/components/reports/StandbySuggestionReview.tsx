import { useId, useState } from 'react';
import { reviewedStandbyFields, standbyMinutesAfterBreaks, type PauseResponsibility, type StandbyBreak, type StandbyFields, type StandbySuggestion } from '../../utils/standbySuggestion';
import { formatReportMinutes, parseDurationToMinutes } from '../../utils/reportOvertime';
import { StandbyBreakQuestion } from './StandbyBreakQuestion';
import { StandbyResponsibilityQuestion } from './StandbyResponsibilityQuestion';
import { Modal } from '../ui/Modal';
import { Alert, Button, Input, Textarea } from '../ui/ds';
import './StandbySuggestionReview.css';

export type StandbyReviewResult = StandbyFields | 'skip' | 'cancel';

interface StandbySuggestionReviewProps {
  suggestion: StandbySuggestion;
  reviewer: boolean;
  disabled: boolean;
  onOpen: () => void;
  onDismiss: () => void;
}

function bannerText(suggestion: StandbySuggestion) {
  if (suggestion.clears) {
    return 'As anotações não mencionam mais pausas, mas o standby aplicado antes continua preenchido. Revise para removê-lo.';
  }
  const changed = suggestion.stale ? 'As anotações mudaram depois que o standby foi aplicado. ' : '';
  const source = suggestion.method === 'ai' ? 'A IA identificou nas anotações' : 'As anotações indicam';
  if (!suggestion.duration) {
    return `${changed}${suggestion.method === 'ai' ? 'A IA identificou' : 'As anotações mencionam'} uma pausa sem tempo definido. Confira os trechos e informe o tempo total antes de aplicar.`;
  }
  if (suggestion.partial) {
    return `${changed}${source} ${suggestion.duration} de paralisação com horário ou duração, e outra pausa sem tempo informado. Confira e complete o total antes de aplicar.`;
  }
  return `${changed}${source} ${suggestion.duration} de paralisação.${suggestion.breaks.length ? ' Confirme se o período incluiu o intervalo.' : ' Confira o total e o motivo sugeridos.'}`;
}

/** Aviso no formulário. A revisão em si é o StandbySuggestionDialog, aberto pelo hook. */
export function StandbySuggestionReview({ suggestion, reviewer, disabled, onOpen, onDismiss }: StandbySuggestionReviewProps) {
  return (
    <Alert tone="warning" className="standby-suggestion" title={suggestion.clears ? 'Standby desatualizado' : suggestion.stale ? 'Pausas alteradas — sugestão de standby atualizada' : 'Pausas identificadas — sugestão de standby'}>
      <p>{bannerText(suggestion)}</p>
      {!reviewer ? <p>A sugestão também aparecerá para o revisor se o standby ficar sem preenchimento.</p> : null}
      <div className="standby-suggestion__actions">
        <Button size="sm" disabled={disabled} onClick={onOpen}>Revisar sugestão</Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onDismiss}>{suggestion.clears ? 'Manter standby' : 'Ignorar sugestão'}</Button>
      </div>
    </Alert>
  );
}

export function StandbySuggestionDialog({ suggestion, existing, submitting, onResolve }: {
  suggestion: StandbySuggestion;
  existing: StandbyFields;
  submitting: boolean;
  onResolve: (result: StandbyReviewResult) => void;
}) {
  const id = useId();
  const [editedDuration, setEditedDuration] = useState<string | null>(null);
  const [editedReason, setEditedReason] = useState<string | null>(null);
  const [deductions, setDeductions] = useState<Partial<Record<StandbyBreak['id'], number>>>({});
  const calculatedMinutes = standbyMinutesAfterBreaks(suggestion, deductions);
  const answered = !suggestion.breaks.length || calculatedMinutes !== null;
  const deductedMinutes = Object.values(deductions).reduce((sum, value) => sum + (value || 0), 0);
  const duration = editedDuration ?? (calculatedMinutes === null ? suggestion.duration : formatReportMinutes(calculatedMinutes));
  // O motivo é só o texto do colaborador: o desconto do intervalo aparece no resumo abaixo e fica no recibo, não no motivo.
  const reason = editedReason ?? suggestion.reason;
  const onlyBreak = answered && calculatedMinutes === 0 && duration === '00:00';
  const [responsibility, setResponsibility] = useState<PauseResponsibility | null>(suggestion.responsibility);
  const [internalDuration, setInternalDuration] = useState(suggestion.internalMinutes ? formatReportMinutes(suggestion.internalMinutes) : '');
  const totalMinutes = parseDurationToMinutes(duration);
  const internalMinutes = /^\d{2}:[0-5]\d$/.test(internalDuration) ? parseDurationToMinutes(internalDuration) : 0;
  const responsibilityValid = onlyBreak || (responsibility !== null
    && (responsibility !== 'both' || (internalMinutes > 0 && internalMinutes < totalMinutes)));
  const valid = /^\d{2}:[0-5]\d$/.test(duration) && Number(duration.slice(0, 2)) < 24
    && answered && (totalMinutes > 0 ? Boolean(reason.trim()) && responsibilityValid : onlyBreak);
  const applyLabel = suggestion.clears ? (submitting ? 'Remover standby e continuar' : 'Remover standby')
    : onlyBreak ? 'Confirmar sem standby'
    : responsibility === 'internal' ? (submitting ? 'Registrar pausa e continuar' : 'Registrar pausa interna')
    : submitting ? 'Aplicar e continuar' : 'Aplicar standby';
  return (
    <Modal
      open
      title="Revisar sugestão de standby"
      appearance="design-system"
      size="md"
      fullscreenOnMobile={false}
      backdropClassName="standby-suggestion-backdrop"
      panelClassName="standby-suggestion-dialog"
      onClose={() => onResolve('cancel')}
      footer={(
        <div className="standby-suggestion__actions">
          <Button variant="ghost" onClick={() => onResolve('cancel')}>Voltar ao relatório</Button>
          {submitting ? <Button variant="secondary" onClick={() => onResolve('skip')}>Continuar sem aplicar</Button> : null}
          <Button variant="primary" disabled={!valid} onClick={() => onResolve(reviewedStandbyFields(suggestion, duration, reason, deductedMinutes, responsibility ?? 'client', internalDuration))}>
            {applyLabel}
          </Button>
        </div>
      )}
    >
      {suggestion.clears ? (
        <div className="standby-suggestion__editor">
          <p>As anotações não mencionam mais pausas. Ao confirmar, o standby e a pausa por nossa conta aplicados por uma revisão anterior serão removidos.</p>
          <Alert tone="info">
            {existing.standby ? `Standby atual (cliente): ${existing.standbyDuration || 'tempo não informado'}; motivo: ${existing.standbyMotivo || 'não informado'}. ` : ''}
            {existing.internalStandby ? `Pausa atual por nossa conta: ${existing.internalStandbyDuration || 'tempo não informado'}; motivo: ${existing.internalStandbyMotivo || 'não informado'}.` : ''}
          </Alert>
          <p>Se a pausa ainda aconteceu, volte ao relatório e descreva-a nas anotações, ou ignore a sugestão para manter o standby.</p>
        </div>
      ) : (
        <div className="standby-suggestion__editor">
          <p>
            {suggestion.method === 'ai' ? 'Confira as pausas que a IA identificou nas anotações.' : 'Confira as pausas identificadas nas anotações.'}
            {' '}Você pode ajustar o total e o motivo antes de preencher o standby.
          </p>
          {suggestion.warnings.map(warning => <Alert key={warning} tone="warning">{warning}</Alert>)}
          {existing.standby || existing.internalStandby ? (
            <Alert tone="info">
              {existing.standby ? `Standby atual (cliente): ${existing.standbyDuration || 'tempo não informado'}; motivo: ${existing.standbyMotivo || 'não informado'}. ` : ''}
              {existing.internalStandby ? `Pausa atual por nossa conta: ${existing.internalStandbyDuration || 'tempo não informado'}; motivo: ${existing.internalStandbyMotivo || 'não informado'}. ` : ''}
              Ao aplicar, os tempos e motivos atuais serão substituídos pelos valores abaixo.
            </Alert>
          ) : null}
          <details open>
            <summary>Trechos identificados</summary>
            <ul className="standby-suggestion__evidence">
              {suggestion.evidence.map((item, index) => <li key={index}><strong>{item.source}:</strong> {item.text}</li>)}
            </ul>
          </details>
          {suggestion.breaks.map(option => (
            <StandbyBreakQuestion key={option.id} option={option} onChange={minutes => {
              setDeductions(current => ({ ...current, [option.id]: minutes }));
              setEditedDuration(null);
            }} />
          ))}
          {suggestion.breaks.length && calculatedMinutes !== null ? (
            <Alert tone="info">
              Períodos identificados: {suggestion.duration}. Intervalo descontado: {formatReportMinutes(deductedMinutes)}.
              {' '}Standby calculado: {formatReportMinutes(calculatedMinutes)}.
              {onlyBreak ? ' O período corresponde apenas ao intervalo; ao confirmar, o standby ficará desmarcado.' : null}
            </Alert>
          ) : null}
          <div className="field-group">
            <label htmlFor={`${id}-duration`}>Tempo total das pausas</label>
            <Input id={`${id}-duration`} type="time" step={60} required value={duration} onChange={event => setEditedDuration(event.target.value)} />
          </div>
          {!onlyBreak ? (
            <StandbyResponsibilityQuestion
              value={responsibility}
              suggested={suggestion.responsibility}
              totalMinutes={totalMinutes}
              internalDuration={internalDuration}
              onChange={setResponsibility}
              onInternalDurationChange={setInternalDuration}
            />
          ) : null}
          <div className="field-group">
            <label htmlFor={`${id}-reason`}>Motivo sugerido</label>
            <Textarea id={`${id}-reason`} rows={4} required value={reason} onChange={event => setEditedReason(event.target.value)} />
          </div>
          <p className="standby-suggestion__note">As anotações originais serão preservadas. O standby será preenchido apenas ao aplicar a sugestão. Pausas por nossa conta ficam só para controle interno e não aparecem no RDO.</p>
        </div>
      )}
    </Modal>
  );
}
