/*
 * Nome dos fornecedores das compras do Omie (contas a pagar). O título só traz o código
 * (codigo_cliente_fornecedor); o detalhamento de custos do Acompanhamento mostra o nome.
 *
 * Guarda só os fornecedores citados em compras espelhadas. De pessoa física fica o nome, sem o
 * CPF. A listagem completa (ListarClientes) só roda quando há fornecedor novo sem nome ou uma vez
 * por dia, para acompanhar renomeações sem pesar em cada ciclo de 6 h.
 */
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

const PAGE_SIZE = 500;
const MAX_PAGES = 400;
const REFRESH_MS = 24 * 60 * 60 * 1000;

const text = value => value == null ? null : String(value).trim().replace(/\s+/g, ' ') || null;

export function omieSupplierFromRecord(record) {
  const codigo = text(record?.codigo_cliente_omie);
  if (!codigo) return null;
  const digits = String(record?.cnpj_cpf ?? '').replace(/\D/g, '');
  const pessoaFisica = record?.pessoa_fisica === 'S' || digits.length === 11;
  return {
    codigo,
    razaoSocial: text(record.razao_social),
    nomeFantasia: text(record.nome_fantasia),
    cnpj: !pessoaFisica && digits.length === 14 ? digits : null,
    pessoaFisica
  };
}

async function writeSuppliers(db, rows, syncedAt) {
  for (let offset = 0; offset < rows.length; offset += 500) {
    const payload = JSON.stringify(rows.slice(offset, offset + 500).map(row => ({ id: randomUUID(), ...row, syncedAt })));
    await db.$executeRaw(Prisma.sql`
      INSERT INTO "OmieSupplier" (id,codigo,"razaoSocial","nomeFantasia",cnpj,"pessoaFisica","syncedAt")
      SELECT id,codigo,"razaoSocial","nomeFantasia",cnpj,"pessoaFisica","syncedAt"
      FROM jsonb_to_recordset(${payload}::jsonb) AS n(id text,codigo text,"razaoSocial" text,
        "nomeFantasia" text,cnpj text,"pessoaFisica" boolean,"syncedAt" timestamp)
      ON CONFLICT (codigo) DO UPDATE SET "razaoSocial"=EXCLUDED."razaoSocial",
        "nomeFantasia"=EXCLUDED."nomeFantasia",cnpj=EXCLUDED.cnpj,
        "pessoaFisica"=EXCLUDED."pessoaFisica","syncedAt"=EXCLUDED."syncedAt"`);
  }
}

export async function syncOmieSuppliers({ triggeredBy = 'SCRIPT', force = false, db = null, call = null,
  requestDelayMs = 100, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => new Date() } = {}) {
  db ??= (await import('../prisma.js')).default;
  call ??= (await import('./client.js')).omieCall;
  const [used, cached, lastRun] = await Promise.all([
    db.omiePurchase.groupBy({ by: ['fornecedorCodigo'], where: { fornecedorCodigo: { not: null } } }),
    db.omieSupplier.findMany({ select: { codigo: true } }),
    db.integrationSyncRun.findFirst({
      where: { integration: 'OMIE', scope: 'suppliers', status: 'SUCCESS' },
      orderBy: { startedAt: 'desc' },
      select: { startedAt: true }
    })
  ]);
  const needed = new Set(used.map(row => row.fornecedorCodigo).filter(Boolean));
  const cachedCodes = new Set(cached.map(row => row.codigo));
  const missing = [...needed].filter(codigo => !cachedCodes.has(codigo)).length;
  const stale = !lastRun || now().getTime() - new Date(lastRun.startedAt).getTime() >= REFRESH_MS;
  if (!needed.size || (!force && !missing && !stale)) return { skipped: true, read: 0, written: 0, missing };

  const run = await db.integrationSyncRun.create({
    data: { integration: 'OMIE', scope: 'suppliers', status: 'RUNNING', triggeredBy }
  });
  try {
    const found = new Map();
    let read = 0;
    let page = 1;
    let pages = 1;
    do {
      if (page > 1 && requestDelayMs > 0) await wait(requestDelayMs);
      const json = await call('/geral/clientes/', 'ListarClientes', {
        pagina: page, registros_por_pagina: PAGE_SIZE, apenas_importado_api: 'N'
      });
      const records = json?.clientes_cadastro;
      if (!Array.isArray(records)) throw new Error(`Resposta inválida de ListarClientes na página ${page}.`);
      pages = Math.min(MAX_PAGES, Number(json.total_de_paginas) || 1);
      read += records.length;
      for (const record of records) {
        const supplier = omieSupplierFromRecord(record);
        if (supplier && needed.has(supplier.codigo)) found.set(supplier.codigo, supplier);
      }
      page += 1;
    } while (page <= pages);

    const finishedAt = now();
    await writeSuppliers(db, [...found.values()], finishedAt);
    const notFound = needed.size - found.size;
    await db.integrationSyncRun.update({ where: { id: run.id }, data: {
      status: 'SUCCESS', finishedAt, recordsRead: read, recordsWritten: found.size,
      summary: { needed: needed.size, missingBefore: missing, notFound, forced: force }
    } });
    return { skipped: false, read, written: found.size, missing, notFound };
  } catch (error) {
    await db.integrationSyncRun.update({ where: { id: run.id }, data: {
      status: 'ERROR', finishedAt: new Date(), error: error.message
    } });
    throw error;
  }
}
