import { MechanicalMeasurementFields } from './MechanicalMeasurementFields';
import { lazy, Suspense, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listProjectSystems } from '../../api/projectSystems';
import { scopedMeasurementMode, selectedProjectSystem, type ScopedMeasurementMode } from '../../utils/projectSystemSelection';
import { CLEANING_CHEMICAL_LABELS, CLEANING_STAGES, STANDARD_MATERIALS, cleaningChemicalOptions, cleaningChemicalSelectionLabel, materialSelection, orderedCleaningStages, selectedChemicalProducts } from '../../../../shared/modules/rdo-material.js';
import { inhibitionSystemValue, type InhibitionOptions } from '../../api/inhibitionOptions';
import type { Manometer, ParticleCounter, Unit } from '../../types/domain';
import type { UploadedFile } from '../../api/uploads';
import { UploadField, type UploadPreviewFile } from '../ui/UploadField';
import { Skeleton } from '../ui/ds';
import { getServiceUploadGroup, updateServiceUploadGroup } from '../../utils/serviceUploadGroups';
import { RemoveIconButton } from '../ui/RemoveIconButton';
import { cleaningModePatch, flushingModePatch } from '../../utils/cleaningMeasurement';
import { inhibitionSystemForVessel } from '../../utils/inhibitionSystem';
import { isPressureHoseEquipment, isPressureHoseUnits, pressureHoseModePatch } from '../../utils/pressureHoseMeasurement';
import { AdequarAnotacaoButton } from '../anotacoes/AdequarAnotacaoButton';
import { EquipmentCategoryPicker } from './EquipmentCategoryPicker';
import { RomaneioEquipmentHint, RomaneioEquipmentOptions } from './RomaneioEquipmentSuggestions';
import { equipmentCategoryPatch, resolveEquipmentSlot, retainSlotEquipment, type EquipmentOption, type EquipmentSlotSource, type RdoEquipmentCategory } from '../../utils/rdoEquipmentCategories';
export type { EquipmentOption } from '../../utils/rdoEquipmentCategories';

const etapasPorTipo: Record<string, string[]> = {
  LIMPEZA: CLEANING_STAGES,
  PRESSAO: ['Montagem do sistema', 'Execução do teste', 'Desmontagem do sistema'],
  FLUSHING: [
    'Abastecimento de óleo', 'Montagem do sistema', 'Realização do flushing',
    'Desidratação com centrífuga', 'Desidratação com termovácuo',
    'Desmontagem do sistema', 'Drenagem do óleo', 'Coleta de amostra'
  ],
  FILTRAGEM: [
    'Abastecimento de óleo', 'Montagem do sistema', 'Realização da filtragem',
    'Desidratação com centrífuga', 'Desidratação com termovácuo',
    'Desmontagem do sistema', 'Drenagem do óleo', 'Coleta de amostra'
  ],
  MECANICA: [
    'Inspeção inicial', 'Drenagem de fluidos e resíduos', 'Raspagem mecânica',
    'Sucção de resíduos', 'Hidrojateamento de alta pressão', 'Jateamento abrasivo',
    'Limpeza mecânica', 'Desengraxe', 'Secagem', 'Inspeção final'
  ],
  INIBICAO: [
    'Montagem do sistema', 'Teste de estanqueidade', 'Desengraxe',
    'Flushing', 'Circulação do inibidor', 'Lavagem',
    'Drenagem do sistema', 'Desmontagem do sistema', 'Montagem definitiva do sistema', 'Coleta de amostra'
  ]
};

type TubeRow = { d: string; unit: string; c: string; lengthUnit: string };
export type ServiceCollaboratorOption = { id: string; name: string };
type PressureTestedEquipment = 'tubulacao' | 'mangueira' | 'outro';

const PRESSURE_TESTED_EQUIPMENT_OPTIONS: Array<{ value: PressureTestedEquipment; label: string }> = [
  { value: 'tubulacao', label: 'Tubulação' },
  { value: 'mangueira', label: 'Mangueiras' },
  { value: 'outro', label: 'Outro' }
];

const RLQ_INSPECTION_OPTIONS = [
  { value: 'Visual', label: 'Visual' },
  { value: 'Corpo de prova', label: 'Corpo de prova' },
  { value: 'Vídeo boroscopia', label: 'Boroscopia' }
] as const;

const commonInchDiameters = [
  '1/8',
  '1/4',
  '3/8',
  '1/2',
  '3/4',
  '1',
  '1 1/4',
  '1 1/2',
  '2',
  '2 1/2',
  '3',
  '3 1/2',
  '4',
  '5',
  '6',
  '8',
  '10',
  '12',
  '14',
  '16',
  '18',
  '20'
];

const unitCategoryLabels: Record<string, string> = {
  FILTRAGEM: 'Filtragem',
  FLUSHING: 'Flushing',
  LIMPEZA_QUIMICA: 'Limpeza química',
  DESIDRATACAO: 'Desidratação',
  UTH: 'UTH',
  OUTRA: 'Outra'
};

const unitCategoryAliases: Record<string, string[]> = {
  FILTRAGEM: ['Filtragem', 'Unidade de filtragem', 'Unidades de filtragem', 'UNIDADE DE FILTRAGEM'],
  FLUSHING: ['Flushing', 'Unidade de flushing', 'Unidades de flushing', 'UNIDADE DE FLUSHING'],
  LIMPEZA_QUIMICA: ['Limpeza química', 'Unidade de limpeza química', 'Unidades de limpeza química', 'UNIDADE DE LIMPEZA QUIMICA'],
  DESIDRATACAO: ['Desidratação', 'Unidade de desidratação', 'Unidades de desidratação', 'UNIDADE DE DESIDRATACAO'],
  UTH: ['UTH', 'Unidade de teste hidrostático', 'Unidade de teste hidrostatico', 'UNIDADE DE TESTE HIDROSTATICO'],
  OUTRA: ['Outra', 'Outras', 'Unidades']
};

function comparableCategory(value: string) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function unitMatchesCategory(unit: Unit, category: Unit['category']) {
  const unitCategory = comparableCategory(unit.category);
  const acceptedCategories = [
    category,
    unitCategoryLabels[category],
    ...(unitCategoryAliases[category] || [])
  ];
  return unitCategory === comparableCategory(category)
    || acceptedCategories.some(item => unitCategory === comparableCategory(item));
}



function setGroup(
  data: Record<string, unknown>,
  onChange: (update: Record<string, unknown>) => void,
  label: string,
  files: UploadedFile[]
) {
  onChange(updateServiceUploadGroup(data, label, files));
}

function getStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function getStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string' && value) return [value];
  return [''];
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isNoValue(value: unknown) {
  if (Array.isArray(value)) value = value[0];
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '') === 'nao';
}

function limpezaTubulacaoValue(data: Record<string, unknown>) {
  const raw = data.limpezaTubulacao || data['Limpeza de tubulação?'] || data['Limpeza de tubulacao?'];
  return isNoValue(raw) ? 'Não' : 'Sim';
}

function flushingTubulacaoValue(data: Record<string, unknown>) {
  const raw = data.flushingTubulacao || data['Flushing em tubulação?'] || data['Flushing em tubulacao?'];
  return isNoValue(raw) ? 'Não' : 'Sim';
}

function onlyNumberPunctuation(value: string) {
  return value.replace(/[^\d.,]/g, '');
}

function normalizeServiceType(type: string) {
  const map: Record<string, string> = {
    LIMPEZA: 'limpeza',
    PRESSAO: 'pressao',
    FLUSHING: 'flushing',
    FILTRAGEM: 'filtragem',
    MECANICA: 'mecanica',
    INIBICAO: 'inibicao'
  };
  return map[type] || type;
}

function toggleItem(arr: string[], item: string, checked: boolean): string[] {
  return checked ? [...arr, item] : arr.filter(v => v !== item);
}

function requiredMark() {
  return <span style={{ color: 'var(--rd)' }}>*</span>;
}

function radioOptionClass(checked: boolean, negative = false) {
  return `rdo-tag-option ${checked ? (negative ? 'no' : 'yes') : ''}`;
}

function pillOptionClass(checked: boolean) {
  return `rdo-pill-option ${checked ? 'sel' : ''}`;
}

