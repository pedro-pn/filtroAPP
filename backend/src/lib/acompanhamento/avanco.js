import { MECHANICAL_MEASURES } from '../../../../shared/modules/mechanical-measurement.js';
/*
 * Avanço físico do projeto (módulo Acompanhamento) — método D-3 "RDO ponderado por serviço".
 *
 * Previsto: escopo vendido (ProjectPlannedService + systems), com um peso por serviço.
 * Realizado: lido dos RDOs (ReportService.extraData), somando por serviço/sistema:
 *   - Tubulação (m): Σ tubes[].c convertendo cm→m
 *   - Óleo (L):      Σ volumeOleo convertendo mL→L
 *   - Sistemas (un): Σ quantidadeSistemas, limpeza química e flushing sem tubulação
 *
 * avanço_% = Σ(peso_s × execução_s) ÷ Σ(peso_s)
 *   execução_s = média das razões realizado/previsto por tipo de medição do serviço.
 *   O realizado total inclui medições ainda não conciliadas e pode ultrapassar 100%.
 *
 * Contabilização: só entram serviços **finalizados** (`ReportService.finalized`). Um serviço que dura
 * vários dias aparece em vários RDOs, mas é finalizado uma única vez (as ocorrências em aberto são
 * "em andamento" — ver ongoingServices no front); assim cada atividade conta uma vez, no fechamento.
 */

import prisma from '../prisma.js';
import { progressSourceRevision } from './progress-projection.js';
import { consideredPlannedServices, scaleProposalValue } from './proposal-percentage.js';
import { loadHistoricalRealizedServices } from '../reports/historical-services-store.js';
import { buildSystemProgress, createSystemProgressContext, hasScopeDivisions } from './system-progress.js';
import { systemNameKey } from './project-systems.js';
import { extractServiceMeasurements, realizedFromExtraData } from './realized-measurements.js';
import { applyDailyTubeCorrections } from './realized-corrections.js';
import { withNativeMeasurementLinks } from './native-measurement-links.js';
export { realizedFromExtraData } from './realized-measurements.js';
import { withScopeGroups } from './scope-groups.js';
import { correctAccompanimentReportServices } from './service-report-corrections.js';
import { normalizeRdoServiceType } from './service-types.js';
import { dateInDivision } from './tracking-divisions.js';
import { isValidReportDate } from '../../../../shared/modules/report-date.js';
import { measureRequestStage } from '../operations/request-performance.js';
import { readVerifiedProgressSources } from './verified-progress-sources.js';
import { buildWorkedDaysProgress, loadWorkedDaysSources } from './worked-days-progress.js';
import { reportAllCollaboratorIds } from './report-time.js';

export { normalizeRdoServiceType } from './service-types.js';

// Parser numérico tolerante (os campos do RDO vêm como texto: "1.234,56", "1234.56", "50").
function num(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value).trim().replace(/[^\d,.-]/g, '');
  if (!text) return null;
  text = text.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? n : null;
}

// Um serviço só conta no realizado quando finalizado. Espelha serviceFinalized do front
// (utils/ongoingServices.ts): coluna booleana ou o campo textual em extraData.
export function isServiceFinalized(service) {
  if (typeof service?.finalized === 'boolean') return service.finalized;
  const stored = service?.extraData?.['Serviço finalizado?'];
  return typeof stored === 'string' && ['sim', 'true', 'finalizado'].includes(stored.trim().toLowerCase());
}

// RDOs e relatórios de serviço independentes são fontes do realizado. Relatórios técnicos gerados
// a partir de um RDO carregam a mesma medição e precisam ser ignorados para não duplicá-la.
export function isRealizedSourceReport(report) {
  if (!report?.reportType) return true;
  if (report.reportType === 'RDO') return true;
  return !report.specialConditions?.parentRdoId;
}

// O importador histórico preencheu a equipe dos RDOs a partir da planilha de marcações do ponto,
// não a partir dos nomes presentes no PDF. Esse vínculo é uma pista circular e não confirma, por
// si só, que a pessoa participou da missão.
export function isPointWorkbookDerivedRdoRoster(report) {
  const manualUpload = report?.specialConditions?.__manualUpload;
  return report?.reportType === 'RDO'
    && manualUpload?.importedByScript === 'import-manual-rdo-pdfs'
    && manualUpload?.collaboratorSource !== 'RDO_DOCUMENT';
}

export function isConfirmedReportParticipant(report, hasAllocatedHours = false) {
  return Boolean(hasAllocatedHours || !isPointWorkbookDerivedRdoRoster(report));
}

// Mantém relatórios-fonte e seus colaboradores alinhados. A filtragem em memória é necessária
// porque parentRdoId fica dentro de um JSON e relatórios antigos podem não ter essa chave.
export function selectRealizedSourceReportData(reports = [], collaborators = []) {
  const sourceReports = reports.filter(isRealizedSourceReport);
  const sourceReportIds = new Set(sourceReports.map(report => report.id));
  return {
    reports: sourceReports,
    collaborators: collaborators.filter(item => sourceReportIds.has(item.reportId))
  };
}

// Uma medição só pode alimentar uma meta. Conserva contexto para o detalhamento e a curva
// semanal usarem exatamente o mesmo vínculo, sem alterar os relatórios originais.
export function addRealizedService(byType, service, canonical = normalizeRdoServiceType(service.serviceType)) {
  if (!canonical) return;
  const data = service.extraData ?? {};
  const acc = byType.get(canonical) ?? { tubulacaoM: 0, oleoL: 0, measurements: [] };
  acc.measurements ??= [];
  const realized = realizedFromExtraData(data, canonical);
  acc.tubulacaoM += realized.tubulacaoM;
  acc.oleoL += realized.oleoL;
  acc.sistemasUn = (acc.sistemasUn ?? 0) + realized.sistemasUn;
  acc.mangotesUn = (acc.mangotesUn ?? 0) + realized.mangotesUn;
  for (const { metric } of Object.values(MECHANICAL_MEASURES)) acc[metric] = (acc[metric] ?? 0) + (realized[metric] ?? 0);
  const measurements = service.reconciledMeasurements ?? extractServiceMeasurements(service, canonical);
  const reportType = service.reportType ?? service.report?.reportType;
  acc.measurements.push(...(reportType === 'RDO' ? measurements.map(measurement => ({
    ...measurement, reportType, reportDate: service.reportDate ?? service.report?.reportDate
  })) : measurements));
  byType.set(canonical, acc);
}

