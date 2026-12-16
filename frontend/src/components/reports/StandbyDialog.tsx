import { useId, useState } from 'react';
import { reviewedStandbyFields, withoutStandbyFields, type StandbyFields, type StandbyPause, type StandbyReportInput, type StandbySuggestion } from '../../utils/standbySuggestion';
import { pauseIntervals, pauseMinutes, pauseTime, registeredStandby, standbyTotals, type StandbyBreakQuestion } from '../../utils/standbyTotals';
import { formatReportMinutes, parseDurationToMinutes } from '../../utils/reportOvertime';
import { Modal } from '../ui/Modal';
import { Alert, Badge, Button, Input, Switch } from '../ui/ds';
import './standby.css';

/** 'skip' = segue sem mexer no standby; 'cancel' = volta ao relatório. */
export type StandbyReviewResult = StandbyFields | 'skip' | 'cancel';

function timeLabel(pause: StandbyPause) {
  if (pauseIntervals(pause).length) return `${pause.start} às ${pause.end}`;
  if (pause.fullDay) return 'Dia inteiro';
  if (pause.minutes !== null) return 'Duração citada';
  return pause.start ? `Desde ${pause.start}` : 'Sem horário';
}

function sourceLabel(pause: StandbyPause) {
  if (pauseMinutes(pause) === null) return null;
  if (pause.approximate) return 'Aproximado';
  if (!pauseIntervals(pause).length) return null;
  if (pause.endSource === 'shift') return 'Até o fim do turno';
  if (pause.endSource === 'deduced') return pause.startSource === 'deduced' ? 'Horário deduzido' : 'Fim deduzido';
  return pause.startSource === 'deduced' ? 'Início deduzido' : null;
}

function sourceReason(pause: StandbyPause) {
  if (pauseMinutes(pause) === null) return 'O texto não diz quando a parada acabou.';
  if (pause.approximate || !pauseIntervals(pause).length) return null;
  if (pause.endSource === 'shift') return 'O texto não traz retomada, então conta até a saída do turno.';
  if (pause.endSource === 'deduced') return 'O texto não diz quando retomou. O fim é o próximo horário citado.';
  return pause.startSource === 'deduced' ? 'O texto só diz até quando. O início é a entrada do turno.' : null;
}

function breakQuestion({ name, breakMinutes }: StandbyBreakQuestion) {
  return name === 'janta' ? `A janta (${pauseTime(breakMinutes)}) foi durante uma parada?` : `O intervalo (${pauseTime(breakMinutes)}) foi durante uma parada?`;
}

