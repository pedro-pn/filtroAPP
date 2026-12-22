import type { CollaboratorIdentity, Equipment, ReportServiceInput, Unit } from '../types/domain';
import { cleaningChemicalOptions, orderedCleaningStages, selectedChemicalProducts } from '../../../shared/modules/rdo-material.js';
import { cleaningSystemQuantity } from './cleaningMeasurement';
import { inhibitionSystemForVessel } from './inhibitionSystem';
import { isPressureHoseEquipment, isPressureHoseUnits, pressureHoseQuantity } from './pressureHoseMeasurement';
import { serviceUploadLabels } from './serviceUploadGroups';

export const serviceTypeMap: Record<string, string> = {
  LIMPEZA: 'limpeza',
  PRESSAO: 'pressao',
  FLUSHING: 'flushing',
  FILTRAGEM: 'filtragem',
  MECANICA: 'mecanica',
  INIBICAO: 'inibicao',
  limpeza: 'limpeza',
  pressao: 'pressao',
  flushing: 'flushing',
  filtragem: 'filtragem',
  mecanica: 'mecanica',
  inibicao: 'inibicao'
};

interface ServiceDraftLike {
  id?: string;
  type: string;
  data: Record<string, unknown>;
}

interface BuildServicePayloadOptions {
  collaborators?: CollaboratorIdentity[];
  collaboratorIds?: string[];
  equipment?: Equipment[];
  units?: Unit[];
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function getStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function finalizedLabel(value: unknown) {
  if (typeof value !== 'boolean') return '';
  return value ? 'Sim' : 'Não';
}

function isNoValue(value: unknown) {
  if (Array.isArray(value)) value = value[0];
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '') === 'nao';
}

function limpezaTubulacaoLabel(data: Record<string, unknown>) {
  const raw = data.limpezaTubulacao || data['Limpeza de tubulação?'] || data['Limpeza de tubulacao?'];
  return isNoValue(raw) ? 'Não' : 'Sim';
}

function flushingTubulacaoLabel(data: Record<string, unknown>) {
  const raw = data.flushingTubulacao || data['Flushing em tubulação?'] || data['Flushing em tubulacao?'];
  return isNoValue(raw) ? 'Não' : 'Sim';
}

function pressureTestedEquipmentValue(data: Record<string, unknown>) {
  if (isPressureHoseEquipment(data)) return 'mangueira';
  const raw = getString(data.equipamentoTestado) || getString(data['Equipamento testado']);
  if (raw === 'mangueira' || raw === 'Mangueiras') return 'mangueira';
  if (raw === 'outro' || raw === 'Outro') return 'outro';
  return 'tubulacao';
}

function pressureTestedEquipmentLabel(data: Record<string, unknown>) {
  const value = pressureTestedEquipmentValue(data);
  if (value === 'mangueira') return 'Mangueiras';
  if (value === 'outro') return 'Outro';
  return 'Tubulação';
}

function singleId(value: unknown): string[] {
  const id = getString(value);
  return id ? [id] : [];
}

function ids(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string' && Boolean(item));
  return singleId(value);
}

function labelForEquipment(id: string, equipment: Equipment[] = []) {
  const item = equipment.find(candidate => candidate.id === id);
  return item ? `${item.code} - ${item.name}` : id;
}

function unitIdsToCodes(ids: string[], units: Unit[] = []) {
  return ids
    .map(id => units.find(unit => unit.id === id)?.code || id)
    .filter(Boolean);
}

function formatValueWithUnit(value: unknown, unit: unknown) {
  const text = getString(value);
  if (!text) return '';
  const unitText = getString(unit);
  return unitText ? `${text} ${unitText}` : text;
}

function collaboratorLinks(ids: string[], collaborators: CollaboratorIdentity[] = []) {
  const known = new Map(collaborators.map(item => [item.id, item]));
  return {
    ids,
    names: ids.map(id => known.get(id)?.name || id).filter(Boolean)
  };
}

