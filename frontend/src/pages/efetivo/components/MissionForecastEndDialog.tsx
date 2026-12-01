import { useEffect, useState, type FormEvent } from 'react';

import { Alert, Button, Field, Input } from '../../../components/ui/ds';
import { Modal } from '../../../components/ui/Modal';
import { displayDateOnly } from '../../../utils/calendarGrid';
import { forecastEndConflictMessage, minimumForecastEnd, type ForecastEndConflict } from '../../../utils/missionForecastEnd';

export type { ForecastEndConflict };

export function MissionForecastEndDialog({ conflict, saving, error, onCancel, onConfirm }: {
  conflict: ForecastEndConflict | null;
  saving: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (executionEndDate: string) => void;
}) {
  const [date, setDate] = useState('');
  useEffect(() => { if (conflict) setDate(''); }, [conflict]);
  if (!conflict) return null;
  const minDate = minimumForecastEnd(conflict);
  const valid = Boolean(date) && date >= minDate;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) onConfirm(date);
  }

  return (
    <Modal
      open
      onClose={onCancel}
      closeOnEscape={!saving}
      showCloseButton={!saving}
      appearance="design-system"
      title="Atualizar previsão de término"
      size="sm"
      fullscreenOnMobile={false}
      panelClassName="efetivo-dialog"
      ariaDescribedBy="mission-forecast-end-description"
      footer={<>
        <Button variant="secondary" disabled={saving} onClick={onCancel}>Cancelar</Button>
        <Button variant="primary" type="submit" form="mission-forecast-end-form" loading={saving} disabled={!valid}>Atualizar e alocar</Button>
      </>}
    >
      <form id="mission-forecast-end-form" className="efetivo-dialog-form" onSubmit={submit}>
        <Alert tone="warning" title="Previsão de término desatualizada">{forecastEndConflictMessage(conflict)}</Alert>
        <p className="efetivo-dialog-description" id="mission-forecast-end-description">
          Para seguir com a alocação, informe a nova previsão de término. Ela vale para o fluxo do projeto e para a programação da equipe; os ciclos e a desmobilização efetiva não mudam.
        </p>
        <Field id="mission-forecast-end-date" label="Nova previsão de término" required helperText={`A partir de ${displayDateOnly(minDate)}.`}>
          <Input type="date" min={minDate} value={date} disabled={saving} onChange={event => setDate(event.target.value)} />
        </Field>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </Modal>
  );
}