function PauseRow({ pause, counted, selectable, editing, missing, onCount, onEdit, onChange }: {
  pause: StandbyPause;
  counted: boolean;
  selectable: boolean;
  editing: boolean;
  missing: boolean;
  onCount: (value: boolean) => void;
  onEdit: (value: boolean) => void;
  onChange: (patch: Partial<StandbyPause>) => void;
}) {
  const id = useId();
  const minutes = pauseMinutes(pause);
  const byDuration = minutes !== null && !pauseIntervals(pause).length;
  const source = sourceLabel(pause);
  const reason = sourceReason(pause);
  return (
    <li className="standby-pause" data-standby-pause data-off={!counted || undefined}>
      <div className="standby-pause__row">
        <strong>{timeLabel(pause)}</strong>
        <span className="standby-pause__time">{minutes === null ? null : pauseTime(minutes)}</span>
        {selectable ? (
          <Switch hideLabel label={`Contar a parada: ${timeLabel(pause)}`} checked={counted} onChange={event => onCount(event.target.checked)} />
        ) : null}
      </div>
      <p className="standby-pause__text">{pause.text}</p>
      <div className="standby-pause__meta">
        <Badge tone={pause.responsibility === 'internal' ? 'warning' : 'neutral'}>{pause.responsibility === 'internal' ? 'Por nossa conta' : 'Cliente'}</Badge>
        {source ? <span>{source}</span> : null}
        <Button variant="link" size="sm" aria-expanded={editing} aria-controls={`${id}-edit`} onClick={() => onEdit(!editing)}>
          {editing ? 'Fechar' : minutes === null ? 'Informar horário' : 'Corrigir'}
        </Button>
      </div>
      {editing ? (
        <div className="standby-pause__edit" id={`${id}-edit`}>
          {reason ? <p>{reason}</p> : null}
          {byDuration ? (
            <div className="field-group">
              <label htmlFor={`${id}-duration`}>Duração (horas:minutos)</label>
              <Input id={`${id}-duration`} type="time" step={60} value={formatReportMinutes(minutes)}
                onChange={event => event.target.value && onChange({ minutes: parseDurationToMinutes(event.target.value), approximate: false })} />
            </div>
          ) : (
            <>
              <div className="field-group">
                <label htmlFor={`${id}-start`}>Início</label>
                <Input id={`${id}-start`} type="time" step={60} value={pause.start} invalid={missing && !pause.start}
                  onChange={event => onChange({ start: event.target.value, startSource: 'written', approximate: false })} />
              </div>
              <div className="field-group">
                <label htmlFor={`${id}-end`}>Fim</label>
                <Input id={`${id}-end`} type="time" step={60} value={pause.end} invalid={missing && !pause.end}
                  onChange={event => onChange({ end: event.target.value, endSource: 'written', approximate: false })} />
              </div>
            </>
          )}
          {missing ? <p role="alert">Informe início e fim, ou tire esta parada da conta.</p> : null}
          <Switch label="Problema no nosso equipamento ou acidente nosso" checked={pause.responsibility === 'internal'}
            onChange={event => onChange({ responsibility: event.target.checked ? 'internal' : 'client' })} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * Mostra as paradas encontradas nas anotações e pergunta se contam como pausa. Horário, responsabilidade, almoço e total
 * já vêm resolvidos; só a janta precisa de resposta.
 */
export function StandbyDialog({ suggestion, input, submitLabel, reviewer, onResolve }: {
  suggestion: StandbySuggestion;
  input: StandbyReportInput;
  /** Ação que espera a resposta ("enviar", "salvar"); null quando o diálogo foi aberto pelo aviso. */
  submitLabel: string | null;
  reviewer: boolean;
  onResolve: (result: StandbyReviewResult) => void;
}) {
  const id = useId();
  const [pauses, setPauses] = useState(suggestion.pauses);
  // Parada sem horário ao lado de outras com horário começa fora da conta; sozinha, já abre pedindo o horário.
  const [off, setOff] = useState<string[]>(() => {
    const untimed = suggestion.pauses.filter(pause => pauseMinutes(pause) === null).map(pause => pause.id);
    return untimed.length < suggestion.pauses.length ? untimed : [];
  });
  const [editing, setEditing] = useState<string[]>(() => suggestion.pauses
    .filter(pause => pauseMinutes(pause) === null && suggestion.pauses.every(item => pauseMinutes(item) === null)).map(pause => pause.id));
  const [answers, setAnswers] = useState<Partial<Record<StandbyBreakQuestion['id'], boolean>>>({});
  const [checked, setChecked] = useState(false);

  const counted = pauses.filter(pause => !off.includes(pause.id));
  const totals = standbyTotals(input, counted, answers);
  const missing = counted.filter(pause => pauseMinutes(pause) === null).map(pause => pause.id);
  // O relatório guarda o tempo em HH:MM: um dia ou mais não cabe e só pode ser horário errado.
  const tooLong = totals.totalMinutes >= 1440;
  const unanswered = totals.questions.filter(question => answers[question.id] === undefined);
  const current = registeredStandby(input);
  const suffix = submitLabel ? ` e ${submitLabel}` : '';
  // Sem standby cadastrado, o "não" do revisor fica gravado; o do colaborador só fecha a pergunta, e o revisor ainda vê.
  const notPause: StandbyReviewResult = !current && reviewer ? withoutStandbyFields(suggestion) : 'skip';

  const toggle = (list: string[], pauseId: string, value: boolean) => value ? [...new Set([...list, pauseId])] : list.filter(item => item !== pauseId);

  function confirm() {
    if (missing.length || unanswered.length || tooLong) {
      setChecked(true);
      setEditing(list => [...new Set([...list, ...missing])]);
      return;
    }
    onResolve(!counted.length && !current ? notPause : reviewedStandbyFields(suggestion, counted, totals));
  }

  if (suggestion.clears) {
    return (
      <Modal open title="Standby sem pausa nas anotações" appearance="design-system" size="sm" fullscreenOnMobile={false}
        backdropClassName="standby-backdrop" panelClassName="standby-dialog" onClose={() => onResolve('cancel')}
        footer={(
          <div className="standby-dialog__actions">
            <Button variant="secondary" onClick={() => onResolve('skip')}>Manter{suffix}</Button>
            <Button variant="primary" onClick={() => onResolve(withoutStandbyFields(suggestion))}>Remover{suffix}</Button>
          </div>
        )}
      >
        <p className="standby-dialog__lead">As anotações não citam mais pausa, mas o relatório continua com {current}.</p>
      </Modal>
    );
  }

  return (
    <Modal open title="Paradas nas anotações" appearance="design-system" size="sm" fullscreenOnMobile={false}
      backdropClassName="standby-backdrop" panelClassName="standby-dialog" onClose={() => onResolve('cancel')}
      footer={(
        <div className="standby-dialog__actions">
          <Button variant="secondary" onClick={() => onResolve(notPause)}>{current ? 'Manter como está' : 'Não foi pausa'}</Button>
          <Button variant="primary" onClick={confirm}>{counted.length ? 'Confirmar' : 'Seguir sem pausa'}{suffix}</Button>
        </div>
      )}
    >
      <div className="standby-dialog__content">
        <p className="standby-dialog__lead">{pauses.length > 1 ? 'Estas paradas contam como pausa?' : 'Esta parada conta como pausa?'}</p>
        {current ? <p className="standby-dialog__note">O relatório já tem {current}. Confirmar substitui.</p> : null}
        <ul className="standby-dialog__list">
          {pauses.map(pause => (
            <PauseRow key={pause.id} pause={pause} counted={!off.includes(pause.id)} selectable={pauses.length > 1}
              editing={editing.includes(pause.id)} missing={checked && missing.includes(pause.id)}
              onCount={value => {
                setOff(list => toggle(list, pause.id, !value));
                if (value && pauseMinutes(pause) === null) setEditing(list => toggle(list, pause.id, true));
              }}
              onEdit={value => setEditing(list => toggle(list, pause.id, value))}
              onChange={patch => setPauses(list => list.map(item => item.id === pause.id ? { ...item, ...patch } : item))} />
          ))}
        </ul>
        {totals.questions.map(question => {
          const answer = answers[question.id];
          return (
            <fieldset key={question.id} className="standby-question" data-invalid={checked && answer === undefined || undefined}>
              <legend>{breakQuestion(question)}</legend>
              <div className="standby-question__options">
                {[{ value: false, label: 'Não' }, { value: true, label: question.deductMinutes < question.breakMinutes ? `Sim, descontar ${pauseTime(question.deductMinutes)}` : 'Sim, descontar' }].map(option => (
                  <label key={option.label}>
                    <input type="radio" name={`${id}-${question.id}`} checked={answer === option.value}
                      onChange={() => setAnswers(list => ({ ...list, [question.id]: option.value }))} />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              {checked && answer === undefined ? <p role="alert">Responda para fechar o total.</p> : null}
            </fieldset>
          );
        })}
        {totals.exceedsShift || tooLong ? <Alert tone="warning">O total passa da jornada informada. Confira os horários.</Alert> : null}
        <dl className="standby-totals">
          {totals.lunchMinutes ? <div><dt>Almoço, 12h às 13h</dt><dd>−{pauseTime(totals.lunchMinutes)}</dd></div> : null}
          {totals.questions.filter(question => answers[question.id]).map(question => (
            <div key={question.id}><dt>{question.name === 'janta' ? 'Janta' : 'Intervalo'}</dt><dd>−{pauseTime(question.deductMinutes)}</dd></div>
          ))}
          {suggestion.statedMinutes ? <div><dt>Total citado no texto</dt><dd>{pauseTime(suggestion.statedMinutes)}</dd></div> : null}
          {totals.internalMinutes ? <div><dt>Por nossa conta, fora do RDO</dt><dd>{pauseTime(totals.internalMinutes)}</dd></div> : null}
          <div className="standby-totals__sum"><dt>Standby no RDO</dt><dd>{totals.clientMinutes ? pauseTime(totals.clientMinutes) : 'Nenhum'}</dd></div>
        </dl>
      </div>
    </Modal>
  );
}
