import { useId, useState, type ReactNode } from 'react';

import { AdequarAnotacaoButton } from '../anotacoes/AdequarAnotacaoButton';
import { RemoveIconButton } from '../ui/RemoveIconButton';
import { Switch } from '../ui/ds';
import { RdoNightOnlySwitch } from './RdoNightOnlySwitch';
import './ReportCollaboratorTags.css';
import type { CollaboratorIdentity } from '../../types/domain';

export interface DdsThemeSnapshot {
  id: string;
  name: string;
  // Tema digitado fora da lista oficial; fica pendente de validação do gestor na revisão do RDO.
  custom?: boolean;
}

export interface ManualReportOperationalFieldsValue {
  arrivalTime: string;
  departureTime: string;
  lunchBreak: string;
  // Somente turno noturno (só na edição de RDO): os horários e a equipe acima são do turno noturno.
  somenteNoturno?: boolean;
  collaboratorIds: string[];
  noturno: boolean;
  noturnoStart: string;
  noturnoEnd: string;
  noturnoInterval: string;
  noturnoCollaboratorIds: string[];
  standby: boolean;
  standbyDuration: string;
  standbyMotivo: string;
  // Pausa por nossa conta (uso interno, não vai ao RDO). Opcional: o upload manual não usa.
  internalStandby?: boolean;
  internalStandbyDuration?: string;
  internalStandbyMotivo?: string;
  ddsDay: boolean;
  ddsDayStart: string;
  ddsDayEnd: string;
  ddsDayThemes: DdsThemeSnapshot[];
  ddsNight: boolean;
  ddsNightStart: string;
  ddsNightEnd: string;
  ddsNightThemes: DdsThemeSnapshot[];
}

interface ManualReportOperationalFieldsProps {
  value: ManualReportOperationalFieldsValue;
  collaborators: CollaboratorIdentity[];
  ddsThemes?: DdsThemeSnapshot[];
  disabled?: boolean;
  defaultOpen?: boolean;
  embedded?: boolean;
  showTimes?: boolean;
  showNightShift?: boolean;
  /** Pergunta "Somente turno noturno?" no fim dos horários (edição de RDO). */
  showNightOnly?: boolean;
  showStandby?: boolean;
  showInternalStandby?: boolean;
  showDds?: boolean;
  includeInactiveCollaborators?: boolean;
  // Aviso exibido logo abaixo do bloco de DDS diurno (ex.: temas fora da lista aguardando validação).
  ddsAlert?: ReactNode;
  /** Perguntas extras ao fim das condições especiais (ex.: recusa de serviço por segurança), no mesmo bloco. */
  specialConditionsExtra?: ReactNode;
  summaryLabel?: string;
  teamLabel?: string;
  onChange: (patch: Partial<ManualReportOperationalFieldsValue>) => void;
}

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function collaboratorLabel(collaborator: CollaboratorIdentity) {
  const label = [collaborator.name, collaborator.role].filter(Boolean).join(' - ');
  return collaborator.isActive === false ? `${label} (inativo)` : label;
}

function collaboratorName(collaborators: CollaboratorIdentity[], id: string) {
  const collaborator = collaborators.find(item => item.id === id);
  if (!collaborator) return id;
  return collaboratorLabel(collaborator);
}

