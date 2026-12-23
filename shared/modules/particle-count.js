// Contagem de partículas (feature 045): regras únicas do formulário do RDO, do servidor e do RCPU.
//
// - normaliza o que a leitura (IA) devolveu de um ticket do contador (Parker LCM30/LCM20);
// - confere o ticket sem IA, recalculando o código de cada faixa a partir da contagem (NAS 1638 por faixa
//   diferencial em 100 mL; ISO 4406 por contagem acumulada por mL) e o resultado a partir dos códigos;
// - escolhe a contagem inicial e a final do serviço e gera os avisos;
// - formata a classe NAS acima de 12 (o contador imprime 99) como ">12".

export const PARTICLE_STANDARDS = Object.freeze({ NAS: 'NAS1638', ISO: 'ISO4406' });
export const PARTICLE_STANDARD_LABELS = Object.freeze({ NAS1638: 'NAS 1638', ISO4406: 'ISO 4406' });
export const NAS_SIZES = Object.freeze(['4-6', '6-14', '14-21', '21-38', '38-70', '>70']);
export const ISO_SIZES = Object.freeze(['>4', '>6', '>14', '>21', '>38', '>70']);
export const PARTICLE_COUNT_MODES = Object.freeze({ AUTO: 'automatico', MANUAL: 'manual' });

const TEXT_LIMIT = 80;
// Contagem a até 1% de um limite de classe: o contador classifica pela contagem bruta e imprime o valor arredondado.
const BOUNDARY_TOLERANCE = 0.01;

