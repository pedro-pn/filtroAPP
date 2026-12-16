import { useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { StandbyFields, StandbySuggestion } from '../../utils/standbySuggestion';
import { standbySuggestionWithoutTime } from '../../utils/standbySuggestion';
import { pauseIntervals, pauseMinutes, pauseTime, registeredStandby } from '../../utils/standbyTotals';
import { Alert, Button, IconButton, Input } from '../ui/ds';
import { DS_ICONS } from '../ui/ds/icons';
import './standby.css';

export type StandbyOutcome = { kind: 'registered'; minutes: number } | { kind: 'dismissed' };

function suggestionTitle(suggestion: StandbySuggestion, totalMinutes: number) {
  if (suggestion.clears) return 'As anotações não citam mais pausa';
  const count = suggestion.pauses.length;
  if (standbySuggestionWithoutTime(suggestion)) return count > 1 ? `${count} paradas sem horário` : 'De que horas a que horas foi a parada?';
  return `${count > 1 ? `${count} paradas` : 'Parada'}: ${pauseTime(totalMinutes)}`;
}

function pausesSummary(suggestion: StandbySuggestion) {
  const parts = suggestion.pauses.map(pause => pauseIntervals(pause).length ? `${pause.start} às ${pause.end}`
    : pause.fullDay ? 'dia inteiro'
    : pauseMinutes(pause) === null ? 'uma sem horário' : pauseTime(pauseMinutes(pause)!));
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}` : parts[0];
  return `${text.charAt(0).toLocaleUpperCase('pt-BR')}${text.slice(1)}`;
}

function TimeForm({ start, disabled, onUse, onDismiss }: { start: string; disabled: boolean; onUse: (start: string, end: string) => void; onDismiss: () => void }) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState('');
  return (
    <>
      <div className="standby-notice__times">
        <div className="field-group">
          <label htmlFor="rdo-standby-pause-start">Início da parada</label>
          <Input id="rdo-standby-pause-start" type="time" step={60} value={from} disabled={disabled} onChange={event => setFrom(event.target.value)} />
        </div>
        <div className="field-group">
          <label htmlFor="rdo-standby-pause-end">Fim da parada</label>
          <Input id="rdo-standby-pause-end" type="time" step={60} value={to} disabled={disabled} onChange={event => setTo(event.target.value)} />
        </div>
      </div>
      <div className="standby-notice__actions">
        <Button size="sm" disabled={disabled || !from || !to || from === to} onClick={() => onUse(from, to)}>Usar horário</Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onDismiss}>Não foi pausa</Button>
      </div>
    </>
  );
}

function SuggestionAlert({ suggestion, totalMinutes, registered, disabled, onOpen, onDismiss, onClear, onUseTime }: {
  suggestion: StandbySuggestion;
  totalMinutes: number;
  registered: string;
  disabled: boolean;
  onOpen: () => void;
  onDismiss: () => void;
  onClear: () => void;
  onUseTime: (start: string, end: string) => void;
}) {
  const untimed = standbySuggestionWithoutTime(suggestion);
  const single = untimed && suggestion.pauses.length === 1 ? suggestion.pauses[0] : null;
  return (
    <Alert tone="warning" role="status" className="standby-suggestion" title={suggestionTitle(suggestion, totalMinutes)}>
      {suggestion.clears ? <p>O relatório continua com {registered}.</p>
        : single ? <p>“{single.text}”</p>
        : untimed ? null : <p>{pausesSummary(suggestion)}</p>}
      {suggestion.stale && !suggestion.clears && registered ? <p>As anotações mudaram. O relatório tem {registered}.</p> : null}
      {single ? <TimeForm key={suggestion.key} start={single.start} disabled={disabled} onUse={onUseTime} onDismiss={onDismiss} />
        : suggestion.clears ? (
          <div className="standby-notice__actions">
            <Button size="sm" disabled={disabled} onClick={onClear}>Remover</Button>
            <Button size="sm" variant="ghost" disabled={disabled} onClick={onDismiss}>Manter</Button>
          </div>
        ) : (
          <div className="standby-notice__actions">
            <Button size="sm" disabled={disabled} onClick={onOpen}>{untimed ? 'Informar horários' : 'Conferir'}</Button>
          </div>
        )}
    </Alert>
  );
}

/** Aviso logo abaixo de Atividades do dia, assim que a pausa é identificada. */
export function StandbyNotice({ suggestion, totalMinutes, existing, analyzing, outcome, disabled, noticeRef, onOpen, onDismiss, onClear, onUseTime, onReopen }: {
  suggestion: StandbySuggestion | null;
  totalMinutes: number;
  existing: StandbyFields;
  analyzing: boolean;
  outcome: StandbyOutcome | null;
  disabled: boolean;
  noticeRef: Ref<HTMLDivElement>;
  onOpen: () => void;
  onDismiss: () => void;
  onClear: () => void;
  onUseTime: (start: string, end: string) => void;
  onReopen: () => void;
}) {
  return (
    <div className="standby-notice" aria-live="polite" ref={noticeRef}>
      {suggestion ? (
        <SuggestionAlert suggestion={suggestion} totalMinutes={totalMinutes} registered={registeredStandby(existing)} disabled={disabled}
          onOpen={onOpen} onDismiss={onDismiss} onClear={onClear} onUseTime={onUseTime} />
      ) : analyzing ? <p className="standby-notice__status">Conferindo pausas…</p>
        : outcome?.kind === 'registered' ? (
          <Alert tone="success" className="standby-registered">
            <strong>Pausa registrada: {pauseTime(outcome.minutes)}</strong>
            <Button variant="link" size="sm" disabled={disabled} onClick={onReopen}>Alterar</Button>
          </Alert>
        ) : outcome ? (
          <p className="standby-notice__status">Marcado como sem pausa. <Button variant="link" size="sm" disabled={disabled} onClick={onReopen}>Desfazer</Button></p>
        ) : null}
    </div>
  );
}

/** Balão para quando o aviso está fora da tela (ou em outra etapa do formulário). */
export function StandbyBalloon({ suggestion, totalMinutes, onOpen, onClose }: {
  suggestion: StandbySuggestion;
  totalMinutes: number;
  onOpen: () => void;
  onClose: () => void;
}) {
  const text = suggestion.clears ? 'As anotações não citam mais pausa'
    : standbySuggestionWithoutTime(suggestion) ? 'Parada sem horário nas anotações'
    : `Parada nas anotações: ${pauseTime(totalMinutes)}`;
  return createPortal(
    <div className="fv-ds standby-balloon" data-fv-ds="" role="status">
      <span>{text}</span>
      <Button size="sm" onClick={onOpen}>Ver</Button>
      <IconButton icon={DS_ICONS.close} label="Fechar aviso de parada" size="sm" onClick={onClose} />
    </div>,
    document.body
  );
}
