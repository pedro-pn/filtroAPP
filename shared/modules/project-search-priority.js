// Prioridade do projeto numa busca de relatórios. Quem digita "5000" procura o projeto 5000: ele vem antes dos
// relatórios de outros projetos que só citam 5000 em algum campo (volume, CNPJ, descrição). Depois vêm os projetos cujo
// código começa pelo termo ("50" → 5000…5099) e, por fim, o resto, na ordem escolhida na tela.

function compact(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

export const PROJECT_SEARCH_PRIORITY = Object.freeze({ EXACT_CODE: 0, CODE_PREFIX: 1, OTHER: 2 });

/** 0 = código igual a um termo da busca; 1 = código começa pelo termo; 2 = demais. */
export function projectSearchPriority(projectCode, searchTerm) {
  const code = compact(projectCode);
  if (!code) return PROJECT_SEARCH_PRIORITY.OTHER;
  const tokens = String(searchTerm ?? '').trim().split(/\s+/).map(compact).filter(Boolean);
  if (tokens.some(token => token === code)) return PROJECT_SEARCH_PRIORITY.EXACT_CODE;
  if (tokens.some(token => code.startsWith(token))) return PROJECT_SEARCH_PRIORITY.CODE_PREFIX;
  return PROJECT_SEARCH_PRIORITY.OTHER;
}

/** Ordena (estável) pela prioridade do projeto na busca, mantendo a ordem de entrada dentro de cada nível. */
export function sortBySearchedProject(items, searchTerm, projectCodeOf = item => item?.project?.code) {
  if (!String(searchTerm ?? '').trim()) return items;
  return items
    .map((item, index) => ({ item, index, priority: projectSearchPriority(projectCodeOf(item), searchTerm) }))
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
    .map(entry => entry.item);
}
