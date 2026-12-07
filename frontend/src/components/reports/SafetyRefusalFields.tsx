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

const QUESTION = 'Algum serviço deixou de ser feito por segurança?';

interface SafetyRefusalFieldsProps {
  value: SafetyRefusalForm;
  collaborators: { id: string; name: string }[];
  // Equipe do relatório (diurna + noturna, se houver): só quem está nela pode constar como quem recusou.
  teamIds: string[];
  invalidTarget?: string | null;
  disabled?: boolean;
  /**
   * 'legacy' acompanha as condições especiais da edição do relatório (ManualReportOperationalFields), que ainda usam
   * a alternância, os rótulos e os selects antigos; 'design-system' acompanha o formulário novo.
   */
  appearance?: 'design-system' | 'legacy';
  onChange: (next: SafetyRefusalForm) => void;
}

export function SafetyRefusalFields({ value, collaborators, teamIds: teamIdList, invalidTarget = null, disabled = false, appearance = 'design-system', onChange }: SafetyRefusalFieldsProps) {
  const legacy = appearance === 'legacy';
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

    const serviceId = `rdo-refusal-${item.id}-service`;
    const nameId = `rdo-refusal-${item.id}-name`;
    const reasonId = `rdo-refusal-${item.id}-reason`;
    const subtitle = legacy ? 'section-title manual-operational-subtitle' : 'section-title';
    const serviceOptions = (
      <>
        <option value="">Selecione o serviço...</option>
        {SAFETY_REFUSAL_SERVICE_TYPES.map(type => <option key={type} value={type}>{SAFETY_REFUSAL_SERVICE_LABELS[type]}</option>)}
      </>
    );
    const memberOptions = (
      <>
        <option value="">Adicionar...</option>
        {available.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </>
    );
    const addLabel = `Adicionar quem recusou (recusa ${position})`;
    const reasonHint = 'Qual risco foi identificado, quem foi avisado e o que ficou combinado.';
    const reasonPlaceholder = 'Ex.: linha sem bloqueio confirmado; a PT não foi liberada e o serviço foi reprogramado.';
    const adequar = <AdequarAnotacaoButton valor={item.reason} campo="Relato da recusa de serviço por segurança" disabled={disabled} onAplicar={texto => update(item.id, { reason: texto })} />;

    return (
      <section className="safety-refusal-item" key={item.id} aria-label={`Recusa ${position}`}>
        <div className="safety-refusal-item__header">
          <span className={subtitle}>Recusa {position}</span>
          {value.items.length > 1 && !disabled ? <RemoveIconButton label={`Remover recusa ${position}`} onClick={() => remove(item.id)} /> : null}
        </div>
        {legacy ? (
          <div className={fieldClass('serviceType')} data-invalid-target={target('serviceType')}>
            <label htmlFor={serviceId}>Serviço não realizado</label>
            <select id={serviceId} value={item.serviceType} aria-invalid={invalid('serviceType') || undefined} disabled={disabled}
              onChange={event => update(item.id, { serviceType: event.target.value })}>
              {serviceOptions}
            </select>
          </div>
        ) : (
          <Field id={serviceId} className={fieldClass('serviceType')} label="Serviço não realizado" required optionalText={null} data-invalid-target={target('serviceType')}>
            <Select value={item.serviceType} invalid={invalid('serviceType')} disabled={disabled} onChange={event => update(item.id, { serviceType: event.target.value })}>
              {serviceOptions}
            </Select>
          </Field>
        )}
        {item.serviceType === 'outro' ? (legacy ? (
          <div className={fieldClass('serviceName')} data-invalid-target={target('serviceName')}>
            <label htmlFor={`${nameId}-control`}>Qual serviço?</label>
            <input id={`${nameId}-control`} value={item.serviceName} maxLength={SAFETY_REFUSAL_LIMITS.serviceName} aria-invalid={invalid('serviceName') || undefined} disabled={disabled}
              placeholder="Ex.: içamento da bomba, trabalho em altura..." onChange={event => update(item.id, { serviceName: event.target.value })} />
          </div>
        ) : (
          <Field id={nameId} className={fieldClass('serviceName')} label="Qual serviço?" required optionalText={null} data-invalid-target={target('serviceName')}>
            <Input id={`${nameId}-control`} value={item.serviceName} maxLength={SAFETY_REFUSAL_LIMITS.serviceName} invalid={invalid('serviceName')} disabled={disabled}
              placeholder="Ex.: içamento da bomba, trabalho em altura..." onChange={event => update(item.id, { serviceName: event.target.value })} />
          </Field>
        )) : null}
        <div className="safety-refusal-item__people">
          <div className={subtitle}>Quem recusou{legacy ? null : <> <span style={{ color: 'var(--rd)' }}>*</span></>}</div>
          <div className={`colab-list ${invalid('collaborators') ? 'field-invalid-panel' : ''}`} data-invalid-target={target('collaborators')}>
            {item.collaborators.length ? item.collaborators.map(collaborator => {
              const outsideTeam = !teamIds.has(collaborator.id);
              const name = collaborator.name || collaborator.id;
              const label = outsideTeam ? `${name} (fora da equipe)` : name;
              const removePerson = () => update(item.id, { collaborators: item.collaborators.filter(candidate => candidate.id !== collaborator.id) });
              return legacy ? (
                <span key={collaborator.id} className={`colab-tag report-collaborator-tag ${outsideTeam ? 'safety-refusal-person--outside' : ''}`}>
                  <span>{label}</span>
                  {disabled ? null : (
                    <button className="colab-tag__remove" type="button" onClick={removePerson} aria-label={`Remover ${name}`} title="Remover">×</button>
                  )}
                </span>
              ) : (
                <Badge key={collaborator.id} className="rdo-person-badge" tone={outsideTeam ? 'danger' : 'brand'}
                  onRemove={disabled ? undefined : removePerson} removeLabel={`Remover ${name}`}>
                  {label}
                </Badge>
              );
            }) : <div className="colab-empty">{team.length ? 'Ninguém adicionado.' : 'Adicione primeiro a equipe do relatório.'}</div>}
          </div>
          <div className="cadd">
            {legacy ? (
              <select value="" aria-label={addLabel} disabled={disabled || !available.length} onChange={event => addCollaborator(item, event.target.value)}>
                {memberOptions}
              </select>
            ) : (
              <Select value="" aria-label={addLabel} disabled={disabled || !available.length} onChange={event => addCollaborator(item, event.target.value)}>
                {memberOptions}
              </Select>
            )}
          </div>
        </div>
        {legacy ? (
          <div className={fieldClass('reason')} data-invalid-target={target('reason')}>
            <label htmlFor={reasonId}>O que ocorreu</label>
            <textarea id={reasonId} rows={4} value={item.reason} maxLength={SAFETY_REFUSAL_LIMITS.reason} aria-invalid={invalid('reason') || undefined} disabled={disabled}
              placeholder={reasonPlaceholder} onChange={event => update(item.id, { reason: event.target.value })} />
            {adequar}
            <span className="placeholder-copy rdo-edit-field-hint">{reasonHint}</span>
          </div>
        ) : (
          <Field id={reasonId} className={fieldClass('reason')} label="O que ocorreu" required optionalText={null} data-invalid-target={target('reason')}
            helperText={reasonHint}>
            <Textarea rows={4} value={item.reason} maxLength={SAFETY_REFUSAL_LIMITS.reason} invalid={invalid('reason')} disabled={disabled}
              placeholder={reasonPlaceholder} onChange={event => update(item.id, { reason: event.target.value })} />
            {adequar}
          </Field>
        )}
      </section>
    );
  }

  return (
    <>
      {legacy ? (
        <div className="tog-row">
          <span className="tog-lbl">{QUESTION} <small>(direito de recusa por risco à segurança; aparece no RDO)</small></span>
          <label className="tog">
            <input type="checkbox" aria-label={QUESTION} checked={value.enabled} disabled={disabled} onChange={event => toggle(event.target.checked)} />
            <span className="tog-sl" />
          </label>
        </div>
      ) : (
        <div className="rdo-condition-switch">
          <Switch
            label={QUESTION}
            description="Recusa de serviço por risco à segurança (direito de recusa). Aparece no RDO."
            checked={value.enabled}
            disabled={disabled}
            onChange={event => toggle(event.target.checked)}
          />
        </div>
      )}
      {value.enabled ? (
        <div className={`collapse-section safety-refusal-list ${legacy ? 'safety-refusal-list--legacy' : ''}`} data-invalid-target="header:safetyRefusal">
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