// Valor realizado na unidade do previsto: TUBULACAO=m, OLEO=L, SISTEMA=UN.
function realizedForSystem(systemType, realized) {
  if (systemType === 'TUBULACAO') return realized.tubulacaoM;
  if (systemType === 'OLEO') return realized.oleoL;
  if (systemType === 'SISTEMA') return realized.sistemasUn ?? 0;
  if (systemType === 'MANGOTE') return realized.mangotesUn ?? 0;
  return realized[MECHANICAL_MEASURES[systemType]?.metric] ?? 0;
}

function round(value, decimals = 1) {
  if (value === null || value === undefined) return null;
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

function toDateKey(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function dateMs(value) {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function startOfUtcWeekKey(value) {
  const ms = dateMs(value);
  if (ms === null) return null;
  const d = new Date(ms);
  d.setUTCHours(0, 0, 0, 0);
  const diff = (d.getUTCDay() + 6) % 7; // semana iniciando na segunda-feira
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

function hasMeasurableScope(plannedServices = []) {
  return plannedServices.some(service => (service.systems ?? []).some(system => {
    const quantity = num(system?.quantity);
    return quantity !== null && quantity > 0;
  }));
}

export function compactWeeklyProgressHistory(points = [], { startDate = null } = {}) {
  // Legacy reports may contain a partially typed year (e.g. 0027). Keep their
  // quantities in the current progress, but exclude that date from the axis.
  const byWeek = new Map();
  for (const point of points) {
    const progressPct = num(point?.progressPct);
    const date = toDateKey(point?.date);
    const week = startOfUtcWeekKey(date);
    if (progressPct === null || !isValidReportDate(date) || !week) continue;
    const existing = byWeek.get(week);
    if (!existing || dateMs(date) >= dateMs(existing.date)) {
      byWeek.set(week, { date, progressPct: round(progressPct) });
    }
  }

  const out = Array.from(byWeek.values())
    .sort((a, b) => dateMs(a.date) - dateMs(b.date));
  const baselineDate = toDateKey(startDate);
  if (isValidReportDate(baselineDate) && (out.length === 0 || dateMs(baselineDate) < dateMs(out[0].date))) {
    out.unshift({ date: baselineDate, progressPct: 0 });
  }
  return out;
}

// Monta o resultado de avanço de um projeto a partir do previsto e do realizado já agregado.
// realizedByType: Map<serviceTypeCanônico, {tubulacaoM, oleoL}>.
export function buildProgress(plannedServices, realizedByType, options = {}) {
  if (plannedServices.some(service => normalizeRdoServiceType(service.serviceType) === 'LOCACAO')) {
    plannedServices = plannedServices.filter(service => normalizeRdoServiceType(service.serviceType) !== 'LOCACAO');
  }
  if (plannedServices.some(service => service.systems?.some(row => row.projectSystemId))
    || hasScopeDivisions(options.trackingDivisions ?? [])) {
    const progress = buildSystemProgress(plannedServices, realizedByType, normalizeRdoServiceType, options);
    return options.includeScopeGroups === false ? progress : withScopeGroups(progress, plannedServices, normalizeRdoServiceType);
  }
  const groupedServices = new Map();
  for (const svc of plannedServices) {
    const serviceType = normalizeRdoServiceType(svc.serviceType) ?? svc.serviceType;
    if (!groupedServices.has(serviceType)) {
      groupedServices.set(serviceType, { serviceType, weight: 0, systems: new Map() });
    }
    const grouped = groupedServices.get(serviceType);
    grouped.weight += Number(svc.weight ?? 1);
    for (const sys of svc.systems ?? []) {
      const systemKey = `${sys.systemType}:${sys.unit ?? ''}`;
      if (!grouped.systems.has(systemKey)) {
        grouped.systems.set(systemKey, {
          systemType: sys.systemType,
          unit: sys.unit,
          plannedQty: 0,
          hasPlannedQty: false
        });
      }
      const groupedSystem = grouped.systems.get(systemKey);
      const planned = sys.quantity != null ? Number(sys.quantity) : null;
      if (Number.isFinite(planned)) {
        groupedSystem.plannedQty += planned;
        groupedSystem.hasPlannedQty = true;
      }
    }
  }

  const services = Array.from(groupedServices.values()).map(svc => {
    const realized = realizedByType.get(svc.serviceType)
      ?? { tubulacaoM: 0, oleoL: 0 };
    const systems = Array.from(svc.systems.values()).map(sys => {
      const planned = sys.hasPlannedQty ? sys.plannedQty : null;
      const real = realizedForSystem(sys.systemType, realized);
      // O realizado pode exceder a meta cadastrada; preserve o percentual
      // real para evidenciar avanço acima de 100%.
      const pct = planned && planned > 0 ? (real / planned) * 100 : null;
      return {
        systemType: sys.systemType,
        unit: sys.unit,
        plannedQty: planned,
        realizedQty: round(real, 2),
        pct: round(pct)
      };
    });
    const measurable = systems.filter(s => s.pct !== null);
    const executionPct = measurable.length
      ? measurable.reduce((sum, s) => sum + s.pct, 0) / measurable.length
      : null;
    return {
      serviceType: svc.serviceType,
      weight: Number(svc.weight ?? 1),
      executionPct: round(executionPct),
      systems
    };
  });

  const weighted = services.filter(s => s.executionPct !== null);
  const totalWeight = weighted.reduce((sum, s) => sum + s.weight, 0);
  const progressPct = totalWeight > 0
    ? round(weighted.reduce((sum, s) => sum + s.weight * s.executionPct, 0) / totalWeight)
    : null;

  const progress = {
    hasScope: services.some(s => s.systems.some(sys => sys.plannedQty && sys.plannedQty > 0)),
    progressPct,
    services
  };
  return options.includeScopeGroups === false ? progress : withScopeGroups(progress, plannedServices, normalizeRdoServiceType);
}

function weeklyTargetStatus(remaining, remainingDays) {
  if (remaining <= 0) return 'COMPLETED';
  if (remainingDays < 0) return 'OVERDUE';
  if (remainingDays === 0) return 'DUE_TODAY';
  return 'REQUIRED';
}

// Calcula o ritmo mínimo para concluir o avanço e cada quantitativo medível até a data prevista.
// Serviços repetidos já chegam agregados por tipo em buildProgress; sistemas iguais somam o previsto.
export function buildRequiredWeeklyProgress(progress, {
  startDate = null,
  expectedEndDate = null,
  referenceDate = new Date()
} = {}) {
  const endKey = toDateKey(expectedEndDate);
  const referenceKey = toDateKey(referenceDate);
  const startKey = toDateKey(startDate);
  const effectiveReferenceKey = referenceKey && startKey && dateMs(referenceKey) < dateMs(startKey) ? startKey : referenceKey;
  const remainingDays = endKey && effectiveReferenceKey
    ? Math.round((dateMs(endKey) - dateMs(effectiveReferenceKey)) / 86400000)
    : null;
  const progressPct = num(progress?.progressPct);
  const remainingPctPoints = remainingDays === null || progressPct === null ? null : round(Math.max(100 - progressPct, 0));
  const status = remainingPctPoints === null
    ? 'UNAVAILABLE'
    : weeklyTargetStatus(remainingPctPoints, remainingDays);
  const requiredPctPointsPerWeek = status === 'REQUIRED'
    ? round(remainingPctPoints / (remainingDays / 7), 2)
    : null;

  const weeklySystems = systems => (systems ?? []).map(system => {
      const plannedQty = num(system.plannedQty);
      const realizedQty = num(system.realizedQty);
      const remainingQty = plannedQty === null
        ? null
        : round(Math.max(plannedQty - (realizedQty ?? 0), 0), 2);
      const systemStatus = remainingQty === null || remainingDays === null
        ? 'UNAVAILABLE'
        : weeklyTargetStatus(remainingQty, remainingDays);
      return {
        ...(system.projectSystemId ? {
          projectSystemId: system.projectSystemId, equipment: system.equipment, systemName: system.systemName,
          diameter: system.diameter, diameterUnit: system.diameterUnit
        } : {}),
        systemType: system.systemType,
        unit: system.unit,
        plannedQty,
        realizedQty,
        remainingQty,
        status: systemStatus,
        requiredQtyPerWeek: systemStatus === 'REQUIRED'
          ? round(remainingQty / (remainingDays / 7), 2)
          : null
      };
    });
  const weeklyServices = input => (input ?? []).map(service => ({
    serviceType: service.serviceType,
    executionPct: service.executionPct,
    systems: weeklySystems(service.systems),
    ...(service.totals ? { totals: weeklySystems(service.totals) } : {}),
    ...(service.equipmentTotals ? { equipmentTotals: service.equipmentTotals.map(total =>
      ({ equipment: total.equipment, ...weeklySystems([total])[0] })) } : {})
  }));
  const services = weeklyServices(progress?.services);

  return {
    status,
    remainingDays,
    remainingPctPoints,
    requiredPctPointsPerWeek,
    services,
    ...(progress?.scopeGroups ? { scopeGroups: progress.scopeGroups.map(group => ({ scopeName: group.scopeName, services: weeklyServices(group.services) })) } : {})
  };
}

// Reconstitui o histórico do avanço físico por semana a partir dos RDOs já lançados.
// O ponto semanal usa o último avanço conhecido naquela semana; semanas sem RDO ficam implícitas
// pelo espaçamento temporal do gráfico.
export function buildProgressHistory(plannedServices = [], serviceReports = [], {
  startDate = null,
  manualProgressPct = null,
  forceManualProgress = false,
  manualProgressHistory = [],
  currentDate = new Date(),
  trackingDivisions = []
} = {}) {
  if (forceManualProgress || !hasMeasurableScope(plannedServices)) {
    const manual = num(manualProgressPct);
    if (manual === null) return [];

    const manualPoints = (manualProgressHistory ?? [])
      .map(point => ({
        date: point?.recordedAt ?? point?.date,
        progressPct: num(point?.progressPct)
      }))
      .filter(point => point.progressPct !== null && isValidReportDate(point.date));
    const ordered = manualPoints
      .slice()
      .sort((a, b) => (dateMs(a.date) ?? 0) - (dateMs(b.date) ?? 0));
    const latest = ordered[ordered.length - 1];
    if (!latest || round(latest.progressPct) !== round(manual)) {
      ordered.push({ date: currentDate, progressPct: manual });
    }
    return compactWeeklyProgressHistory(ordered, { startDate });
  }

  const { points } = buildProgressTimeline(plannedServices, serviceReports, { trackingDivisions });
  return weeklyHistory(points, startDate);
}

// Acumula, data a data, o realizado dos serviços finalizados de relatórios-fonte e registra o
// avanço após cada data com RDO. Devolve também o realizado final, que é o avanço atual.
function buildProgressTimeline(plannedServices, serviceReports, { includeHistory = true, ...options } = {}) {
  plannedServices = plannedServices.filter(service => normalizeRdoServiceType(service.serviceType) !== 'LOCACAO');
  const progressOptions = {
    ...options,
    // Pontos da curva usam apenas percentual e quantitativos, não grupos de exibição.
    includeScopeGroups: false,
    systemContext: options.systemContext ?? createSystemProgressContext(options.referencePlannedServices ?? plannedServices, normalizeRdoServiceType, options)
  };
  const servicesByDate = new Map();
  for (const service of serviceReports) {
    if (!isServiceFinalized(service)) continue;
    if (!isRealizedSourceReport(service.report ?? service)) continue;
    const canonical = normalizeRdoServiceType(service.serviceType);
    if (!canonical) continue;
    const date = toDateKey(service.reportDate ?? service.report?.reportDate);
    if (!date) continue;
    if (!servicesByDate.has(date)) servicesByDate.set(date, []);
    servicesByDate.get(date).push({ ...service, canonical });
  }

  const realizedByType = new Map();
  const points = [];
  const dates = Array.from(servicesByDate.keys()).sort((a, b) => dateMs(a) - dateMs(b));
  for (const date of dates) {
    for (const service of servicesByDate.get(date) ?? []) {
      addRealizedService(realizedByType, service, service.canonical);
    }
    if (!includeHistory) continue;
    const progress = buildProgress(plannedServices, realizedByType, progressOptions);
    points.push({
      date,
      progressPct: progress.progressPct,
      services: progress.services.map(service => {
        const quantitiesByUnit = new Map();
        for (const system of service.totals ?? service.systems ?? []) {
          const unit = { TUBULACAO: 'M', SISTEMA: 'UN', MANGOTE: 'UN', OLEO: 'L' }[system.systemType] ?? system.unit;
          if (!unit || system.realizedQty == null) continue;
          quantitiesByUnit.set(unit, (quantitiesByUnit.get(unit) ?? 0) + Number(system.realizedQty));
        }
        return {
          serviceType: service.serviceType,
          progressPct: service.executionPct,
          quantities: [...quantitiesByUnit].map(([unit, realizedQty]) => ({ unit, realizedQty: round(realizedQty, 2) }))
        };
      })
    });
  }
  return { points, realizedByType };
}

// Mantém cada data de execução para a tabela diária. O histórico manual não possui
// detalhamento por serviço; lançamentos repetidos na mesma data usam o último valor.
export function buildDailyProgressHistory(plannedServices = [], serviceReports = [], {
  manualProgressPct = null,
  forceManualProgress = false,
  manualProgressHistory = [],
  currentDate = new Date(),
  trackingDivisions = []
} = {}) {
  if (!forceManualProgress && hasMeasurableScope(plannedServices)) {
    return buildProgressTimeline(plannedServices, serviceReports, { trackingDivisions }).points
      .filter(point => point.progressPct !== null && isValidReportDate(point.date));
  }
  const byDate = new Map();
  for (const point of manualProgressHistory ?? []) {
    const date = toDateKey(point?.recordedAt ?? point?.date);
    const progressPct = num(point?.progressPct);
    if (isValidReportDate(date) && progressPct !== null) byDate.set(date, { date, progressPct });
  }
  const current = num(manualProgressPct);
  if (current !== null) {
    const latest = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
    if (!latest || round(latest.progressPct) !== round(current)) {
      const date = toDateKey(currentDate);
      if (isValidReportDate(date)) byDate.set(date, { date, progressPct: current });
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function weeklyHistory(points, startDate) {
  const history = compactWeeklyProgressHistory(points.filter(point => point.progressPct !== null), { startDate });
  if (history.length === 0 && isValidReportDate(startDate)) return [{ date: toDateKey(startDate), progressPct: 0 }];
  return history;
}

export const NO_SCOPE_KEY = '__sem-escopo__';
const scopeKeyOf = service => {
  const name = service.scopeName?.trim();
  return name ? systemNameKey(name) : NO_SCOPE_KEY;
};

// Recortes do escopo previsto por Escopo (nome do agrupamento) e por equipamento do cliente,
// combináveis entre si. Cada recorte mantém os serviços com o próprio peso e só as linhas do
// equipamento escolhido, então o avanço usa metas, pesos e realizado exclusivos dele. Escopo
// legado (sem sistema vinculado) não pertence a nenhum equipamento.
//
// `lookup` mapeia "escopo|equipamento" ('' = todos) para o índice em `entries`; `null` significa
// "igual ao projeto inteiro" e ausência, combinação sem escopo medível. Combinações com os mesmos
// serviços e linhas compartilham a mesma entrada. Devolve null se não houver o que filtrar
// (menos de 2 escopos e menos de 2 equipamentos medíveis).
export function splitPlannedServices(plannedServices = []) {
  const scopes = new Map(), equipments = new Map();
  for (const service of plannedServices) {
    const key = scopeKeyOf(service);
    if (!scopes.has(key)) scopes.set(key, { key, name: service.scopeName?.trim() || 'Sem escopo definido' });
    for (const row of service.systems ?? []) {
      const name = row.projectSystem?.equipment, equipmentKey = systemNameKey(name);
      if (equipmentKey && !equipments.has(equipmentKey)) equipments.set(equipmentKey, { key: equipmentKey, name });
    }
  }

  const pick = (scopeKey, equipmentKey) => {
    const services = [], parts = [];
    plannedServices.forEach((service, index) => {
      if (scopeKey && scopeKeyOf(service) !== scopeKey) return;
      const rows = [];
      (service.systems ?? []).forEach((row, rowIndex) => {
        if (!equipmentKey || systemNameKey(row.projectSystem?.equipment) === equipmentKey) rows.push(rowIndex);
      });
      if (equipmentKey && rows.length === 0) return;
      services.push(equipmentKey ? { ...service, systems: rows.map(rowIndex => service.systems[rowIndex]) } : service);
      parts.push([index, rows]);
    });
    return { services, signature: JSON.stringify(parts) };
  };

  const measurable = (scopeKey, equipmentKey) => hasMeasurableScope(pick(scopeKey, equipmentKey).services);
  const validScopes = [...scopes.values()].filter(scope => measurable(scope.key, ''));
  const validEquipments = [...equipments.values()].filter(equipment => measurable('', equipment.key));
  if (validScopes.length < 2 && validEquipments.length < 2) return null;

  const scopeAxis = validScopes.length >= 2 ? ['', ...validScopes.map(scope => scope.key)] : [''];
  const equipmentAxis = validEquipments.length >= 2 ? ['', ...validEquipments.map(equipment => equipment.key)] : [''];
  const wholeSignature = pick('', '').signature;
  const entries = [], indexBySignature = new Map(), lookup = {};
  for (const scopeKey of scopeAxis) {
    for (const equipmentKey of equipmentAxis) {
      if (!scopeKey && !equipmentKey) continue;
      const { services, signature } = pick(scopeKey, equipmentKey);
      if (!hasMeasurableScope(services)) continue;
      if (signature !== wholeSignature && !indexBySignature.has(signature)) {
        indexBySignature.set(signature, entries.length);
        entries.push({ services });
      }
      lookup[`${scopeKey}|${equipmentKey}`] = signature === wholeSignature ? null : indexBySignature.get(signature);
    }
  }
  return {
    scopes: scopeAxis.length > 1 ? validScopes : [],
    equipments: equipmentAxis.length > 1 ? validEquipments : [],
    entries,
    lookup
  };
}

// Avanço e histórico semanal de cada recorte (escopo e/ou equipamento). Null quando o projeto
// não tem o que filtrar.
export function buildProgressSlices(plannedServices, serviceReports, { startDate = null, trackingDivisions = [] } = {}) {
  const split = splitPlannedServices(plannedServices);
  if (!split) return null;
  const systemContext = createSystemProgressContext(plannedServices, normalizeRdoServiceType, { trackingDivisions });
  const preparedReports = serviceReports.map(service => ({
    ...service,
    reconciledMeasurements: service.reconciledMeasurements ?? extractServiceMeasurements(service)
  }));
  return {
    scopes: split.scopes,
    equipments: split.equipments,
    lookup: split.lookup,
    slices: split.entries.map(({ services }) => {
      // Usa o cadastro completo para reconhecer escopo/UG sem escolher um
      // destino só porque os demais foram ocultados pelo filtro.
      const options = { includeUnmatched: false, referencePlannedServices: plannedServices, systemContext, trackingDivisions };
      const { points, realizedByType } = buildProgressTimeline(services, preparedReports, options);
      return {
        progress: buildProgress(services, realizedByType, options),
        progressHistory: weeklyHistory(points, startDate),
        dailyProgressHistory: points.filter(point => point.progressPct !== null && isValidReportDate(point.date))
      };
    })
  };
}

// Agrega o realizado dos RDOs (por projeto → por serviço canônico) para um conjunto de projetos.
export function realizedReportWhere(projectIds) {
  return { report: { projectId: { in: projectIds }, deletedAt: null } };
}

async function aggregateRealized(projectIds, database = prisma) {
  const byProject = new Map(); // projectId -> Map<serviceType, {tubulacaoM, oleoL}>
  if (projectIds.length === 0) return byProject;
  const servicesByProject = await loadReportServicesByProject(projectIds, { database });
  for (const [projectId, services] of servicesByProject) {
    const byType = new Map();
    for (const service of services) {
      if (!isServiceFinalized(service) || !isRealizedSourceReport(service)) continue;
      addRealizedService(byType, service);
    }
    byProject.set(projectId, byType);
  }
  return byProject;
}

// A escolha manual substitui somente o percentual oficial. As medições continuam
// disponíveis para consulta e para retomar o cálculo automático.
function withManualProgress(scope, { manualProgressPct, forceManualProgress } = {}) {
  const manual = num(manualProgressPct);
  const useManual = forceManualProgress || (scope.progressMethod !== 'WORKED_DAYS' && scope.progressPct == null && manual != null);
  return {
    ...scope,
    progressPct: useManual ? manual : scope.progressPct,
    progressMethod: useManual ? (manual != null ? 'MANUAL' : null) : (scope.progressMethod ?? (scope.progressPct != null ? 'RDO' : null))
  };
}

// Método: manual quando forçado; RDO ponderado quando há escopo com meta;
// sem metas, usa o percentual manual informado como alternativa.
// Retorna Map<projectId, progress> para os dashboards e listagens.
export async function computeProgressForProjects(projectIds, { database = prisma } = {}) {
  const result = new Map();
  if (!projectIds || projectIds.length === 0) return result;

  const [plannedServices, projects] = await Promise.all([
    database.projectPlannedService.findMany({
      where: { projectId: { in: projectIds } },
      orderBy: [{ order: 'asc' }],
      include: { systems: { orderBy: [{ order: 'asc' }], include: { projectSystem: true } } }
    }),
    database.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, manualProgressPct: true, forceManualProgress: true, proposalPercentage: true, trackingDivisions: true, progressModel: true, plannedCollaborators: true } })
  ]);

  const projectById = new Map(projects.map(project => [project.id, project]));
  const percentageById = new Map(projects.map(project => [project.id, project.proposalPercentage]));
  const divisionsById = new Map(projects.map(project => [project.id, project.trackingDivisions ?? []]));
  const byProject = new Map();
  for (const svc of plannedServices) {
    if (!byProject.has(svc.projectId)) byProject.set(svc.projectId, []);
    byProject.get(svc.projectId).push(svc);
  }

  const [realized, workedDaysSources] = await Promise.all([
    aggregateRealized([...byProject.keys()].filter(id => projectById.get(id)?.progressModel !== 'WORKED_DAYS'), database),
    loadWorkedDaysSources(projects, database)
  ]);

  for (const projectId of projectIds) {
    const project = projectById.get(projectId);
    if (project?.progressModel === 'WORKED_DAYS') {
      const scope = buildWorkedDaysProgress({ ...workedDaysSources.get(projectId), plannedCollaborators: project.plannedCollaborators }).progress;
      result.set(projectId, withManualProgress(scope, project));
      continue;
    }
    const services = byProject.get(projectId);
    const scope = services
      ? buildProgress(consideredPlannedServices(services, percentageById.get(projectId)), realized.get(projectId) ?? new Map(), {
        trackingDivisions: divisionsById.get(projectId)
      })
      : { hasScope: false, progressPct: null, services: [] };
    result.set(projectId, withManualProgress(scope, projectById.get(projectId)));
  }
  return result;
}

// Serviços de relatório (nativos + históricos) de cada projeto, no formato consumido pela linha do
// tempo do avanço. Compartilhado pelo histórico do projeto e pelo avanço por equipamento.
export async function loadReportServicesByProject(projectIds, { applyCorrections = true, database = prisma } = {}) {
  if (!projectIds?.length) return new Map();
  return readVerifiedProgressSources(database, projectIds, applyCorrections,
    ids => loadReportServicesByProjectUncached(ids, { applyCorrections, database }));
}

async function loadReportServicesByProjectUncached(projectIds, { applyCorrections, database }) {
  const [reportServices, historicalServices, corrections] = await Promise.all([
    database.reportService.findMany({
      where: {
        report: {
          projectId: { in: projectIds },
          deletedAt: null
        }
      },
      select: {
        id: true,
        finalized: true,
        serviceType: true,
        system: true,
        extraData: true,
        report: { select: { id: true, projectId: true, reportType: true, status: true, reportDate: true, specialConditions: true, measurementLinks: true } }
      }
    }),
    loadHistoricalRealizedServices(database, projectIds),
    applyCorrections ? database.projectRealizedCorrection.findMany({
      where: { projectId: { in: projectIds } }, orderBy: [{ revision: 'asc' }]
    }) : []
  ]);

  const servicesByProject = new Map();
  const correctedServices = await correctAccompanimentReportServices(reportServices, database, isServiceFinalized);
  for (const service of [...withNativeMeasurementLinks(correctedServices), ...historicalServices]) {
    const projectId = service.report?.projectId;
    if (!projectId) continue;
    if (!servicesByProject.has(projectId)) servicesByProject.set(projectId, []);
    servicesByProject.get(projectId).push({
      finalized: service.finalized,
      serviceType: service.serviceType,
      system: service.system,
      extraData: service.extraData,
      reconciledMeasurements: service.reconciledMeasurements,
      ...(service.correction ? { correction: service.correction } : {}),
      reportDate: service.report?.reportDate,
      reportType: service.report?.reportType,
      specialConditions: service.report?.specialConditions
    });
  }
  if (!applyCorrections || corrections.length === 0) return servicesByProject;
  const correctionsByProject = new Map();
  for (const row of corrections) {
    if (!correctionsByProject.has(row.projectId)) correctionsByProject.set(row.projectId, []);
    correctionsByProject.get(row.projectId).push(row);
  }
  for (const [projectId, revisions] of correctionsByProject) {
    servicesByProject.set(projectId, applyDailyTubeCorrections(
      servicesByProject.get(projectId) ?? [], revisions,
      service => isServiceFinalized(service) && isRealizedSourceReport(service)
    ));
  }
  return servicesByProject;
}

export async function computeProgressHistoryForProjects(projectIds, { daily = false } = {}) {
  const result = new Map();
  if (!projectIds || projectIds.length === 0) return result;

  const [plannedServices, projects, servicesByProject, manualProgressHistory] = await measureRequestStage('progress.load', () => Promise.all([
    prisma.projectPlannedService.findMany({
      where: { projectId: { in: projectIds } },
      orderBy: [{ order: 'asc' }],
      include: { systems: { orderBy: [{ order: 'asc' }], include: { projectSystem: true } } }
    }),
    prisma.project.findMany({
      where: { id: { in: projectIds } },
      select: { id: true, startDate: true, manualProgressPct: true, forceManualProgress: true, updatedAt: true, proposalPercentage: true, trackingDivisions: true, progressModel: true, plannedCollaborators: true }
    }),
    loadReportServicesByProject(projectIds),
    prisma.projectManualProgressHistory.findMany({
      where: { projectId: { in: projectIds } },
      select: { projectId: true, progressPct: true, recordedAt: true },
      orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }]
    })
  ]));

  const plannedByProject = new Map();
  for (const service of plannedServices) {
    if (!plannedByProject.has(service.projectId)) plannedByProject.set(service.projectId, []);
    plannedByProject.get(service.projectId).push(service);
  }

  const projectById = new Map(projects.map(project => [project.id, project]));
  const workedDaysSources = await loadWorkedDaysSources(projects, prisma);

  const manualHistoryByProject = new Map();
  for (const item of manualProgressHistory) {
    if (!manualHistoryByProject.has(item.projectId)) manualHistoryByProject.set(item.projectId, []);
    manualHistoryByProject.get(item.projectId).push(item);
  }

  for (const projectId of projectIds) {
    const project = projectById.get(projectId);
    if (project?.progressModel === 'WORKED_DAYS') {
      const details = workedDaysDetails(project, workedDaysSources.get(projectId), {
        manualProgressHistory: manualHistoryByProject.get(projectId) ?? []
      });
      result.set(projectId, daily ? details.dailyProgressHistory : details.progressHistory);
      continue;
    }
    result.set(projectId, (daily ? buildDailyProgressHistory : buildProgressHistory)(
      consideredPlannedServices(plannedByProject.get(projectId) ?? [], project?.proposalPercentage),
      servicesByProject.get(projectId) ?? [],
      {
        startDate: project?.startDate ?? null,
        manualProgressPct: project?.manualProgressPct ?? null,
        forceManualProgress: project?.forceManualProgress ?? false,
        manualProgressHistory: manualHistoryByProject.get(projectId) ?? [],
        currentDate: project?.updatedAt ?? new Date(),
        trackingDivisions: project?.trackingDivisions ?? []
      }
    ));
  }

  return result;
}

// Carrega, em uma única rodada de consultas, todas as projeções usadas pelo detalhe de projeto.
// Antes desta função o detalhe buscava escopo, projeto e serviços realizados separadamente para o
// avanço atual, o histórico e os recortes. Em grupos de missões esse trabalho ainda era repetido
// para calcular o peso de cada membro.
// currentOnly mantém o cálculo oficial, sem construir históricos e recortes que o status não publica.
export async function computeProgressDetailsForProjects(projectIds, {
  database = prisma, servicesByProject: preloadedServices,
  currentOnly = false, includeSlices = true, includeRevision = false
} = {}) {
  const ids = [...new Set((projectIds ?? []).map(String).filter(Boolean))];
  const result = new Map();
  if (ids.length === 0) return result;

  const [plannedServices, projects, servicesByProject, manualProgressHistory] = await measureRequestStage('progress.load', () => Promise.all([
    database.projectPlannedService.findMany({
      where: { projectId: { in: ids } },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      include: { systems: { orderBy: [{ order: 'asc' }], include: { projectSystem: true } } }
    }),
    database.project.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        serviceCategory: true, endDate: true,
        startDate: true,
        manualProgressPct: true,
        forceManualProgress: true,
        progressModel: true,
        plannedCollaborators: true,
        proposalPercentage: true,
        trackingDivisions: true,
        updatedAt: true,
        clientSegment: true,
        mobilizationDate: true,
        workdayHours: true,
        weekendWorkdayHours: true,
        offshore: true,
        laborSleepModeByCollaborator: true
      }
    }),
    preloadedServices ?? loadReportServicesByProject(ids, { database }),
    currentOnly && !includeRevision ? [] : database.projectManualProgressHistory.findMany({
      where: { projectId: { in: ids } },
      select: { projectId: true, progressPct: true, recordedAt: true },
      orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }]
    })
  ]));

  const plannedByProject = new Map();
  for (const service of plannedServices) {
    if (!plannedByProject.has(service.projectId)) plannedByProject.set(service.projectId, []);
    plannedByProject.get(service.projectId).push(service);
  }
  const projectById = new Map(projects.map(project => [project.id, project]));
  const workedDaysSources = await loadWorkedDaysSources(projects, database);
  const manualHistoryByProject = new Map();
  for (const item of manualProgressHistory) {
    if (!manualHistoryByProject.has(item.projectId)) manualHistoryByProject.set(item.projectId, []);
    manualHistoryByProject.get(item.projectId).push(item);
  }

  for (const projectId of ids) {
    const project = projectById.get(projectId);
    if (!project) continue;
    if (project.progressModel === 'WORKED_DAYS') {
      result.set(projectId, { project, plannedServices: plannedByProject.get(projectId) ?? [],
        ...workedDaysDetails(project, workedDaysSources.get(projectId), { currentOnly, includeRevision,
          manualProgressHistory: manualHistoryByProject.get(projectId) ?? [] }) });
      continue;
    }
    const planned = consideredPlannedServices(plannedByProject.get(projectId) ?? [], project.proposalPercentage);
    const serviceReports = servicesByProject.get(projectId) ?? [];
    const revision = includeRevision ? { progressRevision: progressSourceRevision({
      project: {
        id: project.id, startDate: project.startDate, proposalPercentage: project.proposalPercentage,
        manualProgressPct: project.manualProgressPct, forceManualProgress: project.forceManualProgress,
        trackingDivisions: project.trackingDivisions,
        // A data de atualização só ancora o histórico quando o avanço é manual.
        ...(project.forceManualProgress || !hasMeasurableScope(planned) ? { updatedAt: project.updatedAt } : {})
      },
      planned, serviceReports, manualHistory: manualHistoryByProject.get(projectId) ?? []
    }, { unorderedArrays: ['serviceReports'] }) } : {};
    const progressOptions = { trackingDivisions: project.trackingDivisions ?? [] };
    const timeline = measureRequestStage('progress.timeline', () => buildProgressTimeline(planned, serviceReports, {
      ...progressOptions, includeHistory: !currentOnly && !project.forceManualProgress
    }));
    const scope = planned.length > 0
      ? buildProgress(planned, timeline.realizedByType, progressOptions)
      : { hasScope: false, progressPct: null, services: [] };
    const progress = withManualProgress(scope, project);
    if (currentOnly) {
      result.set(projectId, { project, plannedServices: planned, progress,
        progressHistory: [], dailyProgressHistory: [], progressSlices: null, ...revision });
      continue;
    }
    const progressHistory = !project.forceManualProgress && hasMeasurableScope(planned)
      ? weeklyHistory(timeline.points, project.startDate)
      : buildProgressHistory(planned, serviceReports, {
          startDate: project.startDate,
          manualProgressPct: project.manualProgressPct,
          forceManualProgress: project.forceManualProgress,
          manualProgressHistory: manualHistoryByProject.get(projectId) ?? [],
          currentDate: project.updatedAt ?? new Date()
        });
    const dailyProgressHistory = !project.forceManualProgress && hasMeasurableScope(planned)
      ? timeline.points.filter(point => point.progressPct !== null && isValidReportDate(point.date))
      : buildDailyProgressHistory(planned, serviceReports, {
          manualProgressPct: project.manualProgressPct,
          forceManualProgress: project.forceManualProgress,
          manualProgressHistory: manualHistoryByProject.get(projectId) ?? [],
          currentDate: project.updatedAt ?? new Date()
        });

    result.set(projectId, {
      project,
      plannedServices: planned,
      progress,
      progressHistory,
      dailyProgressHistory,
      // Recortes calculados pelos RDOs não substituem o percentual manual escolhido.
      progressSlices: includeSlices && !project.forceManualProgress
        ? measureRequestStage('progress.slices', () => buildProgressSlices(planned, serviceReports, { ...progressOptions, startDate: project.startDate })) : null,
      ...revision
    });
  }
  return result;
}

