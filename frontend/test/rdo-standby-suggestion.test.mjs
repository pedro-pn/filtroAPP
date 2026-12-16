import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';

let server;
let suggestStandby;
let suggestStandbyFromAnalysis;
let reviewedStandbyFields;
let withoutStandbyFields;
let readStandbyReviewReceipt;
let standbyAnalysisRequest;
let standbySuggestionWithoutTime;
let standbyTotals;
let pauseMinutes;
let pauseTime;
before(async () => {
  server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  ({ suggestStandby, suggestStandbyFromAnalysis, reviewedStandbyFields, withoutStandbyFields, readStandbyReviewReceipt,
    standbyAnalysisRequest, standbySuggestionWithoutTime } = await server.ssrLoadModule('/src/utils/standbySuggestion.ts'));
  ({ standbyTotals, pauseMinutes, pauseTime } = await server.ssrLoadModule('/src/utils/standbyTotals.ts'));
});
after(async () => { await server?.close(); });

function report(text, patch = {}) {
  return { dailyDescription: text, services: [], standby: false, standbyDuration: '', standbyMotivo: '',
    internalStandby: false, internalStandbyDuration: '', internalStandbyMotivo: '',
    arrivalTime: '07:00', departureTime: '18:00', lunchBreak: '01:00',
    noturno: false, noturnoStart: '', noturnoEnd: '', noturnoInterval: '', ...patch };
}

/** Turno só da noite, 22:00 às 07:00 com 1h de janta. */
function nightReport(text, patch = {}) {
  return report(text, { arrivalTime: '22:00', departureTime: '07:00', somenteNoturno: true, ...patch });
}

/** Pausa como o backend devolve (POST /standby-analise). */
function pause(patch = {}) {
  return { fonte: 0, trecho: '', inicio: null, fim: null, inicioOrigem: patch.inicio ? 'escrito' : null, fimOrigem: patch.fim ? 'escrito' : null,
    duracaoMinutos: null, diaInteiro: false, resumoDoTotal: false, tempoIncerto: false, continuacao: false, responsabilidade: 'cliente', ...patch };
}

const times = suggestion => suggestion.pauses.map(item => item.start || item.end ? `${item.start}-${item.end}` : item.minutes);
const total = (input, suggestion, answers) => standbyTotals(input, suggestion.pauses, answers).totalMinutes;
/** Confirma a sugestão como veio e devolve o relatório com os campos gravados. */
function confirmed(input, suggestion = suggestStandby(input), answers = {}) {
  return { ...input, ...JSON.parse(JSON.stringify(reviewedStandbyFields(suggestion, suggestion.pauses, standbyTotals(input, suggestion.pauses, answers)))) };
}

// --- Leitura local (reserva sem IA): tempo escrito ---

for (const [text, minutes] of [
  ['Equipe parada das 08:00 às 10:30 por falta de energia.', 150],
  ['Das 8h às 10h aguardando liberação da área.', 120],
  ['Aguardamos liberação entre 8 e 10.', 120],
  ['Equipe parada entre às 08h e às 11h.', 180],
  ['Equipe parada entre 08h e 11h.', 180],
  ['Equipe parada entre as 08:00 e as 11:00.', 180],
  ['Stand-by: 08h30 - 10h15, por chuva.', 105],
  ['Paralisação de 2 horas e 15 minutos por chuva.', 135],
  ['Aguardando material por 1h30.', 90],
  ['Ficamos parados por 1,5 hora.', 90],
  ['Parada por uma hora e meia.', 90],
  ['Pausa de meia hora por falta de acesso.', 30],
  ['Equipe parada por trinta minutos.', 30],
  ['Equipe esperando liberação por duas horas e quinze minutos.', 135],
  ['Sem liberação das 08h às 10h.', 120],
  ['Não houve paradas de manhã, mas paramos das 14:00 às 15:00.', 60],
  ['Tempo total de standby de 02:30.', 150],
  ['Sem energia, equipe parada durante 02:00.', 120],
  ['Equipe parada das 08:00:00 às 09:15:00.', 75],
  ['Parada das 08:00 às 09:00 e das 14:00 às 15:30.', 150],
  ['Parada de aproximadamente 2 horas.', 120],
  ['Equipe parada o dia inteiro aguardando liberação.', 600]
]) {
  test(`calcula o tempo explícito: ${text}`, () => {
    const input = report(text);
    const result = suggestStandby(input);
    assert.equal(result.method, 'local');
    assert.equal(total(input, result), minutes);
    assert.deepEqual(standbyTotals(input, result.pauses).questions, []);
  });
}