// NAS 1638: classes 00, 0, 1…12; limite máximo (inclusivo) de partículas por 100 mL em cada faixa.
export const NAS_CLASSES = Object.freeze(['00', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
export const NAS_LIMITS = Object.freeze({
  '6-14': Object.freeze([125, 250, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000, 512000, 1024000]),
  '14-21': Object.freeze([22, 44, 89, 178, 356, 712, 1425, 2850, 5700, 11400, 22800, 45600, 91200, 182400]),
  '21-38': Object.freeze([4, 8, 16, 32, 63, 126, 253, 506, 1012, 2025, 4050, 8100, 16200, 32400]),
  '38-70': Object.freeze([1, 2, 3, 6, 11, 22, 45, 90, 180, 360, 720, 1440, 2880, 5760]),
  '>70': Object.freeze([0, 0, 1, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024])
});
export const NAS_ABOVE_12 = '99';

// ISO 4406: código R quando a contagem por mL está em (limite[R-1], limite[R]].
export const ISO_LIMITS_PER_ML = Object.freeze([
  0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.3, 2.5, 5, 10, 20, 40, 80, 160, 320, 640, 1300, 2500, 5000, 10000,
  20000, 40000, 80000, 160000, 320000, 640000, 1300000, 2500000
]);
// Os mesmos limites em partículas por 100 mL (como o ticket imprime), em inteiros, sem conta de ponto flutuante.
const ISO_LIMITS_PER_100ML = Object.freeze(ISO_LIMITS_PER_ML.map(limit => Math.round(limit * 100)));

function text(value, limit = TEXT_LIMIT) {
  if (value == null) return null;
  const clean = String(value).replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, limit) : null;
}

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

// ── Normalização ──

export function parseParticleCount(value) {
  const raw = text(value, 20);
  if (!raw || /^-+$/.test(raw)) return { count: null, estimated: false };
  const estimated = /e\s*$/i.test(raw);
  const digits = raw.replace(/e\s*$/i, '').replace(/[\s.,]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return { count: null, estimated };
  const count = Number(digits);
  return { count: count < 100_000_000 ? count : null, estimated };
}

export function parseParticleCode(value) {
  const raw = text(value, 12);
  if (!raw) return { code: null, estimated: false, above: false };
  if (/^-+$/.test(raw)) return { code: '--', estimated: false, above: false };
  const estimated = /e\s*$/i.test(raw);
  // O LCM30 marca com ">" o código de faixa com poucas partículas (ex.: ">8"): é impresso assim e sai assim no RCPU.
  const above = /^\s*>/.test(raw);
  const body = raw.replace(/e\s*$/i, '').replace(/\s/g, '').replace(/^>/, '');
  if (!/^\d{1,2}$/.test(body)) return { code: null, estimated, above };
  return { code: normalizeClassDigits(body), estimated, above };
}

function normalizeClassDigits(value) {
  // "00" é uma classe NAS própria; "06" digitado ou lido vale 6.
  if (value === '00') return '00';
  return String(Number(value));
}

export function normalizeParticleSize(value) {
  const raw = text(value, 20);
  if (!raw) return { size: null, estimated: false };
  const compact = raw.toLowerCase().replace(/um\(c\)|\(c\)/g, '').replace(/\s/g, '').replace(/[–—]/g, '-');
  // Faixa, o "µ" do LCM20 (ou o que a leitura faz dele: "u", "p", "um") e, às vezes, o "e" de estimado. Em papel térmico
  // gasto o "e" sai como "s" na leitura ("38-70µs"), então "s" também vale como "e".
  const match = compact.match(/^(>?\d+(?:-\d+)?)(µm|μm|um|µ|μ|u|p)?([a-z])?$/);
  if (!match) return { size: null, estimated: false };
  const known = [...NAS_SIZES, ...ISO_SIZES].find(size => size === match[1]);
  return { size: known || null, estimated: /^[es]$/.test(match[3] || '') };
}

export function parseTicketDate(value) {
  const raw = text(value, 20);
  if (!raw) return null;
  const match = raw.match(/^(\d{1,2})[\s/.-]+(\d{1,2})[\s/.-]+(\d{2}|\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseTicketTime(value) {
  const raw = text(value, 12);
  if (!raw) return null;
  const match = raw.match(/^(\d{1,2})\s*[:.h]\s*(\d{2})/i);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${match[2]}`;
}

function parseStandard(value, rows) {
  const raw = text(value, 40) || '';
  if (/nas/i.test(raw)) return PARTICLE_STANDARDS.NAS;
  if (/iso/i.test(raw)) return PARTICLE_STANDARDS.ISO;
  // Outra norma impressa (ex.: "AS4059F (dpc)", com as mesmas faixas do NAS): não é NAS nem ISO, não deduz pelas faixas.
  if (/[a-z]/i.test(raw)) return null;
  // LCM20 não imprime "Standard": a forma das faixas diz a norma.
  // ">70" existe nas duas normas; as outras faixas decidem.
  const sizes = rows.map(row => row.size).filter(Boolean);
  const nas = sizes.some(size => !ISO_SIZES.includes(size));
  const iso = sizes.some(size => !NAS_SIZES.includes(size));
  if (nas !== iso) return nas ? PARTICLE_STANDARDS.NAS : PARTICLE_STANDARDS.ISO;
  return null;
}

function parseResult(value, standard) {
  const raw = text(value, 20);
  if (!raw) return null;
  if (standard === PARTICLE_STANDARDS.ISO) {
    const parts = raw.replace(/\s/g, '').split('/');
    if (parts.length !== 3 || parts.some(part => !/^>?\d{1,2}$/.test(part))) return null;
    return parts.map(part => `${part.startsWith('>') ? '>' : ''}${Number(part.replace('>', ''))}`).join('/');
  }
  const body = raw.replace(/^nas\s*(class(e)?)?\s*/i, '').replace(/\s/g, '');
  if (!/^\d{1,2}$/.test(body)) return null;
  return normalizeClassDigits(body);
}

/** Normaliza o que a leitura devolveu de um ticket (todos os campos chegam como texto ou null). */
export function normalizeTicket(raw, index = 0) {
  const source = record(raw);
  const rows = (Array.isArray(source.rows) ? source.rows : []).slice(0, 8).map(item => {
    const row = record(item);
    const size = normalizeParticleSize(row.size);
    const count = parseParticleCount(row.count);
    const code = parseParticleCode(row.code);
    return {
      size: size.size,
      count: count.count,
      countEstimated: count.estimated || size.estimated,
      code: code.code,
      codeEstimated: code.estimated || size.estimated,
      codeAbove: code.above
    };
  }).filter(row => row.size);
  const standard = parseStandard(source.standard, rows);
  const testNumber = text(source.testNumber, 20)?.replace(/\D/g, '') || null;
  return {
    index,
    instrument: text(source.instrument),
    serialNumber: text(source.serialNumber, 40),
    testNumber,
    testId: text(source.testId),
    date: parseTicketDate(source.date),
    time: parseTicketTime(source.time),
    standard,
    result: parseResult(source.result, standard),
    moisture: text(source.moisture, 40),
    rows,
    raw: {
      date: text(source.date, 20),
      time: text(source.time, 12),
      standard: text(source.standard, 40),
      result: text(source.result, 20)
    }
  };
}

// ── Códigos e conferência ──

export function nasCodeForCount(size, count) {
  const limits = NAS_LIMITS[size];
  if (!limits || count == null) return null;
  const index = limits.findIndex(limit => count <= limit);
  return index >= 0 ? NAS_CLASSES[index] : NAS_ABOVE_12;
}

export function isoCodeForCount(countPer100ml) {
  if (countPer100ml == null) return null;
  const index = ISO_LIMITS_PER_100ML.findIndex(limit => countPer100ml <= limit);
  return index >= 0 ? String(index) : null;
}

function nasRank(code) {
  if (code === NAS_ABOVE_12) return NAS_CLASSES.length;
  const index = NAS_CLASSES.indexOf(code);
  return index >= 0 ? index : null;
}

function nearBoundary(count, limits) {
  return limits.some(limit => limit > 0 && Math.abs(count - limit) <= Math.max(1, limit * BOUNDARY_TOLERANCE));
}

function codeDistance(expected, read, ranks) {
  const a = ranks(expected);
  const b = ranks(read);
  return a != null && b != null ? Math.abs(a - b) : Infinity;
}

// Os contadores não seguem a tabela à risca: em tickets reais (avaliação de 22/12/2026) o LCM30 imprime, às vezes, o
// código vizinho do que a contagem impressa dá (1 classe; 2 nos códigos marcados com ">" ou "e"), e o LCM20 imprime
// classes por faixa que não saem das contagens. A conferência contagem × código só pega erro grosseiro de leitura
// (dígito a mais ou a menos muda ~3 classes); o que preenche o formulário, o resultado, é conferido à risca contra os
// códigos impressos nas faixas.
function codeTolerance(row) {
  return row.codeAbove || row.codeEstimated || row.countEstimated ? 2 : 1;
}

function isLcm20(ticket) {
  return /lcm\s*-?\s*20/i.test(ticket.instrument || '');
}

function rowFor(ticket, size) {
  return ticket.rows.find(row => row.size === size) || null;
}

function checkNasRows(ticket, divergences, notes) {
  const codes = [];
  for (const size of NAS_SIZES.slice(1)) {
    const row = rowFor(ticket, size);
    if (!row || row.count == null) { divergences.push(`Faixa ${size} sem contagem legível.`); continue; }
    if (!row.code || row.code === '--') { divergences.push(`Faixa ${size} sem código legível.`); continue; }
    const expected = nasCodeForCount(size, row.count);
    if (expected !== row.code && !isLcm20(ticket)) {
      if (codeDistance(expected, row.code, nasRank) > codeTolerance(row)) {
        divergences.push(`Faixa ${size}: a contagem ${row.count} dá classe ${expected}, mas o código lido é ${row.code}.`);
        continue;
      }
      notes.push(nearBoundary(row.count, NAS_LIMITS[size]) ? `Faixa ${size} no limite da classe.` : `Faixa ${size}: código do contador vizinho da tabela.`);
    }
    codes.push({ code: row.code, estimated: row.codeEstimated });
  }
  if (divergences.length) return;
  const highest = list => list.reduce((max, item) => (nasRank(item.code) > nasRank(max) ? item.code : max), '00');
  const all = highest(codes);
  const measured = highest(codes.filter(item => !item.estimated));
  if (ticket.result == null) divergences.push('Resultado ilegível.');
  else if (ticket.result !== all && ticket.result !== measured) {
    divergences.push(`O resultado lido (${ticket.result}) não é a maior classe das faixas (${all}).`);
  }
}

function checkIsoRows(ticket, divergences, notes) {
  const codes = {};
  for (const size of ISO_SIZES) {
    const row = rowFor(ticket, size);
    const required = ['>4', '>6', '>14'].includes(size);
    if (!row || row.count == null) { if (required) divergences.push(`Faixa ${size} sem contagem legível.`); continue; }
    if (!row.code) { if (required) divergences.push(`Faixa ${size} sem código legível.`); continue; }
    const expected = isoCodeForCount(row.count);
    if (expected !== row.code) {
      if (codeDistance(expected, row.code, code => (code == null ? null : Number(code))) > codeTolerance(row)) {
        divergences.push(`Faixa ${size}: a contagem ${row.count} dá código ${expected}, mas o código lido é ${row.code}.`);
        continue;
      }
      notes.push(nearBoundary(row.count, ISO_LIMITS_PER_100ML) ? `Faixa ${size} no limite do código.` : `Faixa ${size}: código do contador vizinho da tabela.`);
    }
    codes[size] = row.code;
  }
  // Contagens ISO são acumuladas (">4" inclui ">6"…): não podem crescer com o tamanho.
  const counts = ISO_SIZES.map(size => rowFor(ticket, size)?.count).filter(count => count != null);
  if (counts.some((count, index) => index > 0 && count > counts[index - 1])) {
    divergences.push('Contagens acumuladas fora de ordem (uma faixa maior tem mais partículas que a anterior).');
  }
  if (divergences.length) return;
  const expected = ['>4', '>6', '>14'].map(size => codes[size]).join('/');
  const read = String(ticket.result || '').replace(/>/g, '');
  if (!ticket.result) divergences.push('Resultado ilegível.');
  else if (read !== expected) divergences.push(`O resultado lido (${ticket.result}) não bate com os códigos das faixas (${expected}).`);
}

/** Confere o ticket sem IA. Só ticket confirmado preenche valores e entra no relatório. */
export function checkTicket(ticket) {
  const divergences = [];
  const notes = [];
  if (!ticket || !Array.isArray(ticket.rows)) return { confirmed: false, divergences: ['Ticket ilegível.'], notes };
  if (ticket.standard === PARTICLE_STANDARDS.NAS) checkNasRows(ticket, divergences, notes);
  else if (ticket.standard === PARTICLE_STANDARDS.ISO) checkIsoRows(ticket, divergences, notes);
  else if (/[a-z]/i.test(ticket.raw?.standard || '')) {
    divergences.push(`Norma impressa (${ticket.raw.standard}) não é NAS 1638 nem ISO 4406: preencha manualmente.`);
  } else divergences.push('Norma não identificada (NAS 1638 ou ISO 4406).');
  return { confirmed: divergences.length === 0, divergences, notes };
}

// ── Inicial e final ──

export function ticketIdentity(ticket) {
  if (!ticket) return '';
  if (!ticket.testNumber && !ticket.date) {
    return `contagens:${ticket.standard}:${ticket.rows.map(row => `${row.size}=${row.count}`).join(',')}`;
  }
  const serial = String(ticket.serialNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return [serial, ticket.testNumber || '', ticket.date || '', ticket.time || ''].join('|');
}

/** Severidade para comparar contagens da mesma norma: maior = mais contaminado. */
export function ticketSeverity(ticket) {
  if (!ticket?.result) return null;
  if (ticket.standard === PARTICLE_STANDARDS.ISO) {
    return ticket.result.replace(/>/g, '').split('/').map(Number);
  }
  const rank = nasRank(ticket.result);
  return rank == null ? null : [rank];
}

function compareSeverity(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

function testNumberValue(ticket) {
  return ticket.testNumber ? Number(ticket.testNumber) : Number.POSITIVE_INFINITY;
}

function sameCounter(tickets) {
  const serials = new Set(tickets.map(ticket => String(ticket.serialNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '')).filter(Boolean));
  return serials.size <= 1;
}

function addDays(ymd, days) {
  const date = new Date(`${ymd}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatTicketDate(ymd) {
  if (!ymd) return '';
  const [year, month, day] = ymd.split('-');
  return `${day}/${month}/${year}`;
}

function normalizedSerial(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Escolhe a contagem inicial e a final entre as leituras de um serviço.
 * `entries`: [{ storagePath, ticket }] com tickets já normalizados (de todas as fotos do serviço).
 * Opções: `serviceStartDate` e `reportDate` (AAAA-MM-DD) para conferir a data impressa; `counterSerial` do contador
 * selecionado no RDO.
 */
export const MISSING_FINAL_WARNING = 'Falta a contagem final: só uma contagem foi lida.';

/**
 * Avisos a mostrar no formulário. Com o serviço ainda em andamento (não finalizado neste RDO), a falta da final é
 * esperada: a final vem da última contagem do dia em que o serviço for finalizado.
 */
export function particleCountWarnings(selection, { serviceFinalized = false } = {}) {
  const warnings = Array.isArray(selection?.warnings) ? selection.warnings : [];
  return serviceFinalized ? warnings : warnings.filter(warning => warning !== MISSING_FINAL_WARNING);
}

export function selectInitialFinal(entries, { serviceStartDate = null, reportDate = null, counterSerial = null } = {}) {
  const checked = (Array.isArray(entries) ? entries : [])
    .filter(entry => entry?.ticket)
    .map(entry => ({ ...entry, checks: checkTicket(entry.ticket) }));
  const confirmed = checked.filter(entry => entry.checks.confirmed);
  const seen = new Set();
  const unique = [];
  for (const entry of confirmed) {
    const identity = ticketIdentity(entry.ticket);
    if (seen.has(identity)) continue;
    seen.add(identity);
    unique.push(entry);
  }
  const ignored = { unconfirmed: checked.length - confirmed.length, duplicates: confirmed.length - unique.length };
  const warnings = [];
  if (!unique.length) {
    return { initial: null, final: null, intermediates: [], standard: null, orderBasis: null, warnings, ignored, fillable: false };
  }

  let orderBasis;
  let ordered;
  const tickets = unique.map(entry => entry.ticket);
  if (tickets.every(ticket => ticket.date && ticket.time)) {
    orderBasis = 'datetime';
    ordered = [...unique].sort((a, b) => `${a.ticket.date}T${a.ticket.time}`.localeCompare(`${b.ticket.date}T${b.ticket.time}`)
      || testNumberValue(a.ticket) - testNumberValue(b.ticket));
  } else if (tickets.every(ticket => ticket.testNumber) && sameCounter(tickets)) {
    orderBasis = 'testNumber';
    ordered = [...unique].sort((a, b) => testNumberValue(a.ticket) - testNumberValue(b.ticket));
  } else {
    orderBasis = 'result';
    ordered = [...unique].sort((a, b) => compareSeverity(ticketSeverity(b.ticket) || [], ticketSeverity(a.ticket) || []));
  }

  const initial = ordered[0];
  const final = ordered.length > 1 ? ordered[ordered.length - 1] : null;
  const intermediates = ordered.slice(1, -1);
  const standard = initial.ticket.standard;
  const mixed = Boolean(final && final.ticket.standard !== standard);

  if (mixed) warnings.push('A contagem inicial e a final estão em normas diferentes (NAS e ISO). Preencha os valores à mão.');
  if (!final) warnings.push(MISSING_FINAL_WARNING);
  if (final && !mixed && compareSeverity(ticketSeverity(final.ticket) || [], ticketSeverity(initial.ticket) || []) > 0) {
    warnings.push('A contagem final está maior que a inicial — confira.');
  }
  if (orderBasis === 'testNumber') warnings.push('Ordem definida pelo nº do teste: algum ticket está sem data ou hora legível.');
  if (orderBasis === 'result') warnings.push('Ordem definida pela contagem (maior = inicial): faltam data/hora e nº do teste em algum ticket.');

  const lowest = serviceStartDate ? addDays(serviceStartDate, -1) : null;
  const highest = reportDate ? addDays(reportDate, 1) : null;
  const outOfRange = ordered.filter(entry => entry.ticket.date
    && ((lowest && entry.ticket.date < lowest) || (highest && entry.ticket.date > highest)));
  if (outOfRange.length) {
    const dates = [...new Set(outOfRange.map(entry => formatTicketDate(entry.ticket.date)))].join(', ');
    warnings.push(`Data impressa fora do período do serviço (${dates}) — confira o relógio do contador.`);
  }

  const expectedSerial = normalizedSerial(counterSerial);
  if (expectedSerial) {
    const other = ordered.find(entry => entry.ticket.serialNumber && normalizedSerial(entry.ticket.serialNumber) !== expectedSerial);
    if (other) warnings.push(`O nº de série impresso (${other.ticket.serialNumber}) é diferente do contador selecionado (${counterSerial}).`);
  }

  return { initial, final, intermediates, standard, orderBasis, warnings, ignored, fillable: !mixed };
}

/** Valores NAS/ISO inicial e final a partir da escolha (a norma oposta fica vazia). */
export function particleCountFieldValues(selection) {
  const empty = { initialNas: '', finalNas: '', initialIso: '', finalIso: '' };
  if (!selection?.initial || !selection.fillable) return empty;
  const initial = selection.initial.ticket.result || '';
  const final = selection.final?.ticket.result || '';
  return selection.standard === PARTICLE_STANDARDS.ISO
    ? { ...empty, initialIso: initial, finalIso: final }
    : { ...empty, initialNas: initial, finalNas: final };
}

// ── Modo do serviço ──

const TYPED_VALUE_KEYS = [
  'contagemInicialNas', 'contagemFinalNas', 'contagemInicialIso', 'contagemFinalIso',
  'Contagem inicial NAS', 'Contagem final NAS', 'Contagem inicial ISO', 'Contagem final ISO'
];

/** Modo gravado; sem ele, serviço com NAS/ISO digitado é manual (anterior à função) e o resto é automático. */
export function resolveParticleCountMode(data) {
  const source = record(data);
  const stored = source.contagemParticulasModo;
  if (stored === PARTICLE_COUNT_MODES.AUTO || stored === PARTICLE_COUNT_MODES.MANUAL) return stored;
  return TYPED_VALUE_KEYS.some(key => String(source[key] ?? '').trim()) ? PARTICLE_COUNT_MODES.MANUAL : PARTICLE_COUNT_MODES.AUTO;
}

// ── Exibição ──

/** Classe NAS 99 (acima de 12) vira ">12"; o resto fica como está. */
export function formatParticleClass(value) {
  const raw = value == null ? '' : String(value).trim();
  if (/^0?99$/.test(raw)) return '>12';
  return raw;
}

export function formatParticleCount(count, estimated = false) {
  if (count == null) return '—';
  return `${String(count).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${estimated ? 'e' : ''}`;
}

export function formatParticleCode(code, estimated = false, above = false) {
  if (code == null || code === '') return '—';
  return `${above && code !== '--' ? '>' : ''}${formatParticleClass(code)}${estimated && code !== '--' ? 'e' : ''}`;
}

export function particleStandardLabel(standard) {
  return PARTICLE_STANDARD_LABELS[standard] || '';
}
