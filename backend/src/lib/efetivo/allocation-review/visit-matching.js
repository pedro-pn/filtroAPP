import { SEDE_OMIE_CODES, SEDE_OPERATIONAL_CODES } from '../../acompanhamento/sede-cost-centers.js';

/*
 * Casa o nome digitado numa visita técnica com as missões cadastradas depois dela. Regra pura.
 *
 * Automático só quando é claro: uma única missão nova contém todas as palavras digitadas e ao
 * menos uma delas identifica o cliente ou a obra (cidade ou tipo de serviço sozinhos não bastam).
 * O resto vira sugestão para a pessoa confirmar.
 */

const DAY_MS = 86400000;
export const AUTO_LINK_MAX_DAYS = 180;
const MAX_SUGGESTIONS = 3;
const SEDE_CODES = new Set([...SEDE_OMIE_CODES, ...SEDE_OPERATIONAL_CODES]);

const IGNORED = new Set([
  'a', 'as', 'o', 'os', 'e', 'de', 'da', 'das', 'do', 'dos', 'em', 'no', 'na', 'nos', 'nas', 'para', 'com',
  'sa', 'ltda', 'eireli', 'me', 'epp', 'cia', 'visita', 'tecnica', 'projeto', 'obra', 'missao', 'cliente'
]);
const GENERIC = new Set([
  'limpeza', 'quimica', 'flushing', 'filtragem', 'filtracao', 'oleo', 'hidraulico', 'hidraulica', 'tubulacao',
  'tubulacoes', 'linha', 'linhas', 'sistema', 'servico', 'servicos', 'manutencao', 'inspecao', 'teste', 'hidrostatico',
  'desidratacao', 'tanque', 'turbina', 'caldeira', 'equipamento', 'equipamentos', 'locacao', 'parada', 'usina',
  'industria', 'industrial', 'industrias', 'comercio', 'brasil', 'unidade', 'fabrica', 'planta', 'novo', 'nova',
  'norte', 'sul', 'leste', 'oeste', 'porto', 'grupo', 'engenharia', 'empresa'
]);

export function normalizeVisitName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\bs[./]\s*a\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

function tokens(value) {
  return [...new Set(normalizeVisitName(value).split(' ').filter(token => token.length > 1 && !IGNORED.has(token)))];
}

function matchProject(words, project) {
  const code = normalizeVisitName(project.code);
  const locations = new Set(tokens([project.location, ...(project.additionalWorkLocations || [])].join(' ')));
  const identity = new Set(tokens(`${project.name || ''} ${project.clientName || ''}`));
  const matched = words.filter(word => word === code || identity.has(word) || locations.has(word));
  // Palavra que também é o local da obra não identifica o cliente ("Santos", "Itajaí").
  const identified = matched.some(word => word === code || (identity.has(word) && !locations.has(word) && !GENERIC.has(word)));
  return { ratio: words.length ? matched.length / words.length : 0, identified };
}

// Início do dia em São Paulo (UTC-3).
function startOfDay(dateKey) {
  return Date.parse(`${dateKey}T03:00:00.000Z`);
}

/*
 * visit = { name, firstDay, lastDay (AAAA-MM-DD), dismissedProjectIds[] }
 * projects = [{ id, code, name, clientName, location, additionalWorkLocations, createdAt, isActive, deletedAt, managerOnly }]
 */
export function matchVisit(visit, projects) {
  const words = tokens(visit.name);
  const dismissed = new Set(visit.dismissedProjectIds || []);
  const candidates = projects
    .filter(project => project.isActive && !project.deletedAt && !project.managerOnly
      && !SEDE_CODES.has(String(project.code || '').trim())
      && !dismissed.has(project.id)
      && new Date(project.createdAt).getTime() >= startOfDay(visit.firstDay))
    .map(project => ({ project, ...matchProject(words, project) }))
    .filter(item => item.identified && item.ratio >= 0.5)
    .sort((a, b) => b.ratio - a.ratio || String(a.project.code).localeCompare(String(b.project.code)));
  const complete = candidates.filter(item => item.ratio === 1);
  const limit = startOfDay(visit.lastDay) + AUTO_LINK_MAX_DAYS * DAY_MS;
  const auto = complete.length === 1 && new Date(complete[0].project.createdAt).getTime() <= limit
    ? complete[0].project
    : null;
  return { auto, suggestions: candidates.slice(0, MAX_SUGGESTIONS).map(item => item.project) };
}
