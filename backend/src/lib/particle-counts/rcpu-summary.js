import {
  PARTICLE_COUNT_MODES,
  particleCountFieldValues,
  resolveParticleCountMode,
  selectInitialFinal
} from '../../../../shared/modules/particle-count.js';
import { caminhoDaFoto } from './leituras.js';

// Snapshot da contagem de partículas do RCPU (feature 045): inicial e final do serviço inteiro (todos os dias), a
// partir das leituras automáticas gravadas. Sem leitura confirmada ou em modo manual → null (RCPU como antes).

const LAUDO_LABELS = ['Foto do laudo do contador', 'Foto laudo do contador', 'Foto do laudo'];
const PARTICLE_YES = ['Houve contagem de partículas?', 'Houve contagem de particulas?'];

function fileReference(file) {
  if (typeof file === 'string') return file;
  return file?.url || file?.storagePath || file?.path || '';
}

/** Caminhos das fotos do laudo de um dia do serviço (grupos de upload e campo antigo). */
export function laudoPhotoPaths(fields) {
  const extra = fields || {};
  const groups = Array.isArray(extra.__uploads__) ? extra.__uploads__ : [];
  const files = [
    ...groups.filter(group => /laudo/i.test(String(group?.label || ''))).flatMap(group => (Array.isArray(group?.files) ? group.files : [])),
    ...LAUDO_LABELS.flatMap(label => (Array.isArray(extra[label]) ? extra[label] : []))
  ];
  return [...new Set(files.map(file => caminhoDaFoto(fileReference(file))).filter(Boolean))];
}

function ymd(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function hasParticleCount(fields) {
  return PARTICLE_YES.some(label => /sim/i.test(String(fields?.[label] ?? '')));
}

function snapshotTicket(entry) {
  if (!entry) return null;
  const { checks: _checks, raw: _raw, index: _index, ...ticket } = entry.ticket;
  return { ...ticket, storagePath: entry.storagePath };
}

/**
 * @param {object} tx cliente Prisma (transação)
 * @param {Array<{ rdo: { reportDate: Date }, fields: object }>} serviceHistory dias do serviço, do mais antigo ao mais novo
 * @param {{ counterSerial?: string|null }} [options]
 */
export async function resumoContagensDoServico(tx, serviceHistory, { counterSerial = null } = {}) {
  const days = (serviceHistory || []).filter(item => hasParticleCount(item.fields));
  if (!days.length) return null;
  // O modo do último dia vale para o serviço (é o que o colaborador vê ao fechar o serviço).
  if (resolveParticleCountMode(days.at(-1).fields) !== PARTICLE_COUNT_MODES.AUTO) return null;

  const paths = [...new Set(days.flatMap(item => laudoPhotoPaths(item.fields)))];
  if (!paths.length) return null;
  const rows = await tx.particleCountReading.findMany({
    where: { storagePath: { in: paths }, outcome: 'TICKETS' },
    select: { storagePath: true, tickets: true }
  });
  const entries = rows.flatMap(row => (Array.isArray(row.tickets) ? row.tickets : []).map(ticket => ({ storagePath: row.storagePath, ticket })));
  const selection = selectInitialFinal(entries, {
    serviceStartDate: ymd(days[0].rdo?.reportDate),
    reportDate: ymd(days.at(-1).rdo?.reportDate),
    counterSerial
  });
  if (!selection.fillable || !selection.initial) return null;
  return {
    version: 1,
    standard: selection.standard,
    initial: snapshotTicket(selection.initial),
    final: snapshotTicket(selection.final),
    orderBasis: selection.orderBasis,
    warnings: selection.warnings
  };
}

/** Valores NAS/ISO do RCPU a partir do snapshot (a norma oposta fica vazia). */
export function camposDoResumo(summary) {
  const values = particleCountFieldValues(summary ? {
    fillable: true,
    standard: summary.standard,
    initial: summary.initial ? { ticket: summary.initial } : null,
    final: summary.final ? { ticket: summary.final } : null
  } : null);
  return {
    'Contagem inicial NAS': values.initialNas,
    'Contagem final NAS': values.finalNas,
    'Contagem inicial ISO': values.initialIso,
    'Contagem final ISO': values.finalIso
  };
}
