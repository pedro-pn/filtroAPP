import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  checkTicket,
  formatParticleClass,
  formatParticleCode,
  normalizeParticleSize,
  formatParticleCount,
  isoCodeForCount,
  nasCodeForCount,
  normalizeTicket,
  particleCountFieldValues,
  particleCountWarnings,
  resolveParticleCountMode,
  selectInitialFinal,
  ticketIdentity
} from '../../shared/modules/particle-count.js';

// Tickets inventados (feature 045): nenhum valor de ticket real.
const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/particle-count/tickets.json', import.meta.url), 'utf8'));
const ticket = (name, overrides = {}) => normalizeTicket({ ...fixtures[name], ...overrides });
const entry = (name, overrides = {}, storagePath = `${name}.jpg`) => ({ storagePath, ticket: ticket(name, overrides) });

test('NAS 1638: classe por faixa pelos limites por 100 mL, 99 acima da classe 12', () => {
  assert.equal(nasCodeForCount('6-14', 125), '00');
  assert.equal(nasCodeForCount('6-14', 126), '0');
  assert.equal(nasCodeForCount('6-14', 1024000), '12');
  assert.equal(nasCodeForCount('6-14', 1024001), '99');
  assert.equal(nasCodeForCount('>70', 0), '00');
  assert.equal(nasCodeForCount('>70', 1), '1');
  assert.equal(nasCodeForCount('38-70', 90), '6');
  assert.equal(nasCodeForCount('4-6', 1000), null, '4-6 não faz parte da NAS 1638');
});

test('ISO 4406: código pela contagem acumulada por mL', () => {
  assert.equal(isoCodeForCount(0), '0');
  assert.equal(isoCodeForCount(1), '0');
  assert.equal(isoCodeForCount(2), '1');
  assert.equal(isoCodeForCount(130), '7');
  assert.equal(isoCodeForCount(131), '8');
  assert.equal(isoCodeForCount(1_500_000), '21');
  assert.equal(isoCodeForCount(2_000_000), '21');
  assert.equal(isoCodeForCount(2_000_001), '22');
});

test('normaliza o texto lido: datas com barra ou espaço, sufixo "e", faixas do LCM20 e norma deduzida', () => {
  const nas = ticket('nasFinal');
  assert.equal(nas.date, '2026-01-15', 'data impressa com espaços');
  assert.equal(nas.time, '11:45');
  assert.equal(nas.standard, 'NAS1638');
  assert.deepEqual(nas.rows.at(-1), { size: '>70', count: 0, countEstimated: true, code: '00', codeEstimated: true, codeAbove: false });
  assert.equal(nas.moisture, '40% RH 25°C');

  const lcm20 = ticket('lcm20');
  assert.equal(lcm20.standard, 'NAS1638', 'LCM20 não imprime a norma: as faixas dizem');
  assert.deepEqual(lcm20.rows.map(row => row.size), ['4-6', '6-14', '14-21', '21-38', '38-70', '>70']);
  assert.equal(lcm20.rows[4].countEstimated, true, '"38-70µe" marca a faixa como estimada');

  const iso = ticket('isoInicial');
  assert.equal(iso.standard, 'ISO4406');
  assert.equal(iso.result, '21/19/17');

  assert.equal(ticket('nasInicial', { date: '31/02/26' }).date, null, 'data impossível não vira data');
  assert.equal(ticket('nasInicial', { result: '06' }).result, '6');
  assert.equal(ticket('nasInicial', { testNumber: 'Nº 0101' }).testNumber, '0101');
});

test('confere o ticket recalculando códigos e resultado', () => {
  for (const name of ['nasInicial', 'nasFinal', 'nasAcima12', 'isoInicial', 'isoFinal', 'lcm20']) {
    assert.equal(checkTicket(ticket(name)).confirmed, true, name);
  }
  const wrong = checkTicket(ticket('nasLidoErrado'));
  assert.equal(wrong.confirmed, false);
  assert.match(wrong.divergences[0], /6-14/);

  assert.equal(checkTicket(ticket('nasInicial', { result: '7' })).confirmed, false, 'resultado que não é a maior classe');
  assert.equal(checkTicket(ticket('isoInicial', { result: '21/19/16' })).confirmed, false);
  assert.equal(checkTicket(ticket('nasInicial', { standard: 'XYZ', rows: [] })).confirmed, false, 'sem norma nem faixas');
});