function workedDaysDetails(project, source = {}, {
  currentOnly = false, includeRevision = false, startDate = project.startDate, manualProgressHistory = []
} = {}) {
  const details = buildWorkedDaysProgress({ ...source, plannedCollaborators: project.plannedCollaborators });
  const manualOptions = { startDate, forceManualProgress: true, manualProgressPct: project.manualProgressPct,
    manualProgressHistory, currentDate: project.updatedAt ?? new Date() };
  return {
    progress: withManualProgress(details.progress, project),
    dailyProgressHistory: currentOnly ? [] : project.forceManualProgress
      ? buildDailyProgressHistory([], [], manualOptions) : details.dailyProgressHistory,
    progressHistory: currentOnly ? [] : project.forceManualProgress
      ? buildProgressHistory([], [], manualOptions) : compactWeeklyProgressHistory(details.dailyProgressHistory, { startDate }),
    progressSlices: null,
    ...(includeRevision ? { progressRevision: progressSourceRevision({
      model: 'WORKED_DAYS', startDate, plannedDays: source.plannedDays, plannedCollaborators: project.plannedCollaborators,
      forceManualProgress: project.forceManualProgress ?? false,
      ...(project.forceManualProgress ? { manualProgressPct: project.manualProgressPct,
        manualProgressHistory, updatedAt: project.updatedAt } : {}),
      reports: (source.reports ?? []).map(report => ({ id: report.id, date: report.reportDate,
        collaborators: reportAllCollaboratorIds(report).sort() }))
    }, { unorderedArrays: ['reports'] }) } : {})
  };
}

