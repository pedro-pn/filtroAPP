// Parâmetros de URL da Conferência de alocação (visão, filtro, agrupamento, semana e mês).
// Módulo pequeno de propósito: a página do Efetivo lê a URL sem carregar a apresentação
// inteira da conferência, que só vem com as telas dela.

export type ReviewShowFilter = 'all' | 'pend' | 'todo' | 'gps';
export type ReviewGroupMode = 'proj' | 'name';
export type ReviewViewMode = 'semana' | 'mes' | 'locais';

const DAY_MS = 86400000;

function utc(dateKey: string) {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export function parseShowFilter(value: string | null): ReviewShowFilter {
  return value === 'pend' || value === 'todo' || value === 'gps' ? value : 'all';
}

// "Por nome" é o padrão; "Por projeto" é opcional.
export function parseGroupMode(value: string | null): ReviewGroupMode {
  return value === 'proj' ? 'proj' : 'name';
}

export function parseViewMode(value: string | null): ReviewViewMode {
  return value === 'mes' || value === 'locais' ? value : 'semana';
}

export function parseYearMonth(value: string | null, fallbackDate: string) {
  if (value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value;
  return fallbackDate.slice(0, 7);
}

export function mondayOf(dateKey: string) {
  const date = utc(dateKey);
  const weekday = date.getUTCDay();
  const offset = weekday === 0 ? 6 : weekday - 1;
  return new Date(date.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
}

export function addWeeks(weekStart: string, weeks: number) {
  return new Date(utc(weekStart).getTime() + weeks * 7 * DAY_MS).toISOString().slice(0, 10);
}

export function todaySaoPaulo(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// Por padrão abre a última semana encerrada, que é a que o responsável confere.
export function defaultWeekStart(now = new Date()) {
  return addWeeks(mondayOf(todaySaoPaulo(now)), -1);
}

export function parseWeekStart(value: string | null, now = new Date()) {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utc(value).getTime())) return mondayOf(value);
  return defaultWeekStart(now);
}
