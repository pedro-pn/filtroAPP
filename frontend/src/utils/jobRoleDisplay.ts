import { groupJobRoleVariants, jobRoleFamilyKey, jobRoleFamilyName } from '../../../shared/job-role-display.js';

// Regra única de nomes de cargo (família, nível e marcação Onshore/Offshore) compartilhada com o backend.
export { groupJobRoleVariants, isOffshoreJobRole, jobRoleBaseKey, jobRoleBaseName, jobRoleFamilyKey, jobRoleFamilyName, jobRoleVariantIds } from '../../../shared/job-role-display.js';

export function groupJobRoles<T extends { id: string; name: string; isOperational: boolean; hasOperationalCollaborators?: boolean; isAvailableInWorkforce?: boolean }>(roles: T[]) {
  const groups = new Map<string, T & { name: string; familyKey: string; familyRoleIds: string[] }>();
  for (const role of roles) {
    const familyKey = jobRoleFamilyKey(role.name);
    const current = groups.get(familyKey);
    if (current) {
      current.familyRoleIds.push(role.id);
      current.isOperational ||= role.isOperational;
      current.hasOperationalCollaborators ||= role.hasOperationalCollaborators;
      current.isAvailableInWorkforce ||= role.isAvailableInWorkforce;
    } else {
      groups.set(familyKey, { ...role, name: jobRoleFamilyName(role.name), familyKey, familyRoleIds: [role.id] });
    }
  }
  return [...groups.values()];
}

/** Opções de filtro por cargo: o cargo e a variante Onshore/Offshore do mesmo nível viram uma opção só. */
export function jobRoleFilterOptions<T extends { id: string; name: string; isOperational?: boolean }>(roles: T[]) {
  return groupJobRoleVariants(roles);
}