for (const text of [
  'Limpeza das 08:00 às 10:00.',
  'Hora de término/pausa: 17:00.',
  'Sem paradas durante 2 horas de teste.',
  'Não houve paralisação das 08:00 às 10:00.',
  'Não ficamos parados durante 2 horas de serviço.',
  'Pausa para almoço das 12:00 às 13:00.',
  'Parada de 15 minutos para café.',
  'Pausa para DDS das 07:00 às 07:15.',
  'Aguardando tempo de cura por 2 horas.',
  'Aguardando estabilização da pressão por 30 minutos.',
  'Ontem a equipe ficou parada por 2 horas.',
  'Parada prevista amanhã das 08:00 às 10:00.',
  'Se houver parada de 2 horas, avisar a supervisão.'
]) {
  test(`não sugere standby para atividade, negação ou intervalo rotineiro: ${text}`, () => {
    assert.equal(suggestStandby(report(text)), null);
  });
}

for (const text of [
  'Equipe parada aguardando liberação.',
  'Parados das 08:00 às 08:00.',
  'Parada das 25:00 às 27:00.',
  'Parada das 08:75 às 09:00.',
  'Parados por 2 horas e 1 hora esperando material.',
  'Pausa em 2 horários diferentes.',
  'Parados por 1h90.',
  'Almoço das 12:00 às 13:00 e equipe parada das 14:00 às 16:00 por falta de energia.',
  'Aguardando material por 1,333 hora.',
  'Parados o dia todo.'
]) {
  test(`pergunta o horário em vez de inventar um total: ${text}`, () => {
    const result = suggestStandby(report(text, text === 'Parados o dia todo.' ? { arrivalTime: '', departureTime: '' } : {}));
    assert.equal(result.pauses.length, 1);
    assert.equal(pauseMinutes(result.pauses[0]), null);
    assert.equal(standbySuggestionWithoutTime(result), true);
  });
}

// --- Fim deduzido: a retomada não precisa estar escrita ---

test('parada sem retomada escrita termina no próximo horário que mostra avanço', () => {
  const input = nightReport('* Às 23h10, a atividade foi paralisada devido à detecção de gás no tanque.\n* Às 01h25, após nova medição, a equipe retomou a limpeza.');
  const result = suggestStandby(input);
  assert.deepEqual(times(result), ['23:10-01:25']);
  assert.equal(result.pauses[0].endSource, 'deduced');
  assert.equal(result.pauses[0].text, 'A atividade foi paralisada devido à detecção de gás no tanque.');
  assert.equal(total(input, result), 135);
});

test('parada que segue até o fim do turno usa a saída do relatório', () => {
  const input = nightReport('* Às 04h20, a atividade foi paralisada devido às condições climáticas.\n* Às 05h30, a atividade permaneceu suspensa devido à chuva intensa.\n* Ao final do turno, a atividade permaneceu suspensa.');
  const result = suggestStandby(input);
  assert.deepEqual(times(result), ['04:20-07:00']);
  assert.equal(result.pauses[0].endSource, 'shift');
  // Mudou a saída, muda o fim da parada.
  assert.deepEqual(times(suggestStandby({ ...input, departureTime: '06:30' })), ['04:20-06:30']);
  assert.deepEqual(times(suggestStandby({ ...input, departureTime: '' })), ['04:20-']);
});

test('outra atividade relatada depois, sem horário: não assume o fim do turno, só preenche o início', () => {
  const result = suggestStandby(nightReport('Às 04h20, a atividade foi paralisada por chuva.\nA equipe realizou a organização do canteiro e a separação de ferramentas.'));
  assert.deepEqual(times(result), ['04:20-']);
  assert.equal(standbySuggestionWithoutTime(result), true);
});

test('orientação ou hipótese não vira pausa', () => {
  const result = suggestStandby(nightReport('Às 23h10, a atividade foi paralisada por gás.\nÀs 01h25, limpeza liberada.\nEm caso de novo alarme, a atividade deverá ser interrompida.'));
  assert.deepEqual(times(result), ['23:10-01:25']);
});

test('queda e volta de energia na mesma frase, "até" e "desde"', () => {
  assert.deepEqual(times(suggestStandby(nightReport('Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05;'))), ['22:57-02:05']);
  const until = suggestStandby(report('Aguardando liberação até 10h30.'));
  assert.deepEqual(times(until), ['07:00-10:30']);
  assert.equal(until.pauses[0].startSource, 'deduced');
  assert.deepEqual(times(suggestStandby(report('Equipe parada desde 08h30.'))), ['08:30-18:00']);
});

test('fim do turno no relatório com dia e noite é o do turno em que a parada começou', () => {
  const input = report('', { departureTime: '17:00', noturno: true, noturnoStart: '19:00', noturnoEnd: '05:00', noturnoInterval: '00:30' });
  const until = inicio => suggestStandbyFromAnalysis({ ...input, dailyDescription: 'x' }, [pause({ trecho: 'Atividade paralisada por chuva', inicio, fimOrigem: 'fim_do_turno' })]);
  assert.deepEqual(times(until('15:00')), ['15:00-17:00']);
  assert.deepEqual(times(until('23:00')), ['23:00-05:00']);
  // Fora da jornada não há saída a assumir.
  assert.deepEqual(times(until('18:00')), ['18:00-']);
});

