export const EFETIVO_SECTIONS = ['visao-geral', 'calendario', 'colaboradores', 'disponibilidade', 'quadro-equipes', 'evolucao', 'produtividade', 'conferencia', 'transporte', 'administracao'] as const;
export type EfetivoPlanningSection = typeof EFETIVO_SECTIONS[number];

export function parsePlanningSection(value: string | null): EfetivoPlanningSection {
  if (value === 'simulacoes') return 'disponibilidade';
  return EFETIVO_SECTIONS.includes(value as EfetivoPlanningSection) ? value as EfetivoPlanningSection : 'visao-geral';
}

const PARAMS_BY_SECTION: Record<EfetivoPlanningSection, string[]> = {
  'visao-geral': ['date', 'funcao'],
  calendario: ['date', 'view', 'funcao', 'dia'],
  // cadastrarAusencia/tipo/de/ate: link do aviso da conferência de alocação abre o cadastro preenchido.
  colaboradores: ['date', 'funcao', 'search', 'colaborador', 'ausencia', 'ano', 'cadastrarAusencia', 'tipo', 'de', 'ate'],
  disponibilidade: ['date', 'final', 'funcao', 'disponibilidadeView'],
  'quadro-equipes': ['date', 'funcao'],
  evolucao: ['projeto', 'busca', 'pagina', 'faseProjeto'],
  produtividade: ['ano', 'ateMes', 'colaborador'],
  transporte: [],
  conferencia: ['semana', 'mostrar', 'agrupar', 'q', 'visao', 'mes'],
  administracao: ['adminTab']
};

// Mantém o período de disponibilidade enquanto o usuário navega entre as
// seções do módulo, mesmo quando a seção atual não usa esses parâmetros.
const PERSISTENT_MODULE_PARAMS = ['date', 'final', 'disponibilidadeView'];

export function setPlanningSectionParams(current: URLSearchParams, section: EfetivoPlanningSection) {
  const next = new URLSearchParams(current);
  if (section === 'visao-geral') next.delete('section');
  else next.set('section', section);
  const allowed = new Set(['section', ...PERSISTENT_MODULE_PARAMS, ...PARAMS_BY_SECTION[section]]);
  for (const key of [...next.keys()]) if (!allowed.has(key)) next.delete(key);
  return next;
}

export function planningSectionHomeParams(current: URLSearchParams, section: EfetivoPlanningSection) {
  const next = setPlanningSectionParams(current, section);
  for (const key of ['projeto', 'dia', 'ausencia', 'adminTab', 'cadastrarAusencia', 'tipo', 'de', 'ate']) next.delete(key);
  if (section === 'colaboradores') next.delete('colaborador');
  return next;
}