test('contagem × código: aceita o código vizinho que o contador imprime e recusa erro grosseiro de leitura', () => {
  // Contador real imprime, às vezes, a classe vizinha da que a contagem dá (no limite ou não): leitura certa, aceita.
  const vizinho = fixtures.nasFinal.rows.map(row => (row.size === '6-14' ? { size: '6-14', count: '8040', code: '5' } : row));
  const noLimite = checkTicket(ticket('nasFinal', { rows: vizinho }));
  assert.equal(noLimite.confirmed, true);
  assert.match(noLimite.notes[0], /limite/);
  const longe = fixtures.nasFinal.rows.map(row => (row.size === '6-14' ? { size: '6-14', count: '12000', code: '5' } : row));
  const foraDoLimite = checkTicket(ticket('nasFinal', { rows: longe }));
  assert.equal(foraDoLimite.confirmed, true);
  assert.match(foraDoLimite.notes[0], /vizinho/);
  // Dígito a mais na leitura (120000 no lugar de 12000) muda ~3 classes: recusa.
  const digitoAMais = fixtures.nasFinal.rows.map(row => (row.size === '6-14' ? { size: '6-14', count: '120000', code: '5' } : row));
  assert.equal(checkTicket(ticket('nasFinal', { rows: digitoAMais })).confirmed, false);
});

test('resultado continua conferido à risca contra os códigos impressos nas faixas', () => {
  assert.equal(checkTicket(ticket('nasFinal', { result: '6' })).confirmed, false);
  assert.match(checkTicket(ticket('nasFinal', { result: '6' })).divergences.join(' '), /maior classe/);
  assert.equal(checkTicket(ticket('isoInicial', { result: '21/19/16' })).confirmed, false);
});

test('LCM20: classes por faixa não são conferidas pela contagem (o contador não segue a tabela), o resultado sim', () => {
  // Inventado no padrão visto em tickets reais: 14-21 com 1500 sai classe 3 e >70 com 60 sai classe 2.
  const rows = fixtures.lcm20.rows.map(row => ({ '14-21µ': { size: '14-21µ', count: '1500', code: '3' }, '>70µe': { size: '>70µe', count: '60', code: '2' } }[row.size] || row));
  assert.equal(checkTicket(ticket('lcm20', { rows })).confirmed, true);
  assert.equal(checkTicket(ticket('lcm20', { rows, result: '5' })).confirmed, false);
  // O mesmo ticket lido como LCM30 é recusado.
  assert.equal(checkTicket(ticket('lcm20', { rows, instrument: 'Parker LCM30' })).confirmed, false);
});

test('ISO: código com ">" é preservado, aceita 2 códigos de distância e contagens acumuladas fora de ordem são recusadas', () => {
  // >38 com 3300 dá 12; o contador imprime ">10" (poucas partículas): aceito e mostrado como ">10" no RCPU.
  const rows = fixtures.isoInicial.rows.map(row => (row.size === '>38' ? { size: '>38', count: '3300', code: '>10' } : row));
  const lido = ticket('isoInicial', { rows });
  assert.equal(lido.rows.find(row => row.size === '>38').codeAbove, true);
  assert.equal(checkTicket(lido).confirmed, true);
  assert.equal(formatParticleCode('10', false, true), '>10');
  const foraDeOrdem = fixtures.isoInicial.rows.map(row => (row.size === '>21' ? { size: '>21', count: '98000', code: '17' } : row));
  const recusado = checkTicket(ticket('isoInicial', { rows: foraDeOrdem }));
  assert.equal(recusado.confirmed, false);
  assert.match(recusado.divergences.join(' '), /fora de ordem/);
});