// --- Soma das paradas ---

test('soma atividades e observações dos serviços sem alterar o formulário', () => {
  const input = report('Parada das 08:00 às 09:00.', { services: [
    { data: { notes: 'Aguardando material das 10:00 às 11:30.' } },
    { data: { Observações: 'Parados das 15:00 às 15:30.' } }
  ] });
  const before = JSON.stringify(input);
  const result = suggestStandby(input);
  assert.equal(total(input, result), 180);
  assert.deepEqual(result.pauses.map(item => item.source), ['Atividades do dia', 'Observações do serviço 1', 'Observações do serviço 2']);
  assert.equal(JSON.stringify(input), before);
});

test('não duplica a mesma anotação copiada nas atividades e nas observações', () => {
  const text = 'Equipe parada por 2 horas por falta de liberação.';
  const input = report(text, { services: [{ data: { notes: text } }] });
  const result = suggestStandby(input);
  assert.equal(result.pauses.length, 1);
  assert.equal(total(input, result), 120);
});

test('horários coincidentes ou sobrepostos contam uma vez, inclusive atravessando a meia-noite', () => {
  const day = report('Aguardando liberação das 08:00 às 10:00.', { services: [
    { data: { notes: 'Parada das 09:00 às 11:00 por falta de acesso.' } },
    { data: { notes: 'Parados das 08:00 às 10:00.' } }
  ] });
  assert.equal(total(day, suggestStandby(day)), 180);
  const night = nightReport('Parados das 23:00 às 01:00.\nParada das 00:30 às 02:00.', { lunchBreak: '00:00' });
  assert.equal(total(night, suggestStandby(night)), 180);
});

test('parada com horário e outra com duração somam', () => {
  const input = report('Parada das 08:00 às 09:00. Parados por 2 horas por falta de material.');
  assert.equal(total(input, suggestStandby(input)), 180);
});

test('dia inteiro usa a jornada diurna e noturna, já sem os intervalos e sem perguntas', () => {
  const input = report('Equipe parada o dia todo.', { departureTime: '17:00', noturno: true,
    noturnoStart: '18:00', noturnoEnd: '22:00', noturnoInterval: '00:30' });
  const totals = standbyTotals(input, suggestStandby(input).pauses);
  assert.equal(totals.totalMinutes, 750);
  assert.deepEqual(totals.questions, []);
});

test('total citado no texto não soma de novo; se divergir, aparece como nota', () => {
  const same = report('Parada das 08:00 às 09:00; parada das 14:00 às 15:00; total de standby de 2 horas.');
  assert.equal(total(same, suggestStandby(same)), 120);
  assert.equal(suggestStandby(same).statedMinutes, null);
  const conflict = report('Parada das 08:00 às 09:00; total de standby de 3 horas.');
  assert.equal(total(conflict, suggestStandby(conflict)), 60);
  assert.equal(suggestStandby(conflict).statedMinutes, 180);
  // Só o total tem tempo: vale ele, com o texto das paradas.
  const only = suggestStandby(report('Equipe parada aguardando liberação. Total de standby: 3 horas.'));
  assert.deepEqual(times(only), [180]);
  assert.equal(only.pauses[0].text, 'Equipe parada aguardando liberação.');
});

test('passar da jornada só avisa', () => {
  const input = report('Parados por 12 horas.');
  const totals = standbyTotals(input, suggestStandby(input).pauses);
  assert.equal(totals.totalMinutes, 720);
  assert.equal(totals.exceedsShift, true);
  // Jornada inteira com a janta ainda sem resposta não é excesso.
  const night = nightReport('Parados das 22h às 07h.');
  assert.equal(standbyTotals(night, suggestStandby(night).pauses).exceedsShift, false);
  assert.equal(standbyTotals(night, suggestStandby(night).pauses, { day: false }).exceedsShift, true);
});

// --- Almoço sempre das 12h às 13h; janta com uma pergunta ---

test('almoço sai sozinho, só na parte em que a parada passa pelas 12h às 13h', () => {
  for (const [text, minutes, lunch] of [
    ['A equipe ficou parada aguardando serviço entre as 10h e 13h atividade ocorreu normal depois', 120, 60],
    ['Parados entre as 10h e 12h30.', 120, 30],
    ['Parados das 07h às 18h.', 600, 60],
    ['Parados das 13h às 15h.', 120, 0]
  ]) {
    const input = report(text);
    const totals = standbyTotals(input, suggestStandby(input).pauses);
    assert.equal(totals.totalMinutes, minutes, text);
    assert.equal(totals.lunchMinutes, lunch, text);
    assert.deepEqual(totals.questions, []);
    assert.equal(totals.exceedsShift, false);
  }
  // Duas anotações sobre o mesmo almoço descontam uma vez; intervalo menor que 1h limita o desconto.
  const twice = report('Parados das 10h às 13h.', { services: [{ data: { notes: 'Equipe parada das 11h às 14h.' } }] });
  assert.equal(total(twice, suggestStandby(twice)), 180);
  const short = report('Parados das 10h às 13h.', { lunchBreak: '00:30' });
  assert.equal(total(short, suggestStandby(short)), 150);
  const none = report('Parados das 10h às 13h.', { lunchBreak: '00:00' });
  assert.equal(total(none, suggestStandby(none)), 180);
});

