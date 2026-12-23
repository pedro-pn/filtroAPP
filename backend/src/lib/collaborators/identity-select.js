// Identificação do colaborador em relatórios e projetos: o que as telas e os
// documentos mostram. Os demais dados do cadastro ficam nos módulos que os usam.
export const collaboratorIdentitySelect = {
  id: true, code: true, name: true, jobRoleId: true, isActive: true, jobRole: true
};

// A mesma identificação, a partir de um cadastro já carregado. `role` e
// `currentRoleName` são o nome do cargo atual (ver withCurrentJobRole).
export function collaboratorIdentity({ id, code, name, jobRoleId, isActive, jobRole, currentRoleName, role }) {
  return { id, code, name, jobRoleId, isActive, jobRole, currentRoleName, role };
}