interface ServiceFieldsProps {
  serviceType: string;
  data: Record<string, unknown>;
  onChange: (update: Record<string, unknown>) => void;
  disabled?: boolean;
  units: Unit[];
  manometers: Manometer[];
  counters?: ParticleCounter[];
  equipments?: EquipmentOption[];
  suggestedEquipmentIds?: string[];
  rdoSlotMap?: Record<string, string[]>;
  rdoSecondarySlotMap?: Record<string, string[]>;
  rdoEquipmentCategories?: RdoEquipmentCategory[];
  inhibitionOptions?: InhibitionOptions;
  collaboratorOptions?: ServiceCollaboratorOption[];
  groupKey: string;
  projectId?: string | null;
  invalidKey?: string | null;
  hideFinalization?: boolean;
  hideUploads?: boolean;
  hideNotes?: boolean;
  appearance?: 'legacy' | 'design-system';
  transferServiceId?: string;
  /** Data do RDO (AAAA-MM-DD): confere a data impressa nos tickets de contagem de partículas. */
  reportDate?: string | null;
}

type UploadRenderer = (label: string, renderFileStatus?: (file: UploadPreviewFile) => ReactNode) => ReactNode;

// Leitura automática dos tickets de contagem (feature 045): carregada só quando há contagem de partículas.
const ParticleCountAutomatic = lazy(() => import('./ParticleCountAutomatic'));

function updateArrayItem<T>(items: T[], index: number, next: T) {
  return items.map((item, itemIndex) => (itemIndex === index ? next : item));
}

function fieldClass(invalidKey: string | null | undefined, key: string) {
  return `field-group ${invalidKey === key ? 'field-invalid' : ''}`;
}

function fieldId(groupKey: string, field: string, suffix?: string | number) {
  return ['svc', groupKey, field, suffix].filter(value => value !== undefined && value !== '').join('-');
}

function SystemTypeField({ data, onChange, disabled, invalidKey, groupKey }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'groupKey'>) {
  const id = fieldId(groupKey, 'tipoSistema');
  return <div className={fieldClass(invalidKey, 'tipoSistema')}>
    <label htmlFor={id}>Tipo de sistema {requiredMark()}</label>
    <input id={id} value={getString(data.tipoSistema ?? data['Tipo de sistema'])}
      placeholder="Ex.: APVs, tanques, reservatório, etc." disabled={disabled} required
      onChange={event => onChange({ tipoSistema: event.target.value })} />
  </div>;
}

function MaterialField({
  data,
  onChange,
  disabled,
  invalidKey,
  groupKey,
  label = 'Material da tubulação'
}: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'groupKey'> & { label?: string }) {
  const material = getString(data.material);
  const materialOther = getString(data.materialOther);
  const selected = materialSelection(data);
  const isPre = Boolean(data._prefilled && material);
  const materialId = fieldId(groupKey, 'material');
  const materialOtherId = fieldId(groupKey, 'material-outro');

  return (
    <>
      <div className={fieldClass(invalidKey, 'material')}>
        <label htmlFor={materialId}>
          {label} {requiredMark()}
          {isPre ? <span className="pre-badge">pré-preenchido</span> : null}
        </label>
        <select
          id={materialId}
          className={isPre ? 'pre' : ''}
          value={selected}
          disabled={disabled}
          onChange={event => {
            const value = event.target.value;
            onChange({
              materialSelection: value,
              material: value === 'Outro' ? materialOther : value,
              materialOther: value === 'Outro' ? materialOther : '',
              ...(value !== 'Outro' ? { chemicalProducts: [], 'Produtos químicos utilizados': [] } : {})
            });
          }}
        >
          <option value="">Selecionar...</option>
          {STANDARD_MATERIALS.map(option => <option value={option} key={option}>{option}</option>)}
          <option value="Outro">Outro</option>
        </select>
      </div>
      {selected === 'Outro' ? (
        <div className={fieldClass(invalidKey, 'material')}>
          <label htmlFor={materialOtherId}>Outro material {requiredMark()}</label>
          <input
            id={materialOtherId}
            value={materialOther || material}
            disabled={disabled}
            required
            placeholder="Digite o material"
            onChange={event => onChange({ materialSelection: 'Outro', material: event.target.value, materialOther: event.target.value })}
          />
        </div>
      ) : null}
    </>
  );
}