test('duração escrita não recebe desconto de almoço', () => {
  for (const text of ['A equipe ficou aguardando por 5h.', 'Total de standby: 05:00.', 'Equipe parada por cinco horas.']) {
    const input = report(text);
    const totals = standbyTotals(input, suggestStandby(input).pauses);
    assert.equal(totals.totalMinutes, 300);
    assert.equal(totals.lunchMinutes, 0);
  }
});

test('parada que é só o almoço não gera sugestão', () => {
  assert.equal(suggestStandby(report('Equipe parada entre as 12h e 13h.')), null);
  assert.equal(suggestStandby(report('Parados entre as 12h30 e 13h.')), null);
});

test('janta: pergunta uma vez e desconta só com a resposta "sim"', () => {
  const input = nightReport('Equipe parada entre 23h e 02h aguardando liberação.');
  const { pauses } = suggestStandby(input);
  assert.deepEqual(standbyTotals(input, pauses).questions, [{ id: 'day', name: 'janta', breakMinutes: 60, deductMinutes: 60 }]);
  assert.equal(standbyTotals(input, pauses, { day: false }).totalMinutes, 180);
  const yes = standbyTotals(input, pauses, { day: true });
  assert.equal(yes.totalMinutes, 120);
  assert.equal(yes.deductedMinutes, 60);
  // Parada menor que a janta: só desconta o que cabe. Sem intervalo no relatório, não pergunta.
  const short = nightReport('Equipe parada entre 23h e 23h40 aguardando liberação.');
  assert.equal(standbyTotals(short, suggestStandby(short).pauses).questions[0].deductMinutes, 40);
  const none = nightReport('Equipe parada entre 23h e 02h aguardando liberação.', { lunchBreak: '00:00' });
  assert.deepEqual(standbyTotals(none, suggestStandby(none).pauses).questions, []);
});

test('dia e noite no mesmo relatório: almoço automático e só a janta perguntada', () => {
  const input = report('Parados das 10h às 13h; parados das 23h às 02h.', {
    noturno: true, noturnoStart: '22:00', noturnoEnd: '06:00', noturnoInterval: '00:30'
  });
  const { pauses } = suggestStandby(input);
  const totals = standbyTotals(input, pauses, { night: true });
  assert.deepEqual(totals.questions.map(item => item.id), ['night']);
  assert.equal(totals.lunchMinutes, 60);
  assert.equal(totals.totalMinutes, 270);
});

// --- Cliente x nossa conta ---

for (const [text, expected] of [
  ['Equipe parada das 08:00 às 10:00 aguardando PT.', 'client'],
  ['Aguardando liberação da APR por 2 horas.', 'client'],
  ['Parados por 1 hora por falta de energia.', 'client'],
  ['Equipe parada 2 horas sem frente de serviço.', 'client'],
  ['Parados por 2 horas por falha de energia.', 'client'],
  ['Parados por 2 horas.', 'client'],
  ['Equipe parada por 2 horas devido a falha na bomba.', 'internal'],
  ['Paralisação de 1 hora: mangueira rompeu e foi feito reparo.', 'internal'],
  ['Parados por 3 horas após acidente com colaborador.', 'internal']
]) {
  test(`responsabilidade (${expected}): ${text}`, () => {
    assert.equal(suggestStandby(report(text)).pauses[0].responsibility, expected);
  });
}

test('paradas do cliente e nossas vão para registros separados, cada uma com o seu motivo', () => {
  const text = 'Parados das 08:00 às 10:00 aguardando PT. Parados das 14:00 às 15:00 por falha na bomba.';
  const saved = confirmed(report(text));
  assert.equal(saved.standbyDuration, '02:00');
  assert.equal(saved.standbyMotivo, 'Parados das 08:00 às 10:00 aguardando PT.');
  assert.equal(saved.internalStandby, true);
  assert.equal(saved.internalStandbyDuration, '01:00');
  assert.equal(saved.internalStandbyMotivo, 'Parados das 14:00 às 15:00 por falha na bomba.');
  assert.equal(saved.standbySuggestionReview.internalMinutes, 60);
  assert.equal(suggestStandby(saved), null);
});