export function ManualReportOperationalFields({
  value,
  collaborators,
  ddsThemes = [],
  disabled = false,
  embedded = false,
  showTimes = true,
  showNightShift = false,
  showNightOnly = false,
  showStandby = false,
  showInternalStandby = false,
  showDds = false,
  includeInactiveCollaborators = false,
  ddsAlert = null,
  specialConditionsExtra = null,
  summaryLabel = 'Dados operacionais (opcional)',
  teamLabel,
  onChange
}: ManualReportOperationalFieldsProps) {
  const idPrefix = useId();
  const nightOnly = showNightOnly && Boolean(value.somenteNoturno);
  const resolvedTeamLabel = teamLabel ?? (nightOnly ? 'Equipe noturna' : 'Equipe diurna');
  const fieldId = (key: string) => `${idPrefix}-${key}`;
  const [customThemeInputs, setCustomThemeInputs] = useState<Record<string, string>>({});

  function renderSelected(ids: string[], field: 'collaboratorIds' | 'noturnoCollaboratorIds') {
    if (!ids.length) return <div className="colab-empty">Nenhum colaborador adicionado.</div>;

    return ids.map(id => (
      <span className="colab-tag report-collaborator-tag" key={`${field}-${id}`}>
        <span>{collaboratorName(collaborators, id)}</span>
        <button
          className="colab-tag__remove"
          type="button"
          disabled={disabled}
          onClick={() => onChange({ [field]: ids.filter(item => item !== id) })}
          aria-label={`Remover colaborador ${collaboratorName(collaborators, id)}`}
          title="Remover"
        >
          ×
        </button>
      </span>
    ));
  }

  function renderPicker(
    ids: string[],
    field: 'collaboratorIds' | 'noturnoCollaboratorIds'
  ) {
    return (
      <>
        <div className="colab-list">
          {renderSelected(ids, field)}
        </div>
        <div className="cadd">
          <select
            value=""
            disabled={disabled}
            onChange={event => {
              const selectedId = event.target.value;
              if (!selectedId) return;
              onChange({ [field]: unique([...ids, selectedId]) });
            }}
          >
            <option value="">Adicionar...</option>
            {collaborators
              .filter(item => includeInactiveCollaborators || item.isActive !== false)
              .filter(item => !ids.includes(item.id))
              .map(item => (
                <option key={item.id} value={item.id}>
                  {collaboratorLabel(item)}
                </option>
              ))}
          </select>
        </div>
      </>
    );
  }

  function addCustomTheme(field: 'ddsDayThemes' | 'ddsNightThemes') {
    const selected = value[field];
    const name = (customThemeInputs[field] || '').trim();
    if (!name) return;
    setCustomThemeInputs(current => ({ ...current, [field]: '' }));
    if (selected.some(item => item.name.trim().toLowerCase() === name.toLowerCase())) return;
    // Se o texto digitado corresponde a um tema oficial, vincula a ele em vez de criar um avulso.
    const existing = ddsThemes.find(item => item.name.trim().toLowerCase() === name.toLowerCase());
    const theme: DdsThemeSnapshot = existing
      ? { id: existing.id, name: existing.name }
      : { id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, custom: true };
    onChange({ [field]: [...selected, theme] });
  }

  function renderThemePicker(field: 'ddsDayThemes' | 'ddsNightThemes') {
    const selected = value[field];
    return (
      <>
        <div className="colab-list">
          {selected.length ? (
            selected.map(theme => (
              <span className={`colab-tag ${theme.custom ? 'colab-tag-custom' : ''}`} key={`${field}-${theme.id}`}>
                <span>{theme.custom ? `${theme.name} (novo)` : theme.name}</span>
                <RemoveIconButton
                  disabled={disabled}
                  onClick={() => onChange({ [field]: selected.filter(item => item.id !== theme.id) })}
                  label={`Remover tema ${theme.name}`}
                />
              </span>
            ))
          ) : (
            <div className="colab-empty">Nenhum tema adicionado.</div>
          )}
        </div>
        <div className="cadd">
          <select
            value=""
            disabled={disabled}
            onChange={event => {
              const selectedId = event.target.value;
              if (!selectedId) return;
              const theme = ddsThemes.find(item => item.id === selectedId);
              if (!theme || selected.some(item => item.id === theme.id)) return;
              onChange({ [field]: [...selected, { id: theme.id, name: theme.name }] });
            }}
          >
            <option value="">Adicionar...</option>
            {ddsThemes
              .filter(item => !selected.some(theme => theme.id === item.id))
              .map(item => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
          </select>
        </div>
        <div className="cadd">
          <input
            value={customThemeInputs[field] || ''}
            disabled={disabled}
            aria-label="Tema fora da lista"
            placeholder="Tema fora da lista? Digite aqui..."
            onChange={event => setCustomThemeInputs(current => ({ ...current, [field]: event.target.value }))}
            onKeyDown={event => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              addCustomTheme(field);
            }}
          />
          <button
            className="cadd-btn"
            type="button"
            disabled={disabled || !(customThemeInputs[field] || '').trim()}
            onClick={() => addCustomTheme(field)}
          >
            + Add
          </button>
        </div>
      </>
    );
  }

  function renderDdsFields(shift: 'day' | 'night') {
    const enabled = shift === 'day' ? value.ddsDay : value.ddsNight;
    const startField = shift === 'day' ? 'ddsDayStart' : 'ddsNightStart';
    const endField = shift === 'day' ? 'ddsDayEnd' : 'ddsNightEnd';
    const enabledField = shift === 'day' ? 'ddsDay' : 'ddsNight';

    return (
      <>
        <div className="rdo-condition-switch">
          <Switch
            label={shift === 'day' ? 'Houve DDS?' : 'Houve DDS no turno noturno?'}
            checked={enabled}
            disabled={disabled}
            onChange={event => onChange({ [enabledField]: event.target.checked })}
          />
        </div>
        {enabled ? (
          <div className="collapse-section">
            <div className="fg-r2">
              <div className="field-group">
                <label htmlFor={fieldId(startField)}>Início</label>
                <input
                  id={fieldId(startField)}
                  type="time"
                  value={value[startField]}
                  disabled={disabled}
                  onChange={event => onChange({ [startField]: event.target.value })}
                />
              </div>
              <div className="field-group">
                <label htmlFor={fieldId(endField)}>Término</label>
                <input
                  id={fieldId(endField)}
                  type="time"
                  value={value[endField]}
                  disabled={disabled}
                  onChange={event => onChange({ [endField]: event.target.value })}
                />
              </div>
            </div>
            <div className="section-title manual-operational-subtitle">Temas abordados</div>
            {renderThemePicker(shift === 'day' ? 'ddsDayThemes' : 'ddsNightThemes')}
          </div>
        ) : null}
      </>
    );
  }

  const body = (
    <>
      {showTimes ? (
        <section className="manual-operational-section">
          <div className="section-title">Horários</div>
          <div className="fg-r2">
            <div className="field-group">
              <label htmlFor={fieldId('arrivalTime')}>Chegada</label>
              <input
                id={fieldId('arrivalTime')}
                type="time"
                value={value.arrivalTime}
                disabled={disabled}
                onChange={event => onChange({ arrivalTime: event.target.value })}
              />
            </div>
            <div className="field-group">
              <label htmlFor={fieldId('departureTime')}>Saída</label>
              <input
                id={fieldId('departureTime')}
                type="time"
                value={value.departureTime}
                disabled={disabled}
                onChange={event => onChange({ departureTime: event.target.value })}
              />
            </div>
          </div>
          <div className="field-group manual-operational-lunch">
            <label htmlFor={fieldId('lunchBreak')}>{nightOnly ? 'Intervalo de janta' : 'Intervalo de almoço'}</label>
            <input
              id={fieldId('lunchBreak')}
              type="time"
              step={1}
              value={value.lunchBreak}
              disabled={disabled}
              onChange={event => onChange({ lunchBreak: event.target.value })}
            />
          </div>
          {showNightOnly ? (
            // O turno principal já é o noturno: desliga o turno noturno extra (os campos dele ficam guardados).
            <RdoNightOnlySwitch className="manual-operational-night-only" checked={nightOnly} disabled={disabled}
              onChange={checked => onChange(checked ? { somenteNoturno: true, noturno: false } : { somenteNoturno: false })} />
          ) : null}
        </section>
      ) : null}

      <section className="manual-operational-section">
        <div className="section-title">{resolvedTeamLabel}</div>
        {renderPicker(value.collaboratorIds, 'collaboratorIds')}
      </section>

      {(showNightShift && !nightOnly) || showStandby || showInternalStandby || showDds ? (
        <section className="manual-operational-section">
          <div className="section-title">Condições especiais</div>

          {showDds ? renderDdsFields('day') : null}
          {showDds ? ddsAlert : null}

          {showStandby ? (
            <>
              <div className="rdo-condition-switch">
                <Switch
                  label="Houve standby?"
                  description="Pausa por conta do cliente (aguardando PT, APR, documentação, energia, frente de serviço...). Aparece no RDO."
                  checked={value.standby}
                  disabled={disabled}
                  onChange={event => onChange({ standby: event.target.checked })}
                />
              </div>
              {value.standby ? (
                <div className="collapse-section">
                  <div className="fg-r2">
                    <div className="field-group">
                      <label htmlFor={fieldId('standbyDuration')}>Tempo total</label>
                      <input
                        id={fieldId('standbyDuration')}
                        type="time"
                        step={1}
                        value={value.standbyDuration}
                        disabled={disabled}
                        onChange={event => onChange({ standbyDuration: event.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={fieldId('standbyMotivo')}>Motivo</label>
                      <input
                        id={fieldId('standbyMotivo')}
                        value={value.standbyMotivo}
                        disabled={disabled}
                        onChange={event => onChange({ standbyMotivo: event.target.value })}
                        placeholder="Motivo do stand-by"
                      />
                      <AdequarAnotacaoButton valor={value.standbyMotivo} campo="Motivo do standby" disabled={disabled} onAplicar={texto => onChange({ standbyMotivo: texto })} />
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {showInternalStandby ? (
            <>
              <div className="rdo-condition-switch">
                <Switch
                  label="Houve pausa por nossa conta?"
                  description="Falha em nosso equipamento, acidente, falta de recurso nosso... Uso interno: não aparece no RDO."
                  checked={Boolean(value.internalStandby)}
                  disabled={disabled}
                  onChange={event => onChange({ internalStandby: event.target.checked })}
                />
              </div>
              {value.internalStandby ? (
                <div className="collapse-section">
                  <div className="fg-r2">
                    <div className="field-group">
                      <label htmlFor={fieldId('internalStandbyDuration')}>Tempo total</label>
                      <input
                        id={fieldId('internalStandbyDuration')}
                        type="time"
                        step={60}
                        value={value.internalStandbyDuration || ''}
                        disabled={disabled}
                        onChange={event => onChange({ internalStandbyDuration: event.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={fieldId('internalStandbyMotivo')}>Motivo</label>
                      <input
                        id={fieldId('internalStandbyMotivo')}
                        value={value.internalStandbyMotivo || ''}
                        disabled={disabled}
                        onChange={event => onChange({ internalStandbyMotivo: event.target.value })}
                        placeholder="Ex.: falha na bomba, acidente..."
                      />
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {showNightShift && !nightOnly ? (
            <>
              <div className="rdo-condition-switch">
                <Switch
                  label="Houve turno noturno?"
                  checked={value.noturno}
                  disabled={disabled}
                  onChange={event => onChange({ noturno: event.target.checked })}
                />
              </div>
              {value.noturno ? (
                <div className="collapse-section noturno-section">
                  <div className="fg-r2 night-time-grid">
                    <div className="field-group">
                      <label htmlFor={fieldId('noturnoStart')}>Início</label>
                      <input
                        id={fieldId('noturnoStart')}
                        type="time"
                        value={value.noturnoStart}
                        disabled={disabled}
                        onChange={event => onChange({ noturnoStart: event.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={fieldId('noturnoEnd')}>Término</label>
                      <input
                        id={fieldId('noturnoEnd')}
                        type="time"
                        value={value.noturnoEnd}
                        disabled={disabled}
                        onChange={event => onChange({ noturnoEnd: event.target.value })}
                      />
                    </div>
                  </div>
                  <div className="field-group manual-operational-lunch">
                    <label htmlFor={fieldId('noturnoInterval')}>Intervalo noturno</label>
                    <input
                      id={fieldId('noturnoInterval')}
                      type="time"
                      step={1}
                      value={value.noturnoInterval}
                      disabled={disabled}
                      onChange={event => onChange({ noturnoInterval: event.target.value })}
                    />
                  </div>
                  <div className="section-title manual-operational-subtitle">Equipe noturna</div>
                  {renderPicker(value.noturnoCollaboratorIds, 'noturnoCollaboratorIds')}
                  {showDds ? renderDdsFields('night') : null}
                </div>
              ) : null}
            </>
          ) : null}
          {specialConditionsExtra}
        </section>
      ) : null}
    </>
  );

  return (
    <div
      className={`manual-operational-sections ${embedded ? 'manual-operational-fields-embedded' : ''}`}
      aria-label={summaryLabel}
    >
      {body}
    </div>
  );
}