export async function computeProjectProgressDetails(projectId, options = {}) {
  const details = (await computeProgressDetailsForProjects([projectId], options)).get(projectId);
  if (!details) throw new Error('Projeto não encontrado.');
  return details;
}

// O recorte conserva as metas do escopo/equipamento escolhido e conta somente medições
// finalizadas dentro da janela informada no painel de divisões.
export function selectDivisionPlannedServices(allPlanned, divisionKey) {
  const [kind, scopeName, equipmentKey] = JSON.parse(divisionKey);
  if (kind === 'DATE') return allPlanned;
  return allPlanned.filter(service => (service.scopeName?.trim() || null) === scopeName)
    .map(service => kind === 'EQUIPMENT'
      ? { ...service, systems: service.systems.filter(system =>
        systemNameKey(system.projectSystem?.equipment) === equipmentKey) }
      : service)
    .filter(service => service.systems.length > 0);
}

export async function computeDivisionProgressDetails(projectId, division, {
  currentOnly = false, includeRevision = false, database = prisma, servicesByProject: preloadedServices
} = {}) {
  const [project, allPlanned, servicesByProject] = await Promise.all([
    database.project.findUnique({ where: { id: projectId }, select: {
      id: true, startDate: true, clientSegment: true, mobilizationDate: true,
      workdayHours: true, weekendWorkdayHours: true, offshore: true,
      progressModel: true, plannedCollaborators: true,
      laborSleepModeByCollaborator: true, proposalPercentage: true, trackingDivisions: true
    } }),
    database.projectPlannedService.findMany({ where: { projectId }, orderBy: { order: 'asc' },
      include: { systems: { orderBy: { order: 'asc' }, include: { projectSystem: true } } } }),
    preloadedServices ?? loadReportServicesByProject([projectId], { database })
  ]);
  if (!project) throw new Error('Projeto não encontrado.');
  if (project.progressModel === 'WORKED_DAYS') {
    const source = (await loadWorkedDaysSources([project], database)).get(projectId) ?? {};
    const selectedSource = { plannedDays: scaleProposalValue(division.plannedDays, project.proposalPercentage),
      reports: (source.reports ?? []).filter(report => dateInDivision(report.reportDate, division)) };
    return { project, plannedServices: allPlanned,
      ...workedDaysDetails({ ...project, ...division }, selectedSource, { currentOnly, includeRevision,
        startDate: division.startDate, manualProgressHistory: division.manualProgressHistory ?? [] }) };
  }
  const plannedServices = consideredPlannedServices(selectDivisionPlannedServices(allPlanned, division.key), project.proposalPercentage);
  const reports = (servicesByProject.get(projectId) ?? []).filter(service => dateInDivision(service.reportDate, division));
  const options = { includeHistory: !currentOnly && !division.forceManualProgress, includeUnmatched: JSON.parse(division.key)[0] === 'DATE',
    referencePlannedServices: consideredPlannedServices(allPlanned, project.proposalPercentage), divisionKey: division.key,
    trackingDivisions: [...(project.trackingDivisions ?? []).filter(row => row.key !== division.key), division] };
  const timeline = buildProgressTimeline(plannedServices, reports, options);
  const scopeProgress = buildProgress(plannedServices, timeline.realizedByType, options);
  const progress = withManualProgress(scopeProgress, division);
  const useManualHistory = progress.progressMethod === 'MANUAL';
  return {
    project, plannedServices, progress,
    progressHistory: currentOnly ? [] : useManualHistory
      ? buildProgressHistory(plannedServices, reports, { ...division,
          currentDate: division.manualProgressHistory?.at(-1)?.recordedAt ?? new Date() })
      : weeklyHistory(timeline.points, division.startDate),
    progressSlices: null,
    ...(includeRevision ? { progressRevision: progressSourceRevision({
      projectId, proposalPercentage: project.proposalPercentage, allPlanned, reports, division, trackingDivisions: options.trackingDivisions
    }, { unorderedArrays: ['reports'] }) } : {})
  };
}