test('só por nossa conta: o RDO não recebe standby', () => {
  const saved = confirmed(report('Equipe parada por 2 horas devido a falha na bomba.'));
  assert.equal(saved.standby, false);
  assert.equal(saved.standbyDuration, '');
  assert.equal(saved.internalStandbyDuration, '02:00');
  assert.equal(suggestStandby(saved), null);
});

test('no que se sobrepõe vale a nossa conta, e o almoço sai da parte certa', () => {
  const input = report('x');
  const client = { ...basePause('08:00', '11:00'), responsibility: 'client' };
  const ours = { ...basePause('10:00', '13:00'), responsibility: 'internal' };
  const totals = standbyTotals(input, [client, ours]);
  assert.equal(totals.clientMinutes, 120);
  assert.equal(totals.internalMinutes, 120);
  // A janta sai primeiro do cliente; o que faltar, da nossa parte.
  const night = standbyTotals(nightReport('x'), [{ ...client, start: '23:00', end: '23:30' }, { ...ours, start: '01:00', end: '03:00' }], { day: true });
  assert.equal(night.clientMinutes, 0);
  assert.equal(night.internalMinutes, 90);
});

function basePause(start, end) {
  return { id: start, source: 'Atividades do dia', text: 'Parada.', start, end, startSource: 'written', endSource: 'written',
    minutes: null, fullDay: false, approximate: false, responsibility: 'client' };
}

// --- Pausas extraídas pelo GPT: as contas continuam determinísticas aqui ---

test('pausas da IA: origem dos horários, fim do turno e responsabilidade', () => {
  const input = nightReport('Texto do turno.');
  const result = suggestStandbyFromAnalysis(input, [
    pause({ trecho: '* Às 23h10, a atividade foi paralisada por gás', inicio: '23:10', fim: '01:25', fimOrigem: 'deduzido' }),
    pause({ trecho: 'Das 02h às 02h30, parados por falha na bomba;', inicio: '02:00', fim: '02:30', responsabilidade: 'nossa_conta' }),
    pause({ trecho: 'Às 04h20, atividade paralisada por chuva', inicio: '04:20', fimOrigem: 'fim_do_turno' }),
    pause({ trecho: 'Ao final do turno, a atividade permaneceu suspensa', continuacao: true })
  ]);
  assert.equal(result.method, 'ai');
  assert.deepEqual(times(result), ['23:10-01:25', '02:00-02:30', '04:20-07:00']);
  assert.deepEqual(result.pauses.map(item => item.endSource), ['deduced', 'written', 'shift']);
  assert.deepEqual(result.pauses.map(item => item.text), ['A atividade foi paralisada por gás.', 'Parados por falha na bomba.',
    'Atividade paralisada por chuva. Ao final do turno, a atividade permaneceu suspensa.']);
  const totals = standbyTotals(input, result.pauses, { day: false });
  assert.equal(totals.clientMinutes, 295);
  assert.equal(totals.internalMinutes, 30);
});

test('resposta da IA sem os campos de origem (versão anterior do servidor) continua valendo', () => {
  const { inicioOrigem: _inicio, fimOrigem: _fim, continuacao: _continuacao, ...legacy } = pause({ trecho: 'Parados das 08h às 10h', inicio: '08:00', fim: '10:00' });
  const input = report('Parados das 08h às 10h.');
  const result = suggestStandbyFromAnalysis(input, [{ ...legacy, responsabilidade: 'indefinida' }]);
  assert.deepEqual(times(result), ['08:00-10:00']);
  assert.equal(result.pauses[0].responsibility, 'client');
});

test('continuação entra no texto da parada, sem somar; sem parada anterior vira parada sem horário', () => {
  const input = report('Texto.');
  const base = pause({ trecho: 'Às 14h10 houve queda de energia, com restabelecimento às 15h40', inicio: '14:10', fim: '15:40' });
  const result = suggestStandbyFromAnalysis(input, [base,
    pause({ trecho: 'As atividades foram paralisadas preventivamente', continuacao: true }),
    pause({ trecho: 'A equipe permaneceu aguardando', continuacao: true, responsabilidade: 'nossa_conta' })]);
  assert.equal(result.pauses.length, 1);
  assert.equal(total(input, result), 90);
  assert.equal(result.pauses[0].responsibility, 'client');
  assert.equal(result.pauses[0].text, 'Houve queda de energia, com restabelecimento às 15h40. As atividades foram paralisadas preventivamente. A equipe permaneceu aguardando.');
  assert.equal(result.key, suggestStandbyFromAnalysis(input, [base]).key);
  const alone = suggestStandbyFromAnalysis(input, [pause({ trecho: 'As atividades foram paralisadas', continuacao: true })]);
  assert.equal(standbySuggestionWithoutTime(alone), true);
});

