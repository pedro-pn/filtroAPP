import assert from 'node:assert/strict';
import test from 'node:test';

import { assertCleaningMeasurement } from '../src/lib/reports/cleaning-measurement.js';
import { extractServiceMeasurements, realizedFromExtraData } from '../src/lib/acompanhamento/realized-measurements.js';

const units = { flushingTubulacao: 'Não', quantidadeSistemas: 3, volumeOleo: '200', volumeOleoUnit: 'L', tubes: [{ d: '2', c: '10' }] };

test('flushing sem tubulação soma unidades e mantém o volume de óleo', () => {
  assert.deepEqual(realizedFromExtraData(units, 'flushing'), { tubulacaoM: 0, oleoL: 200, sistemasUn: 3, mangotesUn: 0 });
  assert.deepEqual(extractServiceMeasurements({ serviceType: 'flushing', system: 'Mancal', extraData: units })
    .map(row => [row.systemType, row.quantity]), [['OLEO', 200], ['SISTEMA', 3]]);
});

test('flushing em tubulação ignora quantidade de unidades residual', () => {
  const realized = realizedFromExtraData({ ...units, flushingTubulacao: 'Sim' }, 'flushing');
  assert.equal(realized.tubulacaoM, 10);
  assert.equal(realized.sistemasUn, 0);
});

test('flushing sem tubulação exige quantidade inteira positiva', () => {
  const service = quantidadeSistemas => ({ serviceType: 'flushing', system: 'Mancal', extraData: { ...units, quantidadeSistemas } });
  assert.doesNotThrow(() => assertCleaningMeasurement(service(2)));
  for (const invalid of [null, '', 0, 1.5]) {
    assert.throws(() => assertCleaningMeasurement(service(invalid)), /flushing sem tubulação/);
  }
});
