import { SAFETY_REFUSAL_LIMITS, SAFETY_REFUSAL_SERVICE_LABELS, SAFETY_REFUSAL_SERVICE_TYPES } from '../../../../shared/modules/rdo-safety-refusal.js';
import {
  newSafetyRefusalItem,
  safetyRefusalTargetId,
  type SafetyRefusalDraftItem,
  type SafetyRefusalForm
} from '../../utils/safetyRefusal';
import { AdequarAnotacaoButton } from '../anotacoes/AdequarAnotacaoButton';
import { RemoveIconButton } from '../ui/RemoveIconButton';
import { Badge, Button, Field, Input, Select, Switch, Textarea } from '../ui/ds';
import './SafetyRefusalFields.css';

interface SafetyRefusalFieldsProps {
  value: SafetyRefusalForm;
  collaborators: { id: string; name: string }[];
  // Equipe do relatório (diurna + noturna, se houver): só quem está nela pode constar como quem recusou.
  teamIds: string[];
  invalidTarget?: string | null;
  disabled?: boolean;
  onChange: (next: SafetyRefusalForm) => void;
}

export function SafetyRefusalFields({ value, collaborators, teamIds: teamIdList, invalidTarget = null, disabled = false, onChange }: SafetyRefusalFieldsProps) {
  const teamIds = new Set(teamIdList);
  const team = collaborators.filter(item => teamIds.has(item.id));

  function toggle(enabled: boolean) {
    onChange({ enabled, items: enabled && !value.items.length ? [newSafetyRefusalItem()] : value.items });
  }

  function update(id: string, patch: Partial<SafetyRefusalDraftItem>) {
    onChange({ ...value, items: value.items.map(item => (item.id === id ? { ...item, ...patch } : item)) });
  }

  function remove(id: string) {
    const items = value.items.filter(item => item.id !== id);
    onChange({ enabled: items.length > 0, items });
  }

  function addCollaborator(item: SafetyRefusalDraftItem, id: string) {
    const member = team.find(candidate => candidate.id === id);
    if (!member || item.collaborators.some(collaborator => collaborator.id === id)) return;
    update(item.id, { collaborators: [...item.collaborators, { id: member.id, name: member.name }] });
  }

  function renderItem(item: SafetyRefusalDraftItem, index: number) {
    const target = (field: string) => safetyRefusalTargetId(item.id, field);
    const invalid = (field: string) => invalidTarget === target(field);
    const fieldClass = (field: string) => (invalid(field) ? 'field-group field-invalid' : 'field-group');
    const available = team.filter(member => !item.collaborators.some(collaborator => collaborator.id === member.id));
    const position = index + 1;

    return (
      <section className="safety-refusal-item" key={item.id} aria-label={`Recusa ${position}`}>
        <div className="safety-refusal-item__header">
          <span className="section-title">Recusa {position}</span>
          {value.items.length > 1 && !disabled ? <RemoveIconButton label={`Remover recusa ${position}`} onClick={() => remove(item.id)} /> : null}
        </div>
        <Field id={`rdo-refusal-${item.id}-service`} className={fieldClass('serviceType')} label="Serviço não realizado" required optionalText={null} data-invalid-target={target('serviceType')}>
          <Select value={item.serviceType} invalid={invalid('serviceType')} disabled={disabled} onChange={event => update(item.id, { serviceType: event.target.value })}>
            <option value="">Selecione o serviço...</option>
            {SAFETY_REFUSAL_SERVICE_TYPES.map(type => <option key={type} value={type}>{SAFETY_REFUSAL_SERVICE_LABELS[type]}</option>)}
          </Select>
        </Field>
        {item.serviceType === 'outro' ? (
          <Field id={`rdo-refusal-${item.id}-name`} className={fieldClass('serviceName')} label="Qual serviço?" required optionalText={null} data-invalid-target={target('serviceName')}>
            <Input id={`rdo-refusal-${item.id}-name-control`} value={item.serviceName} maxLength={SAFETY_REFUSAL_LIMITS.serviceName} invalid={invalid('serviceName')} disabled={disabled}
              placeholder="Ex.: içamento da bomba, trabalho em altura..." onChange={event => update(item.id, { serviceName: event.target.value })} />
          </Field>
        ) : null}
        <div>
          <div className="section-title">Quem recusou <span style={{ color: 'var(--rd)' }}>*</span></div>
          <div className={`colab-list ${invalid('collaborators') ? 'field-invalid-panel' : ''}`} data-invalid-target={target('collaborators')}>
            {item.collaborators.length ? item.collaborators.map(collaborator => {
              const outsideTeam = !teamIds.has(collaborator.id);
              return (
                <Badge key={collaborator.id} className="rdo-person-badge" tone={outsideTeam ? 'danger' : 'brand'}
                  onRemove={disabled ? undefined : () => update(item.id, { collaborators: item.collaborators.filter(candidate => candidate.id !== collaborator.id) })}
                  removeLabel={`Remover ${collaborator.name || collaborator.id}`}>
                  {outsideTeam ? `${collaborator.name || collaborator.id} (fora da equipe)` : collaborator.name || collaborator.id}
                </Badge>
              );
            }) : <div className="colab-empty">{team.length ? 'Ninguém adicionado.' : 'Adicione primeiro a equipe do relatório.'}</div>}
          </div>
          <div className="cadd">
            <Select value="" aria-label={`Adicionar quem recusou (recusa ${position})`} disabled={disabled || !available.length}
              onChange={event => addCollaborator(item, event.target.value)}>
              <option value="">Adicionar...</option>
              {available.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
            </Select>
          </div>
        </div>
        <Field id={`rdo-refusal-${item.id}-reason`} className={fieldClass('reason')} label="O que ocorreu" required optionalText={null} data-invalid-target={target('reason')}
          helperText="Qual risco foi identificado, quem foi avisado e o que ficou combinado.">
          <Textarea rows={4} value={item.reason} maxLength={SAFETY_REFUSAL_LIMITS.reason} invalid={invalid('reason')} disabled={disabled}
            placeholder="Ex.: linha sem bloqueio confirmado; a PT não foi liberada e o serviço foi reprogramado." onChange={event => update(item.id, { reason: event.target.value })} />
          <AdequarAnotacaoButton valor={item.reason} campo="Relato da recusa de serviço por segurança" disabled={disabled} onAplicar={texto => update(item.id, { reason: texto })} />
        </Field>
      </section>
    );
  }

  return (
    <>
      <div className="rdo-condition-switch">
        <Switch
          label="Algum serviço deixou de ser feito por segurança?"
          description="Recusa de serviço por risco à segurança (direito de recusa). Aparece no RDO."
          checked={value.enabled}
          disabled={disabled}
          onChange={event => toggle(event.target.checked)}
        />
      </div>
      {value.enabled ? (
        <div className="collapse-section safety-refusal-list" data-invalid-target="header:safetyRefusal">
          {value.items.map(renderItem)}
          {!disabled && value.items.length < SAFETY_REFUSAL_LIMITS.items ? (
            <div>
              <Button size="sm" variant="secondary" type="button" onClick={() => onChange({ ...value, items: [...value.items, newSafetyRefusalItem()] })}>
                + Adicionar outra recusa
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