test('tempo aproximado é proposto como estimativa; fonte inexistente é ignorada; lista vazia não sugere', () => {
  const input = report('Equipe aguardando liberação por cerca de 2 horas.');
  const result = suggestStandbyFromAnalysis(input, [pause({ trecho: 'Equipe aguardando liberação por cerca de 2 horas', duracaoMinutos: 120, tempoIncerto: true })]);
  assert.equal(total(input, result), 120);
  assert.equal(result.pauses[0].approximate, true);
  assert.equal(suggestStandbyFromAnalysis(input, [pause({ fonte: 5, trecho: 'x', duracaoMinutos: 60 })]), null);
  assert.equal(suggestStandbyFromAnalysis(input, []), null);
});

test('parada sem horário ao lado de outra com horário: o total conhecido vale e a outra fica à parte', () => {
  const input = report('Equipe parada das 08:00 às 10:00 aguardando liberação. Depois parados aguardando material.');
  const result = suggestStandby(input);
  assert.equal(result.pauses.length, 2);
  assert.equal(pauseMinutes(result.pauses[1]), null);
  assert.equal(total(input, result), 120);
  assert.equal(standbySuggestionWithoutTime(result), false);
});

test('pedido para a IA leva só anotações com texto, com o índice da fonte, e a jornada normalizada', () => {
  assert.equal(standbyAnalysisRequest(report('   ')), null);
  const request = standbyAnalysisRequest(report('', { arrivalTime: '07:00:00', departureTime: '17:00', lunchBreak: '01:00:00',
    noturno: true, noturnoStart: '19:00', noturnoEnd: '07:00', noturnoInterval: '00:30',
    services: [{ data: { notes: '' } }, { data: { Observações: ' Parados por 1 hora. ' } }] }));
  assert.deepEqual(request, {
    fontes: [{ indice: 2, nome: 'Observações do serviço 2', texto: 'Parados por 1 hora.' }],
    jornada: { diurna: { entrada: '07:00', saida: '17:00', intervalo: '01:00' }, noturna: { entrada: '19:00', saida: '07:00', intervalo: '00:30' } }
  });
});

test('somente turno noturno: a jornada vai para a IA como noturna', () => {
  assert.deepEqual(standbyAnalysisRequest(nightReport('Parados por 1 hora.')).jornada, {
    diurna: null, noturna: { entrada: '22:00', saida: '07:00', intervalo: '01:00' }
  });
});

test('tempo no texto curto da interface', () => {
  assert.deepEqual([45, 60, 132, 600].map(pauseTime), ['45 min', '1h', '2h12', '10h']);
});

// --- Standby já cadastrado ---

test('standby que cobre o tempo detectado é preservado; motivo em branco ou tempo menor volta a sugerir', () => {
  const text = 'Parados por 2 horas.';
  for (const standbyDuration of ['02:00', '02:00:00', '03:00']) {
    assert.equal(suggestStandby(report(text, { standby: true, standbyDuration, standbyMotivo: 'Sem energia' })), null);
  }
  assert.ok(suggestStandby(report(text, { standby: true, standbyDuration: '01:00', standbyMotivo: 'Sem energia' })));
  assert.ok(suggestStandby(report(text, { standby: true, standbyDuration: '02:00' })));
  // Cliente + nossa conta, e cadastro já sem a janta, também cobrem.
  assert.equal(suggestStandby(report('Parados por 3 horas.', { standby: true, standbyDuration: '02:00', standbyMotivo: 'PT',
    internalStandby: true, internalStandbyDuration: '01:00', internalStandbyMotivo: 'Bomba' })), null);
  assert.equal(suggestStandby(nightReport('Parados das 23h às 02h.', { standby: true, standbyDuration: '02:00', standbyMotivo: 'PT' })), null);
});

test('cadastro feito à mão vale sobre pausa sem horário e sobre horário só deduzido', () => {
  const manual = { standby: true, standbyDuration: '02:00', standbyMotivo: 'Aguardando PT.' };
  const text = 'A equipe ficou em standby aguardando liberação da PT.';
  assert.equal(suggestStandby(report(text, manual)), null);
  assert.equal(suggestStandby(report(text, { ...manual, standbyMotivo: '' })), null);
  for (const read of [{ diaInteiro: true }, {}, { inicio: '08:30', fimOrigem: 'fim_do_turno' }, { inicio: '08:30', fim: '15:00', fimOrigem: 'deduzido' },
    { duracaoMinutos: 240, tempoIncerto: true }]) {
    assert.equal(suggestStandbyFromAnalysis(report(text, manual), [pause({ trecho: text, ...read })]), null, JSON.stringify(read));
  }
  assert.equal(suggestStandby(report('Equipe parada desde 08h30.', manual)), null);
  // Sem cadastro, as mesmas leituras viram sugestão; com horário escrito acima do cadastro, também.
  assert.equal(standbySuggestionWithoutTime(suggestStandby(report(text))), true);
  assert.ok(suggestStandby(report('Equipe em standby das 08:00 às 12:00 aguardando PT.', manual)));
});

// --- Recibo da revisão ---

