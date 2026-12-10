import { Switch } from '../ui/ds';

// "Somente turno noturno?": a equipe trabalhou só à noite. Os horários e a equipe principais do RDO passam a ser
// do turno noturno (regra em shared/modules/rdo-night-only.js). Usado no RDO novo e na edição.
export function RdoNightOnlySwitch({
  checked,
  onChange,
  disabled,
  className,
  id
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <div className={className}>
      <Switch
        id={id}
        label="Somente turno noturno?"
        description="Marque quando a equipe trabalhou só à noite: os horários acima e a equipe passam a ser do turno noturno."
        checked={checked}
        disabled={disabled}
        onChange={event => onChange(event.target.checked)}
      />
    </div>
  );
}