test('LCM20: rótulo de faixa com o "e" gasto lido como "s" ou o "µ" lido como "u"/"p" continua valendo', () => {
  assert.deepEqual(normalizeParticleSize('38-70µs'), { size: '38-70', estimated: true });
  assert.deepEqual(normalizeParticleSize('>70µe'), { size: '>70', estimated: true });
  assert.deepEqual(normalizeParticleSize('6-14u'), { size: '6-14', estimated: false });
  assert.deepEqual(normalizeParticleSize('6-14p'), { size: '6-14', estimated: false });
  assert.equal(normalizeParticleSize('10-20µ').size, null);
  const rows = fixtures.lcm20.rows.map(row => (row.size === '38-70µe' ? { ...row, size: '38-70µs' } : row));
  const lido = ticket('lcm20', { rows });
  assert.equal(lido.rows.length, 6);
  assert.equal(lido.rows.find(row => row.size === '38-70').countEstimated, true);
  assert.equal(checkTicket(lido).confirmed, true);
});

test('outra norma impressa (AS 4059) não vira NAS pelas faixas e diz por que foi recusada', () => {
  const lido = ticket('nasFinal', { standard: 'AS4059F (dpc)', result: 'Class 5' });
  assert.equal(lido.standard, null);
  const conferido = checkTicket(lido);
  assert.equal(conferido.confirmed, false);
  assert.match(conferido.divergences[0], /AS4059F \(dpc\).*não é NAS 1638 nem ISO 4406/);
});

test('inicial = mais antiga por data/hora, final = mais recente, repetidas contam uma vez', () => {
  const selection = selectInitialFinal([
    entry('nasFinal'), entry('nasInicial'), entry('nasAcima12'), entry('nasInicial', {}, 'repetida.jpg'), entry('nasLidoErrado')
  ], { serviceStartDate: '2026-01-14', reportDate: '2026-01-15', counterSerial: 'AA-0XX-00' });
  assert.equal(selection.orderBasis, 'datetime');
  assert.equal(selection.initial.ticket.testNumber, '100');
  assert.equal(selection.final.ticket.testNumber, '102');
  assert.deepEqual(selection.intermediates.map(item => item.ticket.testNumber), ['101']);
  assert.deepEqual(selection.ignored, { unconfirmed: 1, duplicates: 1 });
  assert.deepEqual(selection.warnings, []);
  assert.equal(selection.fillable, true);
  assert.deepEqual(particleCountFieldValues(selection), { initialNas: '99', finalNas: '5', initialIso: '', finalIso: '' });
});

test('mesma data e hora: desempata pelo nº do teste', () => {
  const selection = selectInitialFinal([entry('nasFinal', { time: '08:30', testNumber: '205' }), entry('nasInicial', { testNumber: '204' })]);
  assert.equal(selection.initial.ticket.testNumber, '204');
});

test('sem data/hora: ordem pelo nº do teste do mesmo contador, senão pelo resultado', () => {
  const byNumber = selectInitialFinal([entry('nasFinal', { date: null }), entry('nasInicial', { date: null })]);
  assert.equal(byNumber.orderBasis, 'testNumber');
  assert.equal(byNumber.initial.ticket.testNumber, '101');
  assert.match(byNumber.warnings.join(' '), /nº do teste/);

  const byResult = selectInitialFinal([
    entry('nasFinal', { date: null, testNumber: null }),
    entry('nasInicial', { date: null, testNumber: null })
  ]);
  assert.equal(byResult.orderBasis, 'result');
  assert.equal(byResult.initial.ticket.result, '8');
  assert.equal(byResult.final.ticket.result, '5');
  assert.match(byResult.warnings.join(' '), /maior = inicial/);
});