test('"Não foi pausa" do revisor grava o recibo e a mesma anotação não volta a perguntar', () => {
  const input = report('Parados das 08h às 10h.');
  const fields = withoutStandbyFields(suggestStandby(input));
  assert.equal(fields.standby, false);
  assert.equal(fields.internalStandby, false);
  assert.ok(readStandbyReviewReceipt(fields.standbySuggestionReview));
  assert.equal(suggestStandby({ ...input, ...fields }), null);
  assert.equal(suggestStandby({ ...input, ...fields, dailyDescription: 'Parados das 08h às 11h.' }).stale, true);
  // Dispensa só em memória (colaborador): o revisor continua vendo.
  assert.ok(suggestStandby(structuredClone(input)));
});

test('revisão continua valendo ao reabrir; mudar a anotação, a jornada ou o standby pede nova conferência', () => {
  const input = report('Parados entre as 10h e 13h.');
  const saved = confirmed(input);
  assert.equal(saved.standbySuggestionReview.deductedBreakMinutes, 60);
  assert.equal(suggestStandby(saved), null);
  assert.equal(suggestStandby({ ...saved, arrivalTime: '07:00:00', departureTime: '18:00:00', lunchBreak: '01:00:00' }), null);
  assert.ok(suggestStandby({ ...saved, dailyDescription: 'Parados entre as 10h e 14h.' }));
  assert.ok(suggestStandby({ ...saved, lunchBreak: '00:30' }));
  assert.ok(suggestStandby({ ...saved, standby: false, standbyDuration: '' }));
});

test('revisão de horário deduzido também volta se a saída ou a anotação mudar', () => {
  const input = nightReport('Às 04h20, a atividade foi paralisada por chuva.');
  const saved = confirmed(input, suggestStandby(input), { day: false });
  assert.equal(saved.standbyDuration, '02:40');
  assert.equal(suggestStandby(saved), null);
  assert.equal(suggestStandby({ ...saved, departureTime: '08:00' }).stale, true);
  assert.equal(suggestStandby({ ...saved, dailyDescription: 'Às 05h20, a atividade foi paralisada por chuva.' }).stale, true);
});

test('recibos incompletos ou inválidos não ocultam uma sugestão pendente', () => {
  for (const value of [undefined, null, {}, { version: 1, sourceKey: 'invalid' },
    { version: 1, sourceKey: 'a'.repeat(16), standby: false, totalMinutes: 60, deductedBreakMinutes: 0 }]) {
    assert.equal(readStandbyReviewReceipt(value), null);
    assert.ok(suggestStandby(report('Parados entre as 10h e 13h.', { standbySuggestionReview: value })));
  }
  const { standbySuggestionReview } = confirmed(report('Parados entre as 10h e 13h.'));
  assert.match(standbySuggestionReview.textKey, /^[0-9a-f]{16}$/);
  assert.equal(readStandbyReviewReceipt({ ...standbySuggestionReview, textKey: 'não é hex' }), null);
});

test('a revisão sobrevive ao rascunho e não é herdada por um rascunho antigo', async () => {
  const { reportDraftToRdoState } = await server.ssrLoadModule('/src/utils/reportDraft.ts');
  const { useRdoStore } = await server.ssrLoadModule('/src/store/rdoStore.ts');
  const draft = JSON.parse(JSON.stringify({ id: 'break-draft', payload: confirmed(report('Parados entre as 10h e 13h.')) }));
  useRdoStore.getState().reset();
  useRdoStore.getState().hydrate(reportDraftToRdoState(draft));
  assert.equal(suggestStandby(useRdoStore.getState()), null);
  useRdoStore.getState().hydrate(reportDraftToRdoState({ ...draft, payload: { ...draft.payload, standbySuggestionReview: undefined, standby: false } }));
  assert.equal(useRdoStore.getState().standbySuggestionReview, null);
  assert.ok(suggestStandby(useRdoStore.getState()));
  useRdoStore.getState().reset();
});

