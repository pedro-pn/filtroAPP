import assert from 'node:assert/strict';
import test from 'node:test';

import { omieSupplierFromRecord, syncOmieSuppliers } from '../src/lib/omie/suppliers.js';

test('fornecedor pessoa física guarda o nome, nunca o CPF', () => {
  assert.deepEqual(omieSupplierFromRecord({
    codigo_cliente_omie: 10, razao_social: '  Pessoa   Exemplo ', nome_fantasia: '', cnpj_cpf: '123.456.789-09', pessoa_fisica: 'S'
  }), { codigo: '10', razaoSocial: 'Pessoa Exemplo', nomeFantasia: null, cnpj: null, pessoaFisica: true });
  assert.deepEqual(omieSupplierFromRecord({
    codigo_cliente_omie: 11, razao_social: 'Empresa Exemplo Ltda', nome_fantasia: 'Exemplo', cnpj_cpf: '11.222.333/0001-81', pessoa_fisica: 'N'
  }), { codigo: '11', razaoSocial: 'Empresa Exemplo Ltda', nomeFantasia: 'Exemplo', cnpj: '11222333000181', pessoaFisica: false });
  assert.equal(omieSupplierFromRecord({ razao_social: 'Sem código' }), null);
});

function fakeDb({ used = [], cached = [], lastRunAt = null } = {}) {
  const calls = { runs: [], updates: [], writes: [] };
  return {
    calls,
    omiePurchase: { groupBy: async () => used.map(fornecedorCodigo => ({ fornecedorCodigo })) },
    omieSupplier: { findMany: async () => cached.map(codigo => ({ codigo })) },
    integrationSyncRun: {
      findFirst: async () => lastRunAt ? { startedAt: lastRunAt } : null,
      create: async ({ data }) => { calls.runs.push(data); return { id: 'run-1' }; },
      update: async args => { calls.updates.push(args.data); return args.data; }
    },
    $executeRaw: async sql => { calls.writes.push(JSON.parse(sql.values[0])); return 1; }
  };
}

test('lista os clientes do Omie e guarda só os fornecedores usados nas compras', async () => {
  const db = fakeDb({ used: ['10', '11', '99'] });
  const pages = [];
  const result = await syncOmieSuppliers({
    db, requestDelayMs: 0, now: () => new Date('2026-12-11T12:00:00.000Z'),
    call: async (path, method, params) => {
      pages.push([path, method, params.pagina]);
      return params.pagina === 1
        ? { total_de_paginas: 2, clientes_cadastro: [
          { codigo_cliente_omie: 10, razao_social: 'Fornecedor Dez', cnpj_cpf: '11.222.333/0001-81' },
          { codigo_cliente_omie: 12, razao_social: 'Cliente sem compra' }
        ] }
        : { total_de_paginas: 2, clientes_cadastro: [{ codigo_cliente_omie: 11, nome_fantasia: 'Onze', pessoa_fisica: 'S' }] };
    }
  });

  assert.deepEqual(pages, [['/geral/clientes/', 'ListarClientes', 1], ['/geral/clientes/', 'ListarClientes', 2]]);
  assert.deepEqual(result, { skipped: false, read: 3, written: 2, missing: 3, notFound: 1 });
  assert.deepEqual(db.calls.writes.flat().map(row => [row.codigo, row.razaoSocial ?? row.nomeFantasia, row.cnpj]).sort(),
    [['10', 'Fornecedor Dez', '11222333000181'], ['11', 'Onze', null]]);
  assert.equal(db.calls.updates.at(-1).status, 'SUCCESS');
  assert.deepEqual(db.calls.updates.at(-1).summary, { needed: 3, missingBefore: 3, notFound: 1, forced: false });
});

test('não chama o Omie quando todos têm nome e a última leitura tem menos de um dia', async () => {
  const db = fakeDb({ used: ['10'], cached: ['10'], lastRunAt: new Date('2026-12-11T08:00:00.000Z') });
  const result = await syncOmieSuppliers({
    db, now: () => new Date('2026-12-11T12:00:00.000Z'),
    call: async () => { throw new Error('não deveria consultar'); }
  });
  assert.deepEqual(result, { skipped: true, read: 0, written: 0, missing: 0 });
  assert.equal(db.calls.runs.length, 0);
});

test('falha do Omie marca a execução com erro e não grava nada', async () => {
  const db = fakeDb({ used: ['10'] });
  await assert.rejects(syncOmieSuppliers({ db, requestDelayMs: 0, call: async () => ({ total_de_paginas: 1 }) }),
    /Resposta inválida de ListarClientes/);
  assert.equal(db.calls.writes.length, 0);
  assert.equal(db.calls.updates.at(-1).status, 'ERROR');
});
