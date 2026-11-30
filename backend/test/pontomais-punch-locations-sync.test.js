import assert from 'node:assert/strict';
import test from 'node:test';

import { replacePunchLocations } from '../src/lib/pontomais/punch-locations.js';

// Banco em memória só com o que a gravação das batidas usa.
function fakePunchDb(initial = []) {
  const rows = initial.map((row, index) => ({ id: `seed-${index}`, ...row }));
  const day = value => new Date(value).toISOString().slice(0, 10);
  const inWindow = (row, where) => {
    const key = day(row.workDate);
    return key >= day(where.workDate.gte) && key <= day(where.workDate.lte);
  };
  const db = {
    rows,
    pontoPunchLocation: {
      async deleteMany({ where }) {
        const before = rows.length;
        for (let index = rows.length - 1; index >= 0; index -= 1) if (inWindow(rows[index], where)) rows.splice(index, 1);
        return { count: before - rows.length };
      },
      async createMany({ data }) {
        for (const item of data) {
          const duplicate = rows.some(row => row.externalEmployeeId === item.externalEmployeeId
            && day(row.workDate) === day(item.workDate) && row.sequence === item.sequence);
          if (duplicate) throw new Error('violação de unicidade');
          rows.push({ id: `row-${rows.length + 1}`, ...item });
        }
        return { count: data.length };
      }
    },
    async $transaction(callback) { return callback(db); }
  };
  return db;
}

function punch(date, sequence, extra = {}) {
  return {
    externalEmployeeId: '9101', collaboratorId: 'collab-ficticio-1', workDate: date, sequence,
    punchTime: '07:00', punchType: '1ª Entrada', source: 'APP', sourceLabel: 'app',
    latitude: -23.5, longitude: -46.6, originalLatitude: -23.5, originalLongitude: -46.6,
    accuracyM: 20, noFix: false, detectedAddress: 'Endereço fictício', declaredAddress: null, city: 'São Paulo - SP',
    ...extra
  };
}

const NOW = new Date('2026-11-30T12:00:00.000Z');

test('substitui só a janela efetiva e não duplica ao repetir', async () => {
  const db = fakePunchDb();
  const punches = [punch('2026-11-26', 0), punch('2026-11-26', 1, { punchTime: '12:00' }), punch('2026-11-27', 0)];
  const first = await replacePunchLocations(db, { startDate: '2026-11-01', endDate: '2026-11-30', punches, now: NOW });
  assert.equal(first.written, 3);
  assert.deepEqual(first.window, ['2026-11-25', '2026-11-30']);
  const second = await replacePunchLocations(db, { startDate: '2026-11-01', endDate: '2026-11-30', punches, now: NOW });
  assert.equal(second.written, 3);
  assert.equal(db.rows.length, 3);
});

test('batida removida no Ponto Mais some na próxima sincronização da janela', async () => {
  const db = fakePunchDb();
  await replacePunchLocations(db, { startDate: '2026-11-25', endDate: '2026-11-30', punches: [punch('2026-11-26', 0), punch('2026-11-26', 1)], now: NOW });
  await replacePunchLocations(db, { startDate: '2026-11-25', endDate: '2026-11-30', punches: [punch('2026-11-26', 0)], now: NOW });
  assert.equal(db.rows.length, 1);
});

test('linhas anteriores ao corte ficam intactas e batidas fora da janela não são gravadas', async () => {
  const later = new Date('2027-03-10T12:00:00.000Z'); // corte = 2026-12-11
  const db = fakePunchDb([
    { ...punch('2026-12-01', 0), latitude: null, purgedAt: new Date('2027-03-02T00:00:00.000Z') },
    punch('2027-01-05', 0)
  ]);
  const result = await replacePunchLocations(db, {
    startDate: '2026-11-15', endDate: '2027-01-31',
    punches: [punch('2026-12-01', 0, { punchTime: '08:00' }), punch('2027-01-05', 0, { punchTime: '09:00' }), punch('2027-02-02', 0)],
    now: later
  });
  assert.deepEqual(result.window, ['2026-12-11', '2027-01-31']);
  assert.equal(result.written, 1);
  const dayKey = value => new Date(value).toISOString().slice(0, 10);
  const kept = db.rows.find(row => dayKey(row.workDate) === '2026-12-01');
  assert.equal(kept.punchTime, '07:00');
  assert.equal(db.rows.find(row => dayKey(row.workDate) === '2027-01-05').punchTime, '09:00');
  assert.equal(db.rows.some(row => dayKey(row.workDate) === '2027-02-02'), false);
});

test('janela inteira antes do início da coleta não toca no banco', async () => {
  const db = fakePunchDb([punch('2026-11-26', 0)]);
  const result = await replacePunchLocations(db, { startDate: '2026-08-01', endDate: '2026-08-31', punches: [punch('2026-08-10', 0)], now: NOW });
  assert.deepEqual(result, { written: 0, window: null });
  assert.equal(db.rows.length, 1);
});