// Recibos gerados pelas versões anteriores do código. Se uma chave mudar, relatórios já revisados voltam a pedir conferência.
for (const [name, text, standbyDuration, review] of [
  ['v1', 'Equipe parada das 08:00 às 10:00 aguardando liberação.', '02:00', { version: 1, sourceKey: 'e08c1e8ec6323e5d', totalMinutes: 120, deductedBreakMinutes: 0 }],
  ['v1 com pausa sem tempo', 'Equipe parada das 08:00 às 10:00 aguardando liberação. Depois parados aguardando material.', '03:00', { version: 1, sourceKey: '665518404c838905', totalMinutes: 180, deductedBreakMinutes: 0 }],
  ['v2 com almoço descontado', 'Parados entre as 10h e 13h.', '02:00', { version: 2, sourceKey: '0d1b7586ef1c79ee', totalMinutes: 120, deductedBreakMinutes: 60, textKey: '3d1afe5c8a214b82' }],
  ['v2 com total parcial', 'Equipe parada das 08:00 às 10:00 aguardando liberação. Depois parados aguardando material.', '02:00', { version: 2, sourceKey: '2470c1f1a91067f8', totalMinutes: 120, deductedBreakMinutes: 0, textKey: '15196accc184c3a3' }],
  ['v2 sem retomada escrita', 'Equipe parada desde 08h30.', '03:00', { version: 2, sourceKey: '2ef3b91aca1c40db', totalMinutes: 180, deductedBreakMinutes: 0, textKey: 'b8bfffbda643b4bc' }]
]) {
  test(`recibo antigo continua reconhecido: ${name}`, () => {
    const { textKey, ...withoutText } = review;
    for (const receipt of textKey ? [review, withoutText] : [review]) {
      const input = report(text, { standby: true, standbyDuration, standbyMotivo: 'Conferido.', standbySuggestionReview: { standby: true, internalMinutes: 0, ...receipt } });
      assert.ok(readStandbyReviewReceipt(input.standbySuggestionReview));
      assert.equal(suggestStandby(input), null);
      // A IA, lendo de novo o mesmo texto, pode devolver outra coisa: a revisão feita continua valendo.
      if (receipt.version === 2) assert.equal(suggestStandbyFromAnalysis(input, [pause({ trecho: text, inicio: '08:00', fim: '16:00' })]), null);
      assert.equal(suggestStandbyFromAnalysis(input, []), null);
      assert.equal(suggestStandby({ ...input, dailyDescription: 'Equipe parada das 08:00 às 17:00 aguardando liberação.' }).stale, true);
    }
  });
}

test('anotação editada depois da revisão: volta atualizada, inclusive para um tempo menor', () => {
  const input = report('Equipe parada das 08:00 às 11:00 aguardando liberação.');
  const saved = confirmed(input);
  const edited = { ...saved, dailyDescription: 'Equipe parada das 08:00 às 10:00 aguardando liberação.' };
  const shorter = suggestStandby(edited);
  assert.equal(total(edited, shorter), 120);
  assert.equal(shorter.stale, true);
  assert.equal(shorter.clears, false);
  // Corrigir só a redação (mesmos horários) não reabre.
  assert.equal(suggestStandby({ ...saved, dailyDescription: 'A equipe ficou parada das 08:00 às 11:00, aguardando a liberação da área.' }), null);
  // Standby alterado à mão depois da revisão vale como registro manual.
  assert.equal(suggestStandby({ ...edited, standbyDuration: '05:00' }), null);
  assert.equal(suggestStandby({ ...edited, standbyDuration: '05:00', dailyDescription: 'Serviço executado normalmente.' }), null);
});

test('anotação sem pausa depois da revisão: propõe remover o standby, e resposta vazia da IA sozinha não remove', () => {
  const saved = confirmed(report('Equipe parada das 08:00 às 10:00 aguardando liberação.'));
  const edited = { ...saved, dailyDescription: 'Serviço executado normalmente.' };
  const clear = suggestStandby(edited);
  assert.equal(clear.clears, true);
  assert.deepEqual(clear.pauses, []);
  assert.equal(standbySuggestionWithoutTime(clear), false);
  assert.equal(suggestStandby({ ...edited, ...withoutStandbyFields(clear) }), null);
  assert.equal(suggestStandbyFromAnalysis({ ...saved, dailyDescription: 'Equipe parada das 08:00 às 10:30 aguardando liberação.' }, []), null);
});

test('pausa sem horário depois da revisão não reabre; mudar o horário revisado reabre', () => {
  const timed = 'Equipe parada das 08:00 às 10:00 aguardando liberação.';
  const saved = confirmed(report(timed));
  assert.equal(suggestStandby({ ...saved, dailyDescription: 'A equipe ficou em standby aguardando liberação.' }), null);
  const added = `${timed} À tarde a equipe ficou em standby aguardando material.`;
  assert.equal(suggestStandby({ ...saved, dailyDescription: added }), null);
  assert.equal(suggestStandbyFromAnalysis({ ...saved, dailyDescription: added }, [
    pause({ trecho: timed, inicio: '08:00', fim: '10:00' }), pause({ trecho: 'À tarde a equipe ficou em standby aguardando material' })]), null);
  assert.equal(suggestStandby({ ...saved, dailyDescription: added.replace('10:00', '11:00') }).stale, true);
});

test('IA e leitura local com os mesmos horários geram a mesma chave', () => {
  const input = report('Equipe parada das 08:00 às 10:00 aguardando liberação.');
  const ai = suggestStandbyFromAnalysis(input, [pause({ trecho: 'Equipe parada das 08:00 às 10:00', inicio: '08:00', fim: '10:00' })]);
  assert.equal(ai.key, suggestStandby(input).key);
  assert.equal(suggestStandby(confirmed(input, ai)), null);
});
