import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';

async function loadModule(path) {
  const server = await createServer({
    configFile: false,
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom'
  });

  try {
    return await server.ssrLoadModule(path);
  } finally {
    await server.close();
  }
}

test('formatDateOnly preserves date-only values from UTC midnight timestamps', async () => {
  const { dateInputValue, formatDateOnly } = await loadModule('/src/utils/dateOnly.ts');

  assert.equal(dateInputValue('2026-06-12T00:00:00.000Z'), '2026-06-12');
  assert.equal(formatDateOnly('2026-06-12T00:00:00.000Z'), '12/06/2026');
});

test('romaneio measure helpers expose business labels and variable measures', async () => {
  const { defaultRomaneioUnit, romaneioMeasureLabel, romaneioUsesVariableQuantity } = await loadModule('/src/utils/romaneioMeasure.ts');

  assert.equal(romaneioMeasureLabel('UNIT'), 'Unidade');
  assert.equal(romaneioMeasureLabel('LENGTH'), 'Comprimento');
  assert.equal(romaneioMeasureLabel('WEIGHT'), 'Peso');
  assert.equal(defaultRomaneioUnit('LENGTH'), 'm');
  assert.equal(romaneioUsesVariableQuantity('UNIT'), false);
  assert.equal(romaneioUsesVariableQuantity('LENGTH'), true);
});

test('romaneio selected items allow inline quantity edit only for quantitative items', async () => {
  const { romaneioSelectedItemHasEditableQuantity } = await loadModule('/src/utils/romaneioMeasure.ts');

  // Produto químico (estoque, peso) e item medido em metros: sempre editáveis.
  assert.equal(romaneioSelectedItemHasEditableQuantity({ measureType: 'WEIGHT', quantity: 25 }, { isSerialized: false }), true);
  assert.equal(romaneioSelectedItemHasEditableQuantity({ measureType: 'LENGTH', quantity: 1 }, null), true);
  // Item do catálogo por unidade não serializado (ex.: conexões, itens de estoque).
  assert.equal(romaneioSelectedItemHasEditableQuantity({ measureType: 'UNIT', quantity: 1 }, { isSerialized: false }), true);
  // Item não listado: a quantidade foi digitada na inclusão.
  assert.equal(romaneioSelectedItemHasEditableQuantity({ measureType: 'UNIT', quantity: 1, isCustom: true }, null), true);
  // Equipamento serializado sai sempre com 1.
  assert.equal(romaneioSelectedItemHasEditableQuantity({ measureType: 'UNIT', quantity: 1 }, { isSerialized: true }), false);
  // Fora do catálogo: só a quantidade 1 pode ser de item único.
  assert.equal(romaneioSelectedItemHasEditableQuantity({ measureType: 'UNIT', quantity: 1 }, null), false);
  assert.equal(romaneioSelectedItemHasEditableQuantity({ measureType: 'UNIT', quantity: '4' }, undefined), true);
});
