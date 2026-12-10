import { rdoMainShiftLabels } from '../../../../shared/modules/rdo-night-only.js';
import type { RdoStoreState } from '../../store/rdoStore';
import { Card, Input } from '../ui/ds';
import { RdoNightOnlySwitch } from './RdoNightOnlySwitch';

interface NewReportScheduleCardProps {
  arrivalTime: string;
  departureTime: string;
  lunchBreak: string;
  somenteNoturno: boolean;
  invalidTarget: string | null;
  fieldState: (target: string) => string;
  setHeaderField: RdoStoreState['setHeaderField'];
}

const requiredMark = <span style={{ color: 'var(--rd)' }}>*</span>;

// Card "Horários" do RDO novo. Com "Somente turno noturno?", o intervalo vira de janta.
export function NewReportScheduleCard({
  arrivalTime,
  departureTime,
  lunchBreak,
  somenteNoturno,
  invalidTarget,
  fieldState,
  setHeaderField
}: NewReportScheduleCardProps) {
  return (
    <Card className="rdo-form-card rdo-form-card--schedule" title="Horários">
      <div className="fg-r2">
        <div className={fieldState('header:arrivalTime')} data-invalid-target="header:arrivalTime">
          <label htmlFor="rdo-arrival">Chegada {requiredMark}</label>
          <Input
            id="rdo-arrival"
            type="time"
            value={arrivalTime}
            invalid={invalidTarget === 'header:arrivalTime'}
            onChange={event => setHeaderField('arrivalTime', event.target.value)}
            required
          />
        </div>
        <div className={fieldState('header:departureTime')} data-invalid-target="header:departureTime">
          <label htmlFor="rdo-departure">Saída {requiredMark}</label>
          <Input
            id="rdo-departure"
            type="time"
            value={departureTime}
            invalid={invalidTarget === 'header:departureTime'}
            onChange={event => setHeaderField('departureTime', event.target.value)}
            required
          />
        </div>
      </div>
      <div className={fieldState('header:lunchBreak')} data-invalid-target="header:lunchBreak">
        <label htmlFor="rdo-lunch">{rdoMainShiftLabels(somenteNoturno).breakLabel} {requiredMark}</label>
        <Input
          id="rdo-lunch"
          type="time"
          step={1}
          value={lunchBreak}
          invalid={invalidTarget === 'header:lunchBreak'}
          onChange={event => setHeaderField('lunchBreak', event.target.value)}
          required
        />
      </div>
      <RdoNightOnlySwitch
        id="rdo-night-only"
        className="rdo-schedule-night-only"
        checked={somenteNoturno}
        onChange={checked => setHeaderField('somenteNoturno', checked)}
      />
    </Card>
  );
}