function normalizePersistedUploads(value: unknown) {
  if (!Array.isArray(value)) return value;

  return value.map(group => {
    if (!group || typeof group !== 'object' || Array.isArray(group)) return group;
    const record = group as Record<string, unknown>;
    const files = Array.isArray(record.files)
      ? record.files.map(file => {
          if (!file || typeof file !== 'object' || Array.isArray(file)) return file;
          const persistedFile = { ...(file as Record<string, unknown>) };
          delete persistedFile.__previouslyAdded;
          delete persistedFile.previouslyAdded;
          return persistedFile;
        })
      : record.files;
    return { ...record, files };
  });
}

function commonExtraData(
  type: string,
  data: Record<string, unknown>,
  options: BuildServicePayloadOptions
): Record<string, unknown> {
  const equipmentId = getString(data.equipmentId);
  const material = getString(data.material);
  const collaboratorIds = options.collaboratorIds || [];
  const pressureTestedEquipment = type === 'pressao' ? pressureTestedEquipmentValue(data) : '';
  const includeMaterial = type !== 'flushing' && !(type === 'pressao' && pressureTestedEquipment !== 'tubulacao');
  const tubes = (type === 'pressao' && isPressureHoseUnits(data)) || (type === 'flushing' && flushingTubulacaoLabel(data) === 'Não') || (type === 'limpeza' && limpezaTubulacaoLabel(data) === 'Não')
    ? []
    : (Array.isArray(data.tubes) ? data.tubes : []);

  const extraData: Record<string, unknown> = {
    ...data,
    'Equipamento(s)': equipmentId ? labelForEquipment(equipmentId, options.equipment) : '',
    Sistema: getString(data.system),
    ...(!includeMaterial
      ? {}
      : type === 'mecanica'
      ? { 'Material do equipamento': material }
      : { 'Material da tubulação': material }),
    'Hora de início': getString(data.startTime),
    'Hora de término/pausa': getString(data.endTime),
    'Serviço finalizado?': finalizedLabel(data.finalized),
    'Aprovado pelo cliente?': getString(data.aprovadoCliente) || (data.finalized === true ? 'Sim' : ''),
    'Etapas realizadas no dia': type === 'limpeza' ? orderedCleaningStages(data.etapas, data) : getStrings(data.etapas),
    Observações: getString(data.notes),
    'Desenhos / TAGs': getString(data.drawingsTags),
    'Diâmetros e comprimentos': tubes,
    'Colaboradores do serviço': collaboratorLinks(collaboratorIds, options.collaborators)
  };
  if (type === 'mecanica') {
    extraData['Unidade da limpeza mecânica'] = data.unidadeMecanica ?? '';
    extraData['Quantidade da limpeza mecânica'] = data.quantidadeMecanica ?? '';
  }
  if (!includeMaterial) {
    delete extraData['Material da tubulação'];
    delete extraData['Material da tubulacao'];
    delete extraData['Material do equipamento'];
  }
  extraData.__uploads__ = normalizePersistedUploads(extraData.__uploads__);
  if (Array.isArray(extraData.__uploads__)) {
    for (const group of extraData.__uploads__) {
      if (!group || typeof group !== 'object' || typeof group.label !== 'string' || !Array.isArray(group.files)) continue;
      for (const label of serviceUploadLabels(group.label)) extraData[label] = group.files;
    }
  }
  return extraData;
}

export function normalizeServiceType(type: string) {
  return serviceTypeMap[type] || type;
}