function TubesBlock({
  data,
  onChange,
  disabled,
  invalidKey,
  groupKey,
  itemLabel = 'tubulação',
  required = true
}: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'groupKey'> & { itemLabel?: string; required?: boolean }) {
  const rows = (Array.isArray(data.tubes) ? data.tubes : [{ d: '', unit: 'pol', c: '', lengthUnit: 'm' }]) as TubeRow[];
  const normalizedItemLabel = itemLabel.trim() || 'tubulação';

  return (
    <div className={`${fieldClass(invalidKey, 'tubes')} service-measurements-block service-options-full`}>
      <label>Diâmetros e comprimentos {required ? requiredMark() : null}</label>
      <div className="tube-stack">
        {rows.map((row, index) => (
          <div className="tube-row-react" key={index}>
            <div className="field-group tube-field">
              <label htmlFor={fieldId(groupKey, 'diametro', index)}>Diâmetro {required ? requiredMark() : null}</label>
              <div className="num-unit">
                {(row.unit || 'pol') === 'pol' ? (
                  <select
                    id={fieldId(groupKey, 'diametro', index)}
                    aria-label={`Diâmetro ${index + 1}`}
                    value={row.d || ''}
                    disabled={disabled}
                    onChange={event => onChange({ tubes: updateArrayItem(rows, index, { ...row, d: event.target.value }) })}
                  >
                    <option value="">Selecionar...</option>
                    {row.d && !commonInchDiameters.includes(row.d) ? (
                      <option value={row.d}>{row.d}</option>
                    ) : null}
                    {commonInchDiameters.map(diameter => (
                      <option key={diameter} value={diameter}>{diameter}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={fieldId(groupKey, 'diametro', index)}
                    aria-label={`Diâmetro ${index + 1}`}
                    inputMode="decimal"
                    placeholder="50"
                    value={row.d || ''}
                    disabled={disabled}
                    onChange={event => onChange({ tubes: updateArrayItem(rows, index, { ...row, d: onlyNumberPunctuation(event.target.value) }) })}
                  />
                )}
                <select
                  id={fieldId(groupKey, 'diametro-unidade', index)}
                  aria-label={`Unidade do diâmetro ${index + 1}`}
                  value={row.unit || 'pol'}
                  disabled={disabled}
                  onChange={event => {
                    const unit = event.target.value;
                    onChange({
                      tubes: updateArrayItem(rows, index, {
                        ...row,
                        unit,
                        d: unit === 'pol' && row.d && !commonInchDiameters.includes(row.d) ? '' : row.d
                      })
                    });
                  }}
                >
                  <option value="pol">pol</option>
                  <option value="mm">mm</option>
                </select>
              </div>
            </div>
            <div className="field-group tube-field">
              <label htmlFor={fieldId(groupKey, 'comprimento', index)}>Comprimento {required ? requiredMark() : null}</label>
              <div className="num-unit">
                <input
                  id={fieldId(groupKey, 'comprimento', index)}
                  aria-label={`Comprimento ${index + 1}`}
                  inputMode="decimal"
                  placeholder="45"
                  value={row.c || ''}
                  disabled={disabled}
                  onChange={event => onChange({ tubes: updateArrayItem(rows, index, { ...row, c: onlyNumberPunctuation(event.target.value) }) })}
                />
                <select
                  id={fieldId(groupKey, 'comprimento-unidade', index)}
                  aria-label={`Unidade do comprimento ${index + 1}`}
                  value={row.lengthUnit || 'm'}
                  disabled={disabled}
                  onChange={event => onChange({ tubes: updateArrayItem(rows, index, { ...row, lengthUnit: event.target.value }) })}
                >
                  <option value="m">m</option>
                  <option value="cm">cm</option>
                </select>
              </div>
            </div>
            <RemoveIconButton
              disabled={disabled || rows.length === 1}
              onClick={() => onChange({ tubes: rows.filter((_, rowIndex) => rowIndex !== index) })}
              label={`Remover ${normalizedItemLabel} ${index + 1}`}
            />
          </div>
        ))}
      </div>
      <button
        className="secondary-button"
        type="button"
        disabled={disabled}
        onClick={() => onChange({ tubes: [...rows, { d: '', unit: 'pol', c: '', lengthUnit: 'm' }] })}
      >
        + Adicionar {normalizedItemLabel}
      </button>
    </div>
  );
}

function pressureTestedEquipmentValue(data: Record<string, unknown>): PressureTestedEquipment {
  if (isPressureHoseEquipment(data)) return 'mangueira';
  const raw = getString(data.equipamentoTestado) || getString(data['Equipamento testado']);
  if (raw === 'mangueira' || raw === 'Mangueiras') return 'mangueira';
  if (raw === 'outro' || raw === 'Outro') return 'outro';
  return 'tubulacao';
}

function pressureTestedEquipmentLabel(data: Record<string, unknown>) {
  const value = pressureTestedEquipmentValue(data);
  if (value === 'mangueira') return 'mangueira';
  if (value === 'outro') {
    const custom = getString(data.equipamentoTestadoOutro) || getString(data['Outro equipamento testado']);
    return custom.trim() || 'item testado';
  }
  return 'tubulação';
}

function UnitMultiField({
  label,
  field,
  units,
  categories,
  slot,
  data,
  onChange,
  disabled,
  invalidKey,
  groupKey,
  required = true
}: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'groupKey'> & {
  label: string;
  field: string;
  units: Unit[];
  categories: Unit['category'][];
  slot?: EquipmentSlotSource;
  required?: boolean;
}) {
  const selected = getStringList(data[field]);
  const resolved = resolveEquipmentSlot(slot, data, selected);
  const options: Array<{ id: string; code: string; name?: string }> = resolved?.options
    ?? units.filter(unit => categories.some(category => unitMatchesCategory(unit, category)));

  return (
    <div className={fieldClass(invalidKey, field)}>
      <label>{label} {required ? requiredMark() : null}</label>
      <div className="unit-stack">
        {selected.map((value, index) => (
          <div className="unit-row-react" key={`${field}-${index}`}>
            <select
              id={fieldId(groupKey, field, index)}
              aria-label={`${label} ${index + 1}`}
              value={value}
              disabled={disabled}
              onChange={event => onChange({ [field]: updateArrayItem(selected, index, event.target.value) })}
            >
              <option value="">Selecionar...</option>
              <RomaneioEquipmentOptions options={options} suggested={resolved?.suggestedOptions} />
            </select>
            <RemoveIconButton
              disabled={disabled || selected.length === 1}
              onClick={() => onChange({ [field]: selected.filter((_, itemIndex) => itemIndex !== index) })}
              label={`Remover ${label}`}
            />
          </div>
        ))}
      </div>
      <RomaneioEquipmentHint suggested={resolved?.suggestedOptions} />
      <EquipmentCategoryPicker source={slot} categoryIds={resolved?.categoryIds || []} label={label} disabled={disabled}
        onSelect={ids => {
          if (!slot) return;
          const retained = retainSlotEquipment(slot, ids, selected);
          onChange({ ...equipmentCategoryPatch(slot, data, ids), [field]: retained.length ? retained : [''] });
        }} />
      <button
        className="tube-add"
        type="button"
        disabled={disabled}
        onClick={() => onChange({ [field]: [...selected, ''] })}
      >
        ＋ Adicionar unidade
      </button>
    </div>
  );
}

function FinalizadoAprovadoBlock({ data, onChange, disabled, groupKey, invalidKey }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'groupKey' | 'invalidKey'>) {
  const finalized = typeof data.finalized === 'boolean' ? data.finalized : null;
  const aprovadoCliente = getString(data.aprovadoCliente) || 'Sim';
  const finalizationInvalid = invalidKey === 'finalized';
  const finalizationLabelId = fieldId(groupKey, 'finalized-label');
  const finalizationErrorId = fieldId(groupKey, 'finalized-error');

  return (
    <>
      <div className={`${fieldClass(invalidKey, 'finalized')} service-finalized-field`}>
        <label id={finalizationLabelId}>Serviço finalizado? {requiredMark()}</label>
        <div className="rdo-tag-group" role="radiogroup" aria-labelledby={finalizationLabelId} aria-describedby={finalizationInvalid ? finalizationErrorId : undefined}>
          {['Sim', 'Não'].map(label => {
            const value = label === 'Sim';
            const checked = finalized === value;
            return (
              <label className={radioOptionClass(checked, label === 'Não')} key={label}>
                <input
                  type="radio"
                  name={`finalizado-${groupKey}`}
                  data-invalid-target={value ? `${groupKey}:finalized` : undefined}
                  aria-invalid={finalizationInvalid || undefined}
                  checked={checked}
                  disabled={disabled}
                  onChange={() => onChange({ finalized: value })}
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>
        {finalizationInvalid ? <small className="field-error" id={finalizationErrorId}>Selecione Sim ou Não.</small> : null}
      </div>
      {finalized ? (
        <div className="field-group">
          <label>Aprovado pelo cliente? {requiredMark()}</label>
          <div className="rdo-tag-group">
            {['Sim', 'Não'].map(label => {
              const checked = aprovadoCliente === label;
              return (
                <label className={radioOptionClass(checked, label === 'Não')} key={label}>
                  <input
                    type="radio"
                    name={`aprovado-${groupKey}`}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => onChange({ aprovadoCliente: label })}
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}
    </>
  );
}

export function ServiceCollaboratorsBlock({
  data,
  onChange,
  disabled,
  invalidKey,
  collaboratorOptions = []
}: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'collaboratorOptions'>) {
  const selected = getStrings(data.serviceCollaboratorIds);

  return (
    <div className={fieldClass(invalidKey, 'serviceCollaboratorIds')}>
      <label>Colaboradores do serviço {requiredMark()}</label>
      <div className="rdo-check-grid svc-team-options">
        {collaboratorOptions.length ? collaboratorOptions.map(collaborator => (
          <label className="rdo-check-row" key={collaborator.id}>
            <input
              type="checkbox"
              checked={selected.includes(collaborator.id)}
              disabled={disabled}
              onChange={event => onChange({ serviceCollaboratorIds: toggleItem(selected, collaborator.id, event.target.checked) })}
            />
            <span>{collaborator.name}</span>
          </label>
        )) : (
          <div style={{ fontSize: 12, color: 'var(--mu)' }}>Adicione colaboradores no cabeçalho para selecionar aqui.</div>
        )}
      </div>
    </div>
  );
}

function EtapasSection({ serviceType, data, onChange, disabled, invalidKey }: Pick<ServiceFieldsProps, 'serviceType' | 'data' | 'onChange' | 'disabled' | 'invalidKey'>) {
  const isCleaning = normalizeServiceType(serviceType) === 'limpeza';
  const etapas = isCleaning ? orderedCleaningStages(CLEANING_STAGES, data)
    : etapasPorTipo[serviceType] || etapasPorTipo[normalizeServiceType(serviceType).toUpperCase()];
  if (!etapas?.length) return null;
  const done = isCleaning ? orderedCleaningStages(data.etapas, data) : getStrings(data.etapas);
  const updateStages = (next: string[]) => onChange({ etapas: isCleaning ? orderedCleaningStages(next, data) : next });
  const customDone = done.filter(etapa => !etapas.includes(etapa));
  const custom = getString(data.customEtapa);

  return (
    <div className={`${fieldClass(invalidKey, 'etapas')} service-options-full`}>
      <label>Etapas realizadas no dia {requiredMark()}</label>
      <div className="rdo-check-grid service-step-list">
        {etapas.map(etapa => (
          <label className="rdo-check-row" key={etapa}>
            <input
              type="checkbox"
              checked={done.includes(etapa)}
              disabled={disabled}
              onChange={e => updateStages(toggleItem(done, etapa, e.target.checked))}
            />
            <span>{etapa}</span>
          </label>
        ))}
        {customDone.map(etapa => (
          <label className="rdo-check-row" key={etapa}>
            <input
              type="checkbox"
              checked
              disabled={disabled}
              onChange={e => updateStages(toggleItem(done, etapa, e.target.checked))}
            />
            <span>{etapa}</span>
          </label>
        ))}
      </div>
      <div className="inline-add-row">
        <input
          aria-label="Adicionar etapa personalizada"
          value={custom}
          disabled={disabled}
          placeholder="Adicionar etapa..."
          onChange={event => onChange({ customEtapa: event.target.value })}
        />
        <button
          className="secondary-button"
          type="button"
          disabled={disabled || !custom.trim()}
          onClick={() => {
            const next = Array.from(new Set([...done, custom.trim()]));
            onChange({ etapas: isCleaning ? orderedCleaningStages(next, data) : next, customEtapa: '' });
          }}
        >
          + Add
        </button>
      </div>
    </div>
  );
}

function PressureField({ data, onChange, disabled, invalidKey, groupKey, field, unitField, label }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'groupKey'> & { field: string; unitField: string; label: string }) {
  const inputId = fieldId(groupKey, field);

  return (
    <div className={fieldClass(invalidKey, field)}>
      <label htmlFor={inputId}>{label} {requiredMark()}</label>
      <div className="num-unit">
        <input
          id={inputId}
          inputMode="decimal"
          placeholder="0"
          value={getString(data[field])}
          disabled={disabled}
          onChange={event => onChange({ [field]: onlyNumberPunctuation(event.target.value) })}
        />
        <select
          id={fieldId(groupKey, unitField)}
          aria-label={`Unidade de ${label}`}
          value={getString(data[unitField]) || 'bar'}
          disabled={disabled}
          onChange={event => onChange({ [unitField]: event.target.value })}
        >
          <option value="bar">bar</option>
          <option value="psi">psi</option>
          <option value="kg/cm²">kg/cm²</option>
          <option value="MPa">MPa</option>
          <option value="kPa">kPa</option>
        </select>
      </div>
    </div>
  );
}

function VolumeField({ data, onChange, disabled, invalidKey, groupKey }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'groupKey'>) {
  const inputId = fieldId(groupKey, 'volumeOleo');
  const volume = getString(data.volumeOleo);
  const formattedVolume = /^\d+$/.test(volume)
    ? volume.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    : volume;
  const integerPattern = /^(?:\d+|\d{1,3}(?:\.\d{3})+)$/;

  return (
    <div className={fieldClass(invalidKey, 'volumeOleo')}>
      <label htmlFor={inputId}>Volume de óleo {requiredMark()}</label>
      <div className="num-unit">
        <input
          id={inputId}
          inputMode="numeric"
          placeholder="0"
          value={formattedVolume}
          disabled={disabled}
          onBeforeInput={event => {
            const text = (event.nativeEvent as InputEvent).data;
            if (text && !integerPattern.test(text)) event.preventDefault();
          }}
          onKeyDown={event => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key.length === 1 && /\D/.test(event.key)) event.preventDefault();
            const input = event.currentTarget;
            const start = input.selectionStart;
            if (start === null || start !== input.selectionEnd) return;
            if (event.key === 'Backspace' && input.value[start - 1] === '.') {
              input.setSelectionRange(start - 2, start);
            } else if (event.key === 'Delete' && input.value[start] === '.') {
              input.setSelectionRange(start, start + 2);
            }
          }}
          onPaste={event => {
            const text = event.clipboardData.getData('text');
            if (!integerPattern.test(text)) event.preventDefault();
          }}
          onChange={event => {
            const input = event.currentTarget;
            if (/[^\d.]/.test(input.value)) return;
            const digitsAfterCursor = input.value.slice(input.selectionStart ?? input.value.length).replace(/\D/g, '').length;
            onChange({ volumeOleo: input.value.replace(/\D/g, '') });
            requestAnimationFrame(() => {
              let cursor = input.value.length;
              let remaining = digitsAfterCursor;
              while (cursor > 0 && remaining > 0) {
                cursor -= 1;
                if (/\d/.test(input.value[cursor])) remaining -= 1;
              }
              input.setSelectionRange(cursor, cursor);
            });
          }}
        />
        <select
          id={fieldId(groupKey, 'volumeOleoUnit')}
          aria-label="Unidade do volume de óleo"
          value={getString(data.volumeOleoUnit) || 'L'}
          disabled={disabled}
          onChange={event => onChange({ volumeOleoUnit: event.target.value })}
        >
          <option value="L">L</option>
          <option value="mL">mL</option>
        </select>
      </div>
    </div>
  );
}

function ParticleCountManualFields({ data, onChange, disabled, groupKey }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'groupKey'>) {
  // O contador imprime 99 acima da classe 12 (formatParticleClass); o módulo inteiro só carrega com a leitura automática.
  const above12 = [data.contagemInicialNas, data.contagemFinalNas].some(value => /^0*99$/.test(getString(value).trim()));
  return (
    <>
      <div className="rdo-reading-group" role="group" aria-label="Leituras NAS">
        <div className="rdo-reading-group__title">Leituras NAS</div>
        <div className="fg-r2">
          <div className="field-group">
            <label htmlFor={fieldId(groupKey, 'contagemInicialNas')}>Inicial</label>
            <input id={fieldId(groupKey, 'contagemInicialNas')} value={getString(data.contagemInicialNas)} disabled={disabled} onChange={event => onChange({ contagemInicialNas: event.target.value })} />
          </div>
          <div className="field-group">
            <label htmlFor={fieldId(groupKey, 'contagemFinalNas')}>Final</label>
            <input id={fieldId(groupKey, 'contagemFinalNas')} value={getString(data.contagemFinalNas)} disabled={disabled} onChange={event => onChange({ contagemFinalNas: event.target.value })} />
          </div>
        </div>
        {above12 ? <small className="muted">99 = acima da classe 12: sai no relatório como &gt;12.</small> : null}
      </div>
      <div className="rdo-reading-group" role="group" aria-label="Leituras ISO">
        <div className="rdo-reading-group__title">Leituras ISO</div>
        <div className="fg-r2">
          <div className="field-group">
            <label htmlFor={fieldId(groupKey, 'contagemInicialIso')}>Inicial</label>
            <input id={fieldId(groupKey, 'contagemInicialIso')} value={getString(data.contagemInicialIso)} disabled={disabled} onChange={event => onChange({ contagemInicialIso: event.target.value })} />
          </div>
          <div className="field-group">
            <label htmlFor={fieldId(groupKey, 'contagemFinalIso')}>Final</label>
            <input id={fieldId(groupKey, 'contagemFinalIso')} value={getString(data.contagemFinalIso)} disabled={disabled} onChange={event => onChange({ contagemFinalIso: event.target.value })} />
          </div>
        </div>
      </div>
    </>
  );
}

/** Serviço continuado de outro dia: o início é anterior a este RDO. */
function particleServiceStartDate(data: Record<string, unknown>, files: UploadedFile[], reportDate?: string | null) {
  const continued = Boolean(data.__ongoingKey || data.__sourceServiceId)
    || files.some(file => Boolean((file as UploadPreviewFile).__previouslyAdded || (file as UploadPreviewFile).previouslyAdded));
  return continued ? null : reportDate || null;
}

function ParticulasBlock({ data, onChange, disabled, groupKey, invalidKey, counters = [], slot, upload, uploadsHidden, reportDate }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'groupKey' | 'invalidKey' | 'counters' | 'reportDate'> & { slot?: EquipmentSlotSource; upload: UploadRenderer; uploadsHidden: boolean }) {
  const enabled = getString(data.houveParticulas) === 'Sim';
  const contadorId = fieldId(groupKey, 'contadorUtilizado');
  const selected = [getString(data.contadorUtilizado)];
  const resolved = resolveEquipmentSlot(slot, data, selected);
  const activeCounters: Array<{ id: string; code: string; serialNumber?: string }> = resolved?.options
    ?? counters.filter(counter => counter.isActive !== false);
  const manualFields = <ParticleCountManualFields data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} />;
  const laudoFiles = uploadsHidden ? [] : getServiceUploadGroup(data, 'Foto do laudo');
  const counterSerial = [...activeCounters, ...counters].find(counter => counter.id === getString(data.contadorUtilizado))?.serialNumber || null;

  return (
    <div className="field-group service-analysis-block">
      <label>Houve contagem de partículas?</label>
      <div className="rdo-tag-group">
        {['Sim', 'Não'].map(label => {
          const checked = (getString(data.houveParticulas) || 'Não') === label;
          return (
            <label className={radioOptionClass(checked, label === 'Não')} key={label}>
              <input
                type="radio"
                name={`particulas-${groupKey}`}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange({ houveParticulas: label })}
              />
              <span>{label}</span>
            </label>
          );
        })}
      </div>
      {enabled ? (
        <div className="collapse-section service-analysis-panel">
          <div className="admin-form-grid rdo-analysis-grid rdo-analysis-grid--particles">
            <div className={`${fieldClass(invalidKey, 'contadorUtilizado')} service-analysis-equipment`}>
              <label htmlFor={contadorId}>Contador utilizado {requiredMark()}</label>
              <select id={contadorId} value={getString(data.contadorUtilizado)} disabled={disabled} onChange={event => onChange({ contadorUtilizado: event.target.value })}>
                <option value="">Selecionar...</option>
                <RomaneioEquipmentOptions options={activeCounters} suggested={resolved?.suggestedOptions} label={counter => [counter.code, counter.serialNumber].filter(Boolean).join(' - ')} />
              </select>
              <RomaneioEquipmentHint suggested={resolved?.suggestedOptions} />
              <EquipmentCategoryPicker source={slot} categoryIds={resolved?.categoryIds || []} label="Contador utilizado" disabled={disabled}
                onSelect={ids => slot && onChange({ ...equipmentCategoryPatch(slot, data, ids), contadorUtilizado: retainSlotEquipment(slot, ids, selected)[0] || '' })} />
            </div>
            {uploadsHidden ? manualFields : (
              <Suspense fallback={<>{upload('Foto do laudo')}<Skeleton className="particle-count-result" variant="text" /></>}>
                <ParticleCountAutomatic
                  data={data}
                  onChange={onChange}
                  disabled={Boolean(disabled)}
                  files={laudoFiles}
                  reportDate={reportDate}
                  serviceStartDate={particleServiceStartDate(data, laudoFiles, reportDate)}
                  counterSerial={counterSerial}
                  renderUpload={renderFileStatus => upload('Foto do laudo', renderFileStatus)}
                  manualFields={manualFields}
                />
              </Suspense>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DesidratacaoBlock({ data, onChange, disabled, groupKey, units, slot, invalidKey, upload }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'groupKey' | 'units' | 'invalidKey'> & { slot?: EquipmentSlotSource; upload: (label: string) => ReactNode }) {
  const enabled = getString(data.houveDesidratacao) === 'Sim';
  const hasHumidity = getString(data.houveUmidade) === 'Sim';
  const selected = [getString(data.desidratacaoUnit)];
  const resolved = resolveEquipmentSlot(slot, data, selected);
  const desidratacaoUnits: Array<{ id: string; code: string }> = resolved?.options
    ?? units.filter(unit => unitMatchesCategory(unit, 'DESIDRATACAO'));

  return (
    <div className="field-group service-analysis-block">
      <label>Houve desidratação?</label>
      <div className="rdo-tag-group">
        {['Sim', 'Não'].map(label => {
          const checked = (getString(data.houveDesidratacao) || 'Não') === label;
          return (
            <label className={radioOptionClass(checked, label === 'Não')} key={label}>
              <input
                type="radio"
                name={`desidratacao-${groupKey}`}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange({ houveDesidratacao: label })}
              />
              <span>{label}</span>
            </label>
          );
        })}
      </div>
      {enabled ? (
        <div className="collapse-section service-analysis-panel">
          <div className="admin-form-grid rdo-analysis-grid rdo-analysis-grid--dehydration">
            <div className={`${fieldClass(invalidKey, 'desidratacaoUnit')} service-analysis-equipment`}>
              <label htmlFor={fieldId(groupKey, 'desidratacaoUnit')}>Equipamento de desidratação {requiredMark()}</label>
              <select id={fieldId(groupKey, 'desidratacaoUnit')} value={getString(data.desidratacaoUnit)} disabled={disabled} onChange={event => onChange({ desidratacaoUnit: event.target.value })}>
                <option value="">Selecionar...</option>
                <RomaneioEquipmentOptions options={desidratacaoUnits} suggested={resolved?.suggestedOptions} label={item => item.code} />
              </select>
              <RomaneioEquipmentHint suggested={resolved?.suggestedOptions} />
              <EquipmentCategoryPicker source={slot} categoryIds={resolved?.categoryIds || []} label="Equipamento de desidratação" disabled={disabled}
                onSelect={ids => slot && onChange({ ...equipmentCategoryPatch(slot, data, ids), desidratacaoUnit: retainSlotEquipment(slot, ids, selected)[0] || '' })} />
            </div>
            {upload('Fotos da desidratação')}
            <div className="field-group service-analysis-question">
              <label>Houve análise de umidade?</label>
              <div className="rdo-tag-group">
                {['Sim', 'Não'].map(label => {
                  const checked = (getString(data.houveUmidade) || 'Não') === label;
                  return (
                    <label className={radioOptionClass(checked, label === 'Não')} key={label}>
                      <input
                        type="radio"
                        name={`umidade-${groupKey}`}
                        checked={checked}
                        disabled={disabled}
                        onChange={() => onChange({ houveUmidade: label })}
                      />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            {hasHumidity ? (
              <div className="rdo-reading-group rdo-reading-group--humidity" role="group" aria-label="Leituras de umidade">
                <div className="rdo-reading-group__title">Leituras de umidade (ppm)</div>
                <div className="fg-r2">
                  <div className="field-group">
                    <label htmlFor={fieldId(groupKey, 'umidadeInicial')}>Inicial</label>
                    <input id={fieldId(groupKey, 'umidadeInicial')} type="number" min="0" value={getString(data.umidadeInicial)} disabled={disabled} onChange={event => onChange({ umidadeInicial: event.target.value })} />
                  </div>
                  <div className="field-group">
                    <label htmlFor={fieldId(groupKey, 'umidadeFinal')}>Final</label>
                    <input id={fieldId(groupKey, 'umidadeFinal')} type="number" min="0" value={getString(data.umidadeFinal)} disabled={disabled} onChange={event => onChange({ umidadeFinal: event.target.value })} />
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DrawingsObsBlock({ data, onChange, disabled, groupKey }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'groupKey'>) {
  return (
    <>
      <div className="field-group service-drawings-field">
        <label htmlFor={fieldId(groupKey, 'drawingsTags')}>Desenhos / TAGs</label>
        <input id={fieldId(groupKey, 'drawingsTags')} value={getString(data.drawingsTags)} disabled={disabled} onChange={event => onChange({ drawingsTags: event.target.value })} />
      </div>
      <div className="field-group service-notes-field service-options-full">
        <label htmlFor={fieldId(groupKey, 'notes')}>Observações</label>
        <textarea
          id={fieldId(groupKey, 'notes')}
          rows={5}
          placeholder="Observações adicionais..."
          value={getString(data.notes)}
          disabled={disabled}
          onChange={event => onChange({ notes: event.target.value })}
        />
        <AdequarAnotacaoButton valor={getString(data.notes)} campo="Observações" disabled={disabled} onAplicar={texto => onChange({ notes: texto })} />
      </div>
    </>
  );
}

function ServiceFormSection({
  title,
  children,
  appearance,
  className = ''
}: {
  title: string;
  children: ReactNode;
  appearance: NonNullable<ServiceFieldsProps['appearance']>;
  className?: string;
}) {
  if (appearance !== 'design-system') return <>{children}</>;

  return (
    <section
      className={`rdo-service-section ${className}`.trim()}
      aria-label={title}
    >
      <h4 className="rdo-service-section__title">{title}</h4>
      <div className="rdo-service-section__grid">{children}</div>
    </section>
  );
}

// Serviços cuja forma de medição (tubulação, sistema, mangueiras) pode vir do escopo do projeto.
const SCOPE_MODE_SERVICES = ['limpeza', 'pressao', 'flushing'];

export function ServiceFields(props: ServiceFieldsProps) {
  if (!props.projectId || props.disabled || !SCOPE_MODE_SERVICES.includes(normalizeServiceType(props.serviceType))) {
    return <ServiceFieldsContent {...props} scopeMode={null} />;
  }
  return <ScopedServiceFields {...props} projectId={props.projectId} />;
}

function ScopedServiceFields(props: ServiceFieldsProps & { projectId: string }) {
  const query = useQuery({ queryKey: ['project-systems', 'reports', props.projectId],
    queryFn: () => listProjectSystems(props.projectId), staleTime: 30_000 });
  const system = query.data ? selectedProjectSystem(query.data, props.data) : undefined;
  return <ServiceFieldsContent {...props} scopeMode={scopedMeasurementMode(system, normalizeServiceType(props.serviceType))} />;
}

function SystemQuantityField({ data, onChange, disabled, invalidKey, groupKey }: Pick<ServiceFieldsProps, 'data' | 'onChange' | 'disabled' | 'invalidKey' | 'groupKey'>) {
  return <div className={fieldClass(invalidKey, 'quantidadeSistemas')}>
    <label htmlFor={`cleaning-quantity-${groupKey}`}>Quantidade executada (unidades) {requiredMark()}</label>
    <input id={`cleaning-quantity-${groupKey}`} type="number" min="1" max="999999999999" step="1" inputMode="numeric" disabled={disabled}
      value={String(data.quantidadeSistemas ?? data['Quantidade de sistemas (un)'] ?? '')}
      onChange={event => onChange({ quantidadeSistemas: event.target.value })} />
    <small className="muted">Informe unidades inteiras. Entra no avanço quando o serviço estiver finalizado.</small>
  </div>;
}

function ScopeMeasurementNote({ text }: { text: string }) {
  return <div className="field-group">
    <label>Medição</label>
    <small className="muted">{text} — definida no escopo do equipamento/sistema.</small>
  </div>;
}

function ServiceFieldsContent({
  serviceType,
  data,
  onChange,
  disabled,
  units,
  manometers,
  counters = [],
  equipments,
  suggestedEquipmentIds,
  rdoSlotMap,
  rdoSecondarySlotMap,
  rdoEquipmentCategories = [],
  inhibitionOptions,
  groupKey,
  projectId,
  invalidKey,
  hideFinalization = false,
  hideUploads = false,
  hideNotes = false,
  appearance = 'legacy',
  transferServiceId,
  reportDate,
  scopeMode
}: ServiceFieldsProps & { scopeMode: ScopedMeasurementMode | null }) {
  const normalizedType = normalizeServiceType(serviceType);
  const slotSource = (key: string): EquipmentSlotSource | undefined => equipments && rdoSlotMap && key in rdoSlotMap
    ? { key, primaryIds: rdoSlotMap[key], secondaryIds: rdoSecondarySlotMap?.[key] || [], categories: rdoEquipmentCategories, equipments, suggestedEquipmentIds }
    : undefined;
  function upload(label: string, renderFileStatus?: (file: UploadPreviewFile) => ReactNode) {
    if (hideUploads) return null;
    return (
      <UploadField
        label={label}
        value={getServiceUploadGroup(data, label)}
        transferTarget={transferServiceId ? { serviceId: transferServiceId, label } : undefined}
        projectId={projectId}
        disabled={disabled}
        appearance={appearance}
        onChange={files => setGroup(data, onChange, label, files)}
        renderFileStatus={renderFileStatus}
      />
    );
  }

  if (normalizedType === 'limpeza') {
    const metodos = getStrings(data.metodos);
    const local = getStrings(data.local);
    const tipoInspecao = getStrings(data.tipoInspecao);
    const limpezaTubulacao = limpezaTubulacaoValue(data);
    // Só esconde a pergunta quando os dados já estão na modalidade do escopo; registro divergente segue editável.
    const cleaningModeFromScope = (scopeMode === 'TUBULACAO' && limpezaTubulacao === 'Sim')
      || (scopeMode === 'SISTEMA' && limpezaTubulacao === 'Não');
    const chemicalProducts = selectedChemicalProducts(data);
    const chemicalOptions = cleaningChemicalOptions(data);

    return (
      <>
        <ServiceFormSection title="Escopo e equipamentos" appearance={appearance}>
          <MaterialField data={data} onChange={patch => onChange({ ...patch, etapas: orderedCleaningStages(data.etapas, { ...data, ...patch }) })} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} label={limpezaTubulacao === 'Sim' ? 'Material da tubulação' : 'Material do sistema'} />
          {chemicalOptions.length ? (
            <div className={`${fieldClass(invalidKey, 'chemicalProducts')} service-options-full`} role="group" aria-labelledby={fieldId(groupKey, 'chemical-products-label')}>
              <label id={fieldId(groupKey, 'chemical-products-label')}>{cleaningChemicalSelectionLabel(data)} {requiredMark()}</label>
              <div className="rdo-check-grid">
                {chemicalOptions.map(product => (
                  <label className="rdo-check-row" key={product}>
                    <input type="checkbox" checked={chemicalProducts.includes(product)} disabled={disabled}
                      onChange={event => onChange({ chemicalProducts: toggleItem(chemicalProducts, product, event.target.checked) })} />
                    <span>{CLEANING_CHEMICAL_LABELS[product] || product}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}
          <div className={fieldClass(invalidKey, 'metodos')}>
            <label>Método de limpeza {requiredMark()}</label>
            <div className="rdo-check-grid">
              {['Circulação pressurizada', 'Pulverização', 'Enchimento e imersão'].map(m => (
                <label className="rdo-check-row" key={m}>
                  <input type="checkbox" checked={metodos.includes(m)} disabled={disabled} onChange={e => onChange({ metodos: toggleItem(metodos, m, e.target.checked) })} />
                  <span>{m}</span>
                </label>
              ))}
            </div>
          </div>
          <UnitMultiField groupKey={groupKey} label="Unidade de Limpeza Química" field="ulq" units={units} categories={['LIMPEZA_QUIMICA']} slot={slotSource('limpeza.ulq')} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
          <div className={fieldClass(invalidKey, 'local')}>
            <label>Local de limpeza {requiredMark()}</label>
            <div className="rdo-pill-list">
              {['Interna', 'Externa'].map(l => (
                <label className={pillOptionClass(local.includes(l))} key={l}>
                  <input type="checkbox" checked={local.includes(l)} disabled={disabled} onChange={e => onChange({ local: toggleItem(local, l, e.target.checked) })} />
                  <span>{l}</span>
                </label>
              ))}
            </div>
          </div>
          {cleaningModeFromScope ? (
            <ScopeMeasurementNote text={limpezaTubulacao === 'Sim' ? 'Tubulação (diâmetro e comprimento)' : 'Sistema (unidades)'} />
          ) : <div className={fieldClass(invalidKey, 'limpezaTubulacao')}>
            <label>Limpeza de tubulação? {requiredMark()}</label>
            <div className="rdo-tag-group">
              {['Sim', 'Não'].map(label => (
                <label className={radioOptionClass(limpezaTubulacao === label, label === 'Não')} key={label}>
                  <input
                    type="radio"
                    name={`limpeza-tubulacao-${groupKey}`}
                    checked={limpezaTubulacao === label}
                    disabled={disabled}
                    onChange={() => onChange(cleaningModePatch(label as 'Sim' | 'Não'))}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>}
          {limpezaTubulacao === 'Não' ? (
            <SystemTypeField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          ) : null}
          {limpezaTubulacao === 'Sim' ? (
            <TubesBlock data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          ) : <SystemQuantityField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />}
        </ServiceFormSection>
        <ServiceFormSection title="Execução e inspeção" appearance={appearance}>
          {hideFinalization ? null : (
            <FinalizadoAprovadoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} />
          )}
          <EtapasSection serviceType={serviceType} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
          <div className={fieldClass(invalidKey, 'tipoInspecao')}>
            <label>Tipo de inspeção {requiredMark()}</label>
            <div className="rdo-pill-list rdo-inspection-type-options">
              {RLQ_INSPECTION_OPTIONS.map(option => (
                <label className={pillOptionClass(tipoInspecao.includes(option.value))} key={option.value}>
                  <input type="checkbox" checked={tipoInspecao.includes(option.value)} disabled={disabled} onChange={e => onChange({ tipoInspecao: toggleItem(tipoInspecao, option.value, e.target.checked) })} />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </div>
        </ServiceFormSection>
        <ServiceFormSection title="Evidências e observações" appearance={appearance}>
          {upload('Imagens — corpo de prova')}
          {upload('Imagens — tubulação')}
          {hideNotes ? null : (
            <DrawingsObsBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} />
          )}
        </ServiceFormSection>
      </>
    );
  }

  if (normalizedType === 'pressao') {
    const equipamentoTestado = pressureTestedEquipmentValue(data);
    const hoseUnits = isPressureHoseUnits(data);
    const hoseUnitsFromScope = scopeMode === 'MANGOTE' && hoseUnits;
    const hoseMetersFromScope = scopeMode === 'TUBULACAO' && !hoseUnits;
    const equipamentoTestadoOutro = getString(data.equipamentoTestadoOutro);
    const showMaterialField = equipamentoTestado === 'tubulacao';
    const tubeItemLabel = pressureTestedEquipmentLabel(data);
    const fluidoTeste = getString(data.fluidoTeste) || 'agua';
    const qualOleo = getString(data.qualOleo);
    const manometroIds = getStrings(data.manometroIds);
    const manometerSlot = slotSource('pressao.manometros');
    const resolvedManometers = resolveEquipmentSlot(manometerSlot, data, manometroIds);
    const activeManometers: Array<{ id: string; code: string }> = resolvedManometers?.options ?? manometers.filter(m => m.isActive);

    return (
      <>
        <ServiceFormSection title="Escopo e equipamentos" appearance={appearance}>
          {hoseUnitsFromScope ? <ScopeMeasurementNote text="Mangueiras (unidades)" /> : <div className={fieldClass(invalidKey, 'equipamentoTestado')}>
          <label>Equipamento testado {requiredMark()}</label>
          <div className="rdo-tag-group rdo-tested-equipment-options">
            {PRESSURE_TESTED_EQUIPMENT_OPTIONS.map(option => (
              <label className={radioOptionClass(equipamentoTestado === option.value)} key={option.value}>
                <input
                  type="radio"
                  name={`equipamento-testado-${groupKey}`}
                  checked={equipamentoTestado === option.value}
                  disabled={disabled}
                  onChange={() => onChange({
                    ...(option.value !== equipamentoTestado && hoseUnits ? pressureHoseModePatch(false) : {}),
                    equipamentoTestado: option.value,
                    'Equipamento testado': option.label,
                    equipamentoTestadoOutro: option.value === 'outro' ? equipamentoTestadoOutro : '',
                    'Outro equipamento testado': option.value === 'outro' ? equipamentoTestadoOutro : '',
                    ...(option.value !== 'tubulacao'
                      ? { material: '', materialOther: '', materialSelection: '', 'Material da tubulação': '', 'Material da tubulacao': '' }
                      : {})
                  })}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
          </div>}
          {equipamentoTestado === 'outro' ? (
            <div className={fieldClass(invalidKey, 'equipamentoTestadoOutro')}>
            <label htmlFor={fieldId(groupKey, 'equipamento-testado-outro')}>Outro equipamento testado {requiredMark()}</label>
            <input
              id={fieldId(groupKey, 'equipamento-testado-outro')}
              value={equipamentoTestadoOutro}
              disabled={disabled}
              placeholder="Descreva o equipamento testado..."
              onChange={event => onChange({
                equipamentoTestadoOutro: event.target.value,
                'Outro equipamento testado': event.target.value
              })}
            />
            </div>
          ) : null}
          {showMaterialField ? (
            <MaterialField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          ) : null}
          {equipamentoTestado === 'mangueira' && hoseMetersFromScope ? <ScopeMeasurementNote text="Mangueiras (diâmetro e metragem)" /> : null}
          {equipamentoTestado === 'mangueira' && !hoseUnitsFromScope && !hoseMetersFromScope ? <div className="field-group">
            <label id={`pressure-hose-mode-${groupKey}`}>Medição das mangueiras {requiredMark()}</label>
            <div className="rdo-tag-group" role="radiogroup" aria-labelledby={`pressure-hose-mode-${groupKey}`}>
              {([false, true] as const).map(units => <label className={radioOptionClass(hoseUnits === units)} key={String(units)}>
                <input type="radio" name={`pressure-hose-mode-${groupKey}`} checked={hoseUnits === units} disabled={disabled}
                  onChange={() => onChange(pressureHoseModePatch(units))} />
                <span>{units ? 'Apenas unidades' : 'Diâmetro e metragem'}</span>
              </label>)}
            </div>
          </div> : null}
          {hoseUnits ? <div className={fieldClass(invalidKey, 'quantidadeMangotes')}>
            <label htmlFor={`pressure-hose-quantity-${groupKey}`}>Quantidade de mangueiras (unidades) {requiredMark()}</label>
            <input id={`pressure-hose-quantity-${groupKey}`} type="number" min="1" max="999999999999" step="1" inputMode="numeric" disabled={disabled}
              value={String(data.quantidadeMangotes ?? data['Quantidade de mangotes (un)'] ?? '')}
              onChange={event => onChange({ quantidadeMangotes: event.target.value })} />
            <small className="muted">Informe unidades inteiras. Entra no avanço quando o serviço estiver finalizado.</small>
          </div> : <TubesBlock
            data={data}
            onChange={onChange}
            disabled={disabled}
            invalidKey={invalidKey}
            groupKey={groupKey}
            itemLabel={tubeItemLabel}
            required={equipamentoTestado !== 'outro'}
          />}
        </ServiceFormSection>
        <ServiceFormSection title="Execução e medições" appearance={appearance}>
          {hideFinalization ? null : (
            <FinalizadoAprovadoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} />
          )}
          <EtapasSection serviceType={serviceType} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
          <UnitMultiField groupKey={groupKey} label="Unidade de Teste Hidrostático (UTH)" field="uth" units={units} categories={['UTH']} slot={slotSource('pressao.uth')} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
          <PressureField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} field="pressaoTrabalho" unitField="pressaoTrabalhoUnit" label="Pressão de trabalho" />
          <PressureField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} field="pressaoTeste" unitField="pressaoTesteUnit" label="Pressão de teste" />
          <div className={fieldClass(invalidKey, 'manometroIds')}>
            <label>Fluido de teste</label>
            <div className="rdo-tag-group">
              {[['agua', 'Água'], ['oleo', 'Óleo']].map(([val, label]) => (
                <label className={radioOptionClass(fluidoTeste === val)} key={val}>
                  <input type="radio" name={`fluido-${groupKey}`} checked={fluidoTeste === val} disabled={disabled} onChange={() => onChange({ fluidoTeste: val })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
          {fluidoTeste === 'oleo' ? (
            <div className="field-group">
              <label htmlFor={fieldId(groupKey, 'qualOleo')}>Qual óleo?</label>
              <input id={fieldId(groupKey, 'qualOleo')} value={qualOleo} placeholder="Especificar óleo..." disabled={disabled} onChange={e => onChange({ qualOleo: e.target.value })} />
            </div>
          ) : null}
          <div className="field-group service-options-full">
            <label>Manômetros utilizados {requiredMark()}</label>
            <div className="rdo-check-grid">
              {activeManometers.map(m => (
                <label className="rdo-check-row" key={m.id}>
                  <input type="checkbox" checked={manometroIds.includes(m.id)} disabled={disabled} onChange={e => onChange({ manometroIds: toggleItem(manometroIds, m.id, e.target.checked) })} />
                  <span>{m.code}{resolvedManometers?.suggestedOptions.some(item => item.id === m.id) ? ' — Sugerido pelo romaneio de saída' : ''}</span>
                </label>
              ))}
            </div>
            <RomaneioEquipmentHint suggested={resolvedManometers?.suggestedOptions} />
            <EquipmentCategoryPicker source={manometerSlot} categoryIds={resolvedManometers?.categoryIds || []} label="Manômetros utilizados" disabled={disabled}
              onSelect={ids => manometerSlot && onChange({ ...equipmentCategoryPatch(manometerSlot, data, ids), manometroIds: retainSlotEquipment(manometerSlot, ids, manometroIds) })} />
          </div>
        </ServiceFormSection>
        <ServiceFormSection title="Evidências e observações" appearance={appearance}>
          {upload('Fotos do manômetro')}
          {upload('Fotos do sistema')}
          {hideNotes ? null : (
            <DrawingsObsBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} />
          )}
        </ServiceFormSection>
      </>
    );
  }

  if (normalizedType === 'flushing') {
    const tipoFlushing = getString(data.tipoFlushing) || 'primario';
    const flushingTubulacao = flushingTubulacaoValue(data);
    const flushingModeFromScope = (scopeMode === 'TUBULACAO' && flushingTubulacao === 'Sim')
      || (scopeMode === 'SISTEMA' && flushingTubulacao === 'Não');
    const unitCategories: Unit['category'][] = tipoFlushing === 'secundario' ? ['FILTRAGEM'] : ['FLUSHING'];

    return (
      <>
        <ServiceFormSection title="Escopo e equipamentos" appearance={appearance}>
          {flushingModeFromScope ? <ScopeMeasurementNote text={flushingTubulacao === 'Sim' ? 'Tubulação (diâmetro e comprimento)' : 'Sistema (unidades)'} /> : <div className={fieldClass(invalidKey, 'flushingTubulacao')}>
          <label>Flushing em tubulação? {requiredMark()}</label>
          <div className="rdo-tag-group">
            {['Sim', 'Não'].map(label => (
              <label className={radioOptionClass(flushingTubulacao === label, label === 'Não')} key={label}>
                <input
                  type="radio"
                  name={`flushing-tubulacao-${groupKey}`}
                  checked={flushingTubulacao === label}
                  disabled={disabled}
                  onChange={() => onChange(flushingModePatch(label as 'Sim' | 'Não'))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          </div>}
          {flushingTubulacao === 'Não' ? (
            <SystemTypeField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          ) : null}
          {flushingTubulacao === 'Sim' ? (
            <TubesBlock data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          ) : <SystemQuantityField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />}
          <div className={fieldClass(invalidKey, 'tipoOleo')}>
            <label htmlFor={fieldId(groupKey, 'tipoOleo')}>Tipo de óleo {requiredMark()}</label>
            <input id={fieldId(groupKey, 'tipoOleo')} value={getString(data.tipoOleo)} placeholder="Marca/modelo do óleo..." disabled={disabled} onChange={e => onChange({ tipoOleo: e.target.value })} />
          </div>
          <VolumeField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          <div className={fieldClass(invalidKey, 'uf')}>
            <label>Tipo de flushing</label>
            <div className="rdo-tag-group">
              {[['primario', 'Primário'], ['secundario', 'Secundário']].map(([val, label]) => (
                <label className={radioOptionClass(tipoFlushing === val)} key={val}>
                  <input type="radio" name={`flushing-tipo-${groupKey}`} checked={tipoFlushing === val} disabled={disabled} onChange={() => onChange({ tipoFlushing: val, uf: [''] })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
          <UnitMultiField groupKey={groupKey} label={tipoFlushing === 'secundario' ? 'Unidade de filtragem' : 'Unidade de Flushing'} field="uf" units={units} categories={unitCategories} slot={slotSource(tipoFlushing === 'secundario' ? 'flushing.secundario' : 'flushing.primario')} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
        </ServiceFormSection>
        <ServiceFormSection title="Execução" appearance={appearance}>
          {hideFinalization ? null : (
            <FinalizadoAprovadoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} />
          )}
          <EtapasSection serviceType={serviceType} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
        </ServiceFormSection>
        <ServiceFormSection title="Análises complementares" appearance={appearance} className="rdo-service-section--analysis">
          <ParticulasBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} counters={counters} slot={slotSource('flushing.particulas')} upload={upload} uploadsHidden={hideUploads} reportDate={reportDate} />
          <DesidratacaoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} units={units} slot={slotSource('flushing.desidratacao')} invalidKey={invalidKey} upload={upload} />
        </ServiceFormSection>
        <ServiceFormSection title="Observações" appearance={appearance}>
          {hideNotes ? null : (
            <DrawingsObsBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} />
          )}
        </ServiceFormSection>
      </>
    );
  }

  if (normalizedType === 'filtragem') {
    return (
      <>
        <ServiceFormSection title="Óleo e equipamentos" appearance={appearance}>
          <div className={fieldClass(invalidKey, 'tipoOleo')}>
            <label htmlFor={fieldId(groupKey, 'tipoOleo')}>Tipo de óleo {requiredMark()}</label>
            <input id={fieldId(groupKey, 'tipoOleo')} value={getString(data.tipoOleo)} placeholder="Marca/modelo do óleo..." disabled={disabled} onChange={e => onChange({ tipoOleo: e.target.value })} />
          </div>
          <VolumeField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          <UnitMultiField groupKey={groupKey} label="Unidade de filtragem" field="ufg" units={units} categories={['FILTRAGEM']} slot={slotSource('filtragem.ufg')} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
        </ServiceFormSection>
        <ServiceFormSection title="Execução" appearance={appearance}>
          {hideFinalization ? null : (
            <FinalizadoAprovadoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} />
          )}
          <EtapasSection serviceType={serviceType} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
        </ServiceFormSection>
        <ServiceFormSection title="Análises complementares" appearance={appearance} className="rdo-service-section--analysis">
          <ParticulasBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} counters={counters} slot={slotSource('filtragem.particulas')} upload={upload} uploadsHidden={hideUploads} reportDate={reportDate} />
          <DesidratacaoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} units={units} slot={slotSource('filtragem.desidratacao')} invalidKey={invalidKey} upload={upload} />
        </ServiceFormSection>
        <ServiceFormSection title="Observações" appearance={appearance}>
          {hideNotes ? null : (
            <DrawingsObsBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} />
          )}
        </ServiceFormSection>
      </>
    );
  }

  if (normalizedType === 'mecanica') {
    return (
      <>
        <ServiceFormSection title="Quantitativo executado" appearance={appearance}>
          <MechanicalMeasurementFields projectId={projectId} data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} />
        </ServiceFormSection>
        <ServiceFormSection title="Equipamento" appearance={appearance}>
          <MaterialField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} label="Material do equipamento" />
        </ServiceFormSection>
        <ServiceFormSection title="Execução" appearance={appearance}>
          {hideFinalization ? null : (
            <FinalizadoAprovadoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} />
          )}
          <EtapasSection serviceType={serviceType} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
        </ServiceFormSection>
        <ServiceFormSection title="Evidências e observações" appearance={appearance}>
          {upload('Imagens da limpeza')}
          {hideNotes ? null : (
            <DrawingsObsBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} />
          )}
        </ServiceFormSection>
      </>
    );
  }

  if (normalizedType === 'inibicao') {
    const tipoRelatorio = getStrings(data.tipoRelatorio);
    const vesselCode = getString(data.equipmentId);
    const systemValue = inhibitionSystemForVessel(getString(data.system), vesselCode);

    return (
      <>
        <ServiceFormSection title="Equipamento e sistema" appearance={appearance}>
          <div className={fieldClass(invalidKey, 'equipmentId')}>
          <label htmlFor={fieldId(groupKey, 'equipmentId')}>Embarcação {requiredMark()}</label>
          <select id={fieldId(groupKey, 'equipmentId')} required aria-invalid={invalidKey === 'equipmentId'} value={vesselCode} disabled={disabled} onChange={event => onChange({
            equipmentId: event.target.value,
            system: inhibitionSystemForVessel(systemValue, event.target.value, vesselCode)
          })}>
            <option value="">Selecionar...</option>
            {(inhibitionOptions?.vessels || []).map(vessel => (
              <option value={vessel.code} key={vessel.id || vessel.code}>{vessel.code}</option>
            ))}
          </select>
          </div>
          <div className={fieldClass(invalidKey, 'system')}>
          <label htmlFor={fieldId(groupKey, 'system')}>Sistema {requiredMark()}</label>
          <select id={fieldId(groupKey, 'system')} required aria-invalid={invalidKey === 'system'} value={systemValue} disabled={disabled} onChange={event => onChange({ system: event.target.value })}>
            <option value="">Selecionar...</option>
            {(inhibitionOptions?.systems || []).map(system => {
              const value = inhibitionSystemValue(system, vesselCode);
              return <option value={value} key={system.id || system.code}>{value}</option>;
            })}
          </select>
          </div>
          <MaterialField data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} groupKey={groupKey} />
          <div className="field-group service-options-full">
            <label htmlFor={fieldId(groupKey, 'linhas')}>Linhas</label>
            <textarea id={fieldId(groupKey, 'linhas')} value={getString(data.linhas)} placeholder="Campo livre..." disabled={disabled} onChange={event => onChange({ linhas: event.target.value })} style={{ resize: 'vertical' }} />
          </div>
        </ServiceFormSection>
        <ServiceFormSection title="Execução e horários" appearance={appearance}>
          <div className={`${fieldClass(invalidKey, 'steps')} service-options-full`}>
            <label htmlFor={fieldId(groupKey, 'steps')}>Steps {requiredMark()}</label>
            <textarea id={fieldId(groupKey, 'steps')} value={getString(data.steps)} placeholder="Campo livre..." disabled={disabled} onChange={event => onChange({ steps: event.target.value })} style={{ resize: 'none' }} />
          </div>
          <div className="fg-r2 service-time-grid">
            <div className={fieldClass(invalidKey, 'startTime')}>
              <label htmlFor={fieldId(groupKey, 'startTime')}>Hora de início {requiredMark()}</label>
              <input
                id={fieldId(groupKey, 'startTime')}
                type="time"
                required
                value={getString(data.startTime)}
                disabled={disabled}
                onChange={event => onChange({ startTime: event.target.value })}
              />
            </div>
            <div className={fieldClass(invalidKey, 'endTime')}>
              <label htmlFor={fieldId(groupKey, 'endTime')}>Hora de término/pausa {requiredMark()}</label>
              <input
                id={fieldId(groupKey, 'endTime')}
                type="time"
                required
                value={getString(data.endTime)}
                disabled={disabled}
                onChange={event => onChange({ endTime: event.target.value })}
              />
            </div>
          </div>
          {hideFinalization ? null : (
            <FinalizadoAprovadoBlock data={data} onChange={onChange} disabled={disabled} groupKey={groupKey} invalidKey={invalidKey} />
          )}
          <EtapasSection serviceType={serviceType} data={data} onChange={onChange} disabled={disabled} invalidKey={invalidKey} />
          <div className={fieldClass(invalidKey, 'tipoRelatorio')}>
            <label>Tipo de relatório {requiredMark()}</label>
            <div className="rdo-pill-list">
              {['RLI', 'RLF'].map(tipo => (
                <label className={pillOptionClass(tipoRelatorio.includes(tipo))} key={tipo}>
                  <input type="checkbox" checked={tipoRelatorio.includes(tipo)} disabled={disabled} onChange={event => onChange({ tipoRelatorio: toggleItem(tipoRelatorio, tipo, event.target.checked) })} />
                  <span>{tipo}</span>
                </label>
              ))}
            </div>
          </div>
        </ServiceFormSection>
        <ServiceFormSection title="Evidências e observações" appearance={appearance}>
          {upload('Fotos do filtro')}
          {upload('Fotos das plaquetas')}
          {hideNotes ? null : (
            <div className={`${fieldClass(invalidKey, 'notes')} service-notes-field service-options-full`}>
              <label htmlFor={fieldId(groupKey, 'notes')}>Observações</label>
              <textarea id={fieldId(groupKey, 'notes')} rows={5} placeholder="Observações adicionais..." value={getString(data.notes)} disabled={disabled} onChange={event => onChange({ notes: event.target.value })} />
              <AdequarAnotacaoButton valor={getString(data.notes)} campo="Observações" disabled={disabled} onAplicar={texto => onChange({ notes: texto })} />
            </div>
          )}
        </ServiceFormSection>
      </>
    );
  }

  return null;
}
