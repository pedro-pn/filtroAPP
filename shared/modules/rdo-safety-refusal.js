// Recusa de serviço por segurança no RDO (direito de recusa).
// Gravada em Report.specialConditions como `safetyRefusal` (marcação) + `safetyRefusals` (lista).
// Cada recusa guarda o serviço, quem recusou (snapshot {id, name}) e o relato obrigatório.
// Este módulo é a regra única usada pelo formulário, pelo servidor, pelo DOCX e pela API.

export const SAFETY_REFUSAL_SERVICE_TYPES = Object.freeze(['limpeza', 'pressao', 'flushing', 'filtragem', 'mecanica', 'inibicao', 'outro']);

export const SAFETY_REFUSAL_SERVICE_LABELS = Object.freeze({
  limpeza: 'Limpeza química',
  pressao: 'Teste de pressão',
  flushing: 'Flushing',
  filtragem: 'Filtragem',
  mecanica: 'Limpeza mecânica',
  inibicao: 'Inibição',
  outro: 'Outro serviço'
});

export const SAFETY_REFUSAL_LIMITS = Object.freeze({ items: 20, serviceName: 120, reason: 2000 });

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function isSafetyRefusalServiceType(value) {
  return SAFETY_REFUSAL_SERVICE_TYPES.includes(value);
}

export function safetyRefusalServiceLabel(item) {
  const data = record(item);
  if (data.serviceType === 'outro') return text(data.serviceName) || SAFETY_REFUSAL_SERVICE_LABELS.outro;
  return SAFETY_REFUSAL_SERVICE_LABELS[data.serviceType] || text(data.serviceName);
}

export function safetyRefusalCollaboratorIds(item) {
  const collaborators = Array.isArray(record(item).collaborators) ? record(item).collaborators : [];
  return [...new Set(collaborators.map(collaborator => text(record(collaborator).id)).filter(Boolean))];
}

// Equipe do relatório: diurna + noturna (quando houve turno noturno).
export function safetyRefusalTeamIds(collaboratorIds, specialConditions) {
  const special = record(specialConditions);
  const night = record(special.noturnoDetails);
  const nightIds = special.noturno === true || night.enabled === true
    ? (Array.isArray(night.collaboratorIds) ? night.collaboratorIds : [])
    : [];
  return [...new Set([...(Array.isArray(collaboratorIds) ? collaboratorIds : []), ...nightIds].filter(id => typeof id === 'string' && id))];
}

// Leitura defensiva do que está gravado: relatórios antigos não têm o bloco.
export function readSafetyRefusals(specialConditions) {
  const special = record(specialConditions);
  if (special.safetyRefusal !== true || !Array.isArray(special.safetyRefusals)) return [];
  return special.safetyRefusals.map(record).map(item => ({
    id: text(item.id),
    serviceType: isSafetyRefusalServiceType(item.serviceType) ? item.serviceType : 'outro',
    serviceName: safetyRefusalServiceLabel(item),
    collaborators: (Array.isArray(item.collaborators) ? item.collaborators : [])
      .map(record)
      .map(collaborator => ({ id: text(collaborator.id), name: text(collaborator.name) }))
      .filter(collaborator => collaborator.id || collaborator.name),
    reason: text(item.reason)
  })).filter(item => item.reason);
}

// Primeiro problema da lista, na ordem em que os campos aparecem no formulário.
// `teamIds` é opcional: sem ele, não confere se quem recusou está na equipe.
export function safetyRefusalIssue(items, options = {}) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return { index: 0, field: 'items', message: 'Adicione ao menos uma recusa de serviço.' };
  if (list.length > SAFETY_REFUSAL_LIMITS.items) {
    return { index: SAFETY_REFUSAL_LIMITS.items, field: 'items', message: `Registre no máximo ${SAFETY_REFUSAL_LIMITS.items} recusas por relatório.` };
  }
  const team = Array.isArray(options.teamIds) ? new Set(options.teamIds) : null;
  for (const [index, raw] of list.entries()) {
    const item = record(raw);
    const suffix = list.length > 1 ? ` (recusa ${index + 1})` : '';
    if (!isSafetyRefusalServiceType(item.serviceType)) return { index, field: 'serviceType', message: `Informe o serviço que não foi feito${suffix}.` };
    if (item.serviceType === 'outro' && !text(item.serviceName)) return { index, field: 'serviceName', message: `Informe qual serviço não foi feito${suffix}.` };
    if (text(item.serviceName).length > SAFETY_REFUSAL_LIMITS.serviceName) {
      return { index, field: 'serviceName', message: `O nome do serviço deve ter até ${SAFETY_REFUSAL_LIMITS.serviceName} caracteres${suffix}.` };
    }
    const collaboratorIds = safetyRefusalCollaboratorIds(item);
    if (!collaboratorIds.length) return { index, field: 'collaborators', message: `Informe quem recusou o serviço${suffix}.` };
    if (team && collaboratorIds.some(id => !team.has(id))) {
      return { index, field: 'collaborators', message: `Quem recusou o serviço precisa estar na equipe do relatório${suffix}.` };
    }
    if (!text(item.reason)) return { index, field: 'reason', message: `Explique o que ocorreu na recusa do serviço${suffix}.` };
    if (text(item.reason).length > SAFETY_REFUSAL_LIMITS.reason) {
      return { index, field: 'reason', message: `O relato deve ter até ${SAFETY_REFUSAL_LIMITS.reason} caracteres${suffix}.` };
    }
  }
  return null;
}