export function buildReportServicePayload(
  service: ServiceDraftLike,
  options: BuildServicePayloadOptions = {}
): ReportServiceInput {
  const type = normalizeServiceType(service.type);
  let data = service.data || {};
  if (type === 'inibicao') {
    data = { ...data, system: inhibitionSystemForVessel(getString(data.system), getString(data.equipmentId)) };
  }
  const extraData = commonExtraData(type, data, options);
  const existingHistoryKey = getString(extraData.__ongoingKey)
    || getString(extraData.__serviceLinkKey)
    || getString(extraData.__sourceServiceId);
  const serviceHistoryKey = existingHistoryKey || getString(service.id);
  if (serviceHistoryKey && !getString(extraData.__serviceLinkKey)) {
    extraData.__serviceLinkKey = serviceHistoryKey;
  }

  if (type === 'limpeza' || type === 'flushing') {
    const withoutTubes = type === 'limpeza'
      ? limpezaTubulacaoLabel(data) === 'Não'
      : flushingTubulacaoLabel(data) === 'Não';
    const tipoSistema = withoutTubes
      ? getString(data.tipoSistema ?? data['Tipo de sistema']).trim()
      : '';
    extraData.tipoSistema = tipoSistema;
    extraData['Tipo de sistema'] = tipoSistema;
  }

  if (type === 'limpeza') {
    const chemicalOptions = cleaningChemicalOptions(data);
    const chemicalProducts = selectedChemicalProducts(data).filter(product => chemicalOptions.includes(product));
    extraData.etapas = extraData['Etapas realizadas no dia'];
    extraData.chemicalProducts = chemicalProducts;
    if (chemicalOptions.length) extraData['Produtos químicos utilizados'] = chemicalProducts;
    else delete extraData['Produtos químicos utilizados'];
    const unitIds = ids(data.ulq);
    extraData['Limpeza de tubulação?'] = limpezaTubulacaoLabel(data);
    extraData.limpezaTubulacao = limpezaTubulacaoLabel(data);
    extraData.tubes = extraData['Diâmetros e comprimentos'];
    const quantity = limpezaTubulacaoLabel(data) === 'Não' ? cleaningSystemQuantity(data) : null;
    extraData.quantidadeSistemas = quantity;
    extraData['Quantidade de sistemas (un)'] = quantity;
    extraData['Método de limpeza'] = getStrings(data.metodos);
    extraData['Local de limpeza'] = getStrings(data.local);
    extraData['Tipo de inspeção'] = getStrings(data.tipoInspecao);
    extraData['Unidade de Limpeza Química'] = { ids: unitIds, codes: unitIdsToCodes(unitIds, options.units) };
  }

  if (type === 'pressao') {
    const manometerIds = getStrings(data.manometroIds);
    const uthIds = ids(data.uth);
    const pressureTestedEquipment = pressureTestedEquipmentValue(data);
    const pressureTestedEquipmentOther = getString(data.equipamentoTestadoOutro) || getString(data['Outro equipamento testado']);
    extraData['Equipamento testado'] = pressureTestedEquipmentLabel(data);
    extraData.equipamentoTestado = pressureTestedEquipment;
    extraData.medicaoMangotes = isPressureHoseUnits(data) ? 'UN' : 'M';
    extraData['Medição de mangueiras'] = extraData.medicaoMangotes;
    extraData.tubes = extraData['Diâmetros e comprimentos'];
    extraData.quantidadeMangotes = isPressureHoseUnits(data) ? pressureHoseQuantity(data) : null;
    extraData['Quantidade de mangotes (un)'] = extraData.quantidadeMangotes;
    extraData['Outro equipamento testado'] = pressureTestedEquipment === 'outro' ? pressureTestedEquipmentOther : '';
    extraData['Pressão de trabalho'] = formatValueWithUnit(data.pressaoTrabalho, data.pressaoTrabalhoUnit);
    extraData['Pressão de teste'] = formatValueWithUnit(data.pressaoTeste, data.pressaoTesteUnit);
    extraData['Fluido de teste'] = getString(data.fluidoTeste) === 'oleo' ? 'Óleo' : 'Água';
    extraData['Qual óleo?'] = getString(data.qualOleo);
    extraData['Manômetros utilizados'] = { ids: manometerIds };
    extraData['Unidade de Teste Hidrostático (UTH)'] = { ids: uthIds, codes: unitIdsToCodes(uthIds, options.units) };
  }

  if (type === 'flushing' || type === 'filtragem') {
    const unitIds = type === 'filtragem' ? ids(data.ufg) : ids(data.uf);
    const volumeOleoUnit = getString(data.volumeOleoUnit) || 'L';
    const houveParticulas = getString(data.houveParticulas) || 'Não';
    const houveDesidratacao = getString(data.houveDesidratacao) || 'Não';
    const houveUmidade = getString(data.houveUmidade) || 'Não';
    const hasParticulas = houveParticulas === 'Sim';
    const hasDesidratacao = houveDesidratacao === 'Sim';
    const hasUmidade = houveUmidade === 'Sim';
    const desidratacaoIds = hasDesidratacao ? singleId(data.desidratacaoUnit) : [];
    extraData['Tipo de óleo'] = getString(data.tipoOleo);
    extraData.volumeOleoUnit = volumeOleoUnit;
    extraData['Volume de óleo'] = formatValueWithUnit(data.volumeOleo, volumeOleoUnit);
    extraData['Houve contagem de partículas?'] = houveParticulas;
    extraData['Contador utilizado'] = hasParticulas ? getString(data.contadorUtilizado) : '';
    extraData['Contagem inicial NAS'] = hasParticulas ? getString(data.contagemInicialNas) : '';
    extraData['Contagem final NAS'] = hasParticulas ? getString(data.contagemFinalNas) : '';
    extraData['Contagem inicial ISO'] = hasParticulas ? getString(data.contagemInicialIso) : '';
    extraData['Contagem final ISO'] = hasParticulas ? getString(data.contagemFinalIso) : '';
    // Leitura automática dos tickets (feature 045): 'automatico' | 'manual'. Vazio = regra de serviço antigo
    // (valor digitado = manual), aplicada também no RCPU (shared/modules/particle-count.js).
    extraData.contagemParticulasModo = hasParticulas ? getString(data.contagemParticulasModo) : '';
    extraData['Houve desidratação?'] = houveDesidratacao;
    extraData['Equipamento de desidratação'] = {
      ids: desidratacaoIds,
      codes: unitIdsToCodes(desidratacaoIds, options.units)
    };
    extraData['Houve análise de umidade?'] = houveUmidade;
    extraData['Umidade inicial (ppm)'] = hasUmidade ? getString(data.umidadeInicial) : '';
    extraData['Umidade final (ppm)'] = hasUmidade ? getString(data.umidadeFinal) : '';
    if (type === 'flushing') {
      const quantity = flushingTubulacaoLabel(data) === 'Não' ? cleaningSystemQuantity(data) : null;
      extraData.quantidadeSistemas = quantity;
      extraData['Quantidade de sistemas (un)'] = quantity;
      extraData['Flushing em tubulação?'] = flushingTubulacaoLabel(data);
      extraData['Tipo de flushing'] = getString(data.tipoFlushing) === 'secundario' ? 'Secundário' : 'Primário';
      extraData['Unidade de Flushing'] = { ids: unitIds, codes: unitIdsToCodes(unitIds, options.units) };
    } else {
      extraData['Unidade de filtragem'] = { ids: unitIds, codes: unitIdsToCodes(unitIds, options.units) };
    }
  }

  if (type === 'inibicao') {
    extraData['Embarcação'] = getString(data.equipmentId);
    extraData['ID da embarcação'] = getString(data.equipmentId);
    extraData.Linhas = getString(data.linhas);
    extraData.Steps = getString(data.steps);
    extraData['Tipo de relatório'] = getStrings(data.tipoRelatorio);
    delete extraData['Colaboradores do serviço'];
    delete extraData['Desenhos / TAGs'];
  }

  return {
    serviceType: type,
    equipmentId: null,
    system: getString(data.system) || null,
    material: type === 'flushing' || (type === 'pressao' && pressureTestedEquipmentValue(data) !== 'tubulacao')
      ? null
      : getString(data.material) || null,
    startTime: getString(data.startTime) || null,
    endTime: getString(data.endTime) || null,
    finalized: typeof data.finalized === 'boolean' ? data.finalized : null,
    extraData
  };
}
