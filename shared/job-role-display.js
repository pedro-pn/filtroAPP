const ROMAN_LEVEL_SUFFIX = /\s+([IVXLCDM]+)$/iu;
const FIRST_LEVEL_SUFFIX = /\s+I$/iu;
// O Conecta publica a variante habilitada para embarque como "<cargo> – Onshore/Offshore".
// Aceita hífen, travessão ou parênteses para não depender da grafia exata.
const OFFSHORE_SUFFIX = /\s*(?:[-–—]\s*|\(\s*)on\s*-?\s*shore\s*\/\s*off\s*-?\s*shore\s*\)?$/iu;

function normalizedName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function comparableKey(value) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ');
}

function withoutOffshoreSuffix(name) {
  return name.replace(OFFSHORE_SUFFIX, '').trim() || name;
}

/** Cargo com a marcação Onshore/Offshore: o colaborador está habilitado para embarque. */
export function isOffshoreJobRole(value) {
  return OFFSHORE_SUFFIX.test(normalizedName(value));
}

/**
 * Cargo sem a marcação Onshore/Offshore, mantendo o nível. O nível I explícito equivale ao
 * cargo sem numeral ("Encarregado de Operações I – Onshore/Offshore" = "Encarregado de Operações").
 */
export function jobRoleBaseName(value) {
  const name = normalizedName(value);
  if (!name) return '';
  const base = withoutOffshoreSuffix(name);
  return base.replace(FIRST_LEVEL_SUFFIX, '').trim() || base;
}

export function jobRoleBaseKey(value) {
  return comparableKey(jobRoleBaseName(value));
}

/** Família do cargo: sem a marcação Onshore/Offshore e sem o nível (I, II, III...). */
export function jobRoleFamilyName(value) {
  const name = normalizedName(value);
  if (!name) return '';
  const base = withoutOffshoreSuffix(name);
  return base.replace(ROMAN_LEVEL_SUFFIX, '').trim() || base;
}

export function jobRoleFamilyKey(value) {
  return comparableKey(jobRoleFamilyName(value));
}

function groupBy(jobRoles, { keyOf, nameOf, keyField }) {
  const groups = new Map();
  for (const role of jobRoles) {
    const key = keyOf(role.name);
    if (!key) continue;
    const current = groups.get(key);
    if (current) {
      current.roleIds.push(role.id);
      current.isOperational ||= role.isOperational;
      continue;
    }
    // O primeiro cargo da ordem representa o grupo, como em capacity.js (roleGroups).
    groups.set(key, { ...role, name: nameOf(role.name), [keyField]: key, roleIds: [role.id] });
  }
  return [...groups.values()];
}

export function groupJobRoles(jobRoles = []) {
  return groupBy(jobRoles, { keyOf: jobRoleFamilyKey, nameOf: jobRoleFamilyName, keyField: 'familyKey' });
}

/** Agrupa o cargo com a variante Onshore/Offshore do mesmo nível (filtros por cargo exato). */
export function groupJobRoleVariants(jobRoles = []) {
  return groupBy(jobRoles, { keyOf: jobRoleBaseKey, nameOf: jobRoleBaseName, keyField: 'baseKey' });
}

/** Ids dos cargos equivalentes ao informado (ele mesmo e a variante Onshore/Offshore). */
export function jobRoleVariantIds(jobRoles = [], jobRoleId) {
  const selected = jobRoles.find(role => role.id === jobRoleId);
  if (!selected) return jobRoleId ? [jobRoleId] : [];
  const key = jobRoleBaseKey(selected.name);
  return jobRoles.filter(role => jobRoleBaseKey(role.name) === key).map(role => role.id);
}