// Recortes de avanço (escopo e/ou equipamento do cliente) de um projeto; null quando não há o
// que filtrar. O ritmo semanal é montado por quem conhece as datas do cronograma.
export async function computeProgressSlicesForProject(projectId) {
  const progressProject = await prisma.project.findUnique({ where: { id: projectId }, select: { progressModel: true } });
  if (progressProject?.progressModel === 'WORKED_DAYS') return null;
  const plannedServices = await prisma.projectPlannedService.findMany({
    where: { projectId },
    orderBy: [{ order: 'asc' }],
    include: { systems: { orderBy: [{ order: 'asc' }], include: { projectSystem: true } } }
  });
  if (!splitPlannedServices(plannedServices)) return null;

  const [project, servicesByProject] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { startDate: true, proposalPercentage: true, trackingDivisions: true } }),
    loadReportServicesByProject([projectId])
  ]);
  return buildProgressSlices(consideredPlannedServices(plannedServices, project?.proposalPercentage), servicesByProject.get(projectId) ?? [], {
    startDate: project?.startDate ?? null, trackingDivisions: project?.trackingDivisions ?? []
  });
}

// Avanço detalhado de um projeto (endpoint do modal do cronograma).
export async function computeProjectProgress(projectId) {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!project) throw new Error('Projeto não encontrado.');
  const map = await computeProgressForProjects([projectId]);
  return map.get(projectId) ?? { hasScope: false, progressPct: null, progressMethod: null, services: [] };
}