test('avisos: só uma contagem, final maior que a inicial, data fora do período e serial diferente', () => {
  const single = selectInitialFinal([entry('nasInicial')]);
  assert.equal(single.final, null);
  assert.equal(single.fillable, true, 'a inicial sozinha preenche (1º dia de um serviço longo)');
  assert.match(single.warnings.join(' '), /Falta a contagem final/);
  // Serviço em andamento (continua no dia seguinte): a falta da final não é aviso no formulário; finalizado, é.
  assert.deepEqual(particleCountWarnings(single, { serviceFinalized: false }).filter(w => /Falta a contagem final/.test(w)), []);
  assert.match(particleCountWarnings(single, { serviceFinalized: true }).join(' '), /Falta a contagem final/);
  assert.deepEqual(particleCountFieldValues(single), { initialNas: '8', finalNas: '', initialIso: '', finalIso: '' });

  const worse = selectInitialFinal([entry('nasFinal', { time: '07:00' }), entry('nasInicial', { time: '09:00' })]);
  assert.match(worse.warnings.join(' '), /final está maior que a inicial/);

  const outside = selectInitialFinal([entry('nasInicial'), entry('nasFinal')], { serviceStartDate: '2026-03-01', reportDate: '2026-03-02' });
  assert.match(outside.warnings.join(' '), /fora do período do serviço \(15\/01\/2026\)/);

  const serial = selectInitialFinal([entry('nasInicial'), entry('nasFinal')], { counterSerial: 'ZZ.9ZZ.99' });
  assert.match(serial.warnings.join(' '), /nº de série impresso \(AA\.0XX\.00\)/);
});

test('normas diferentes entre inicial e final não preenchem nada', () => {
  const selection = selectInitialFinal([entry('nasInicial', { date: '20/02/26', time: '06:00' }), entry('isoFinal')]);
  assert.equal(selection.fillable, false);
  assert.match(selection.warnings.join(' '), /normas diferentes/);
  assert.deepEqual(particleCountFieldValues(selection), { initialNas: '', finalNas: '', initialIso: '', finalIso: '' });
});

test('ISO preenche só os campos ISO', () => {
  const selection = selectInitialFinal([entry('isoFinal'), entry('isoInicial')]);
  assert.deepEqual(particleCountFieldValues(selection), { initialNas: '', finalNas: '', initialIso: '21/19/17', finalIso: '17/15/11' });
});

test('nenhuma leitura confirmada: nada a preencher', () => {
  const selection = selectInitialFinal([entry('nasLidoErrado')]);
  assert.equal(selection.initial, null);
  assert.equal(selection.fillable, false);
  assert.deepEqual(selection.ignored, { unconfirmed: 1, duplicates: 0 });
});

test('identidade do ticket ignora pontuação do serial e cai nas contagens sem nº nem data', () => {
  assert.equal(ticketIdentity(ticket('nasInicial')), ticketIdentity(ticket('nasInicial', { serialNumber: 'aa 0xx 00' })));
  assert.match(ticketIdentity(ticket('nasInicial', { testNumber: null, date: null })), /^contagens:/);
});

test('modo: gravado vale; sem modo, valor digitado = manual (serviço antigo) e vazio = automático', () => {
  assert.equal(resolveParticleCountMode({ contagemParticulasModo: 'manual' }), 'manual');
  assert.equal(resolveParticleCountMode({ contagemParticulasModo: 'automatico', 'Contagem inicial NAS': '9' }), 'automatico');
  assert.equal(resolveParticleCountMode({ 'Contagem inicial NAS': '9' }), 'manual');
  assert.equal(resolveParticleCountMode({ contagemFinalIso: '18/12/08' }), 'manual');
  assert.equal(resolveParticleCountMode({ contagemInicialNas: '' }), 'automatico');
  assert.equal(resolveParticleCountMode(null), 'automatico');
});

test('exibição: 99 vira ">12", contagem com milhar e sufixo "e"', () => {
  assert.equal(formatParticleClass('99'), '>12');
  assert.equal(formatParticleClass(' 099 '), '>12');
  assert.equal(formatParticleClass('9'), '9');
  assert.equal(formatParticleClass('21/19/17'), '21/19/17');
  assert.equal(formatParticleClass(null), '');
  assert.equal(formatParticleCount(1975018), '1.975.018');
  assert.equal(formatParticleCount(86, true), '86e');
  assert.equal(formatParticleCount(null), '—');
  assert.equal(formatParticleCode('99'), '>12');
  assert.equal(formatParticleCode('00', true), '00e');
  assert.equal(formatParticleCode('--', true), '--');
});
