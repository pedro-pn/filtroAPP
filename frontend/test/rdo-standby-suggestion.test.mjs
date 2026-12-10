import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';

let server;
let suggestStandby;
let standbyMinutesAfterBreaks;
let reviewedStandbyFields;
let readStandbyReviewReceipt;
let suggestStandbyFromAnalysis;
let standbyAnalysisRequest;
let standbySuggestionWithoutTime;
before(async () => {
  server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  ({ suggestStandby, standbyMinutesAfterBreaks, reviewedStandbyFields, readStandbyReviewReceipt, suggestStandbyFromAnalysis, standbyAnalysisRequest, standbySuggestionWithoutTime } = await server.ssrLoadModule('/src/utils/standbySuggestion.ts'));
});
after(async () => { await server?.close(); });

function report(text, patch = {}) {
  return { dailyDescription: text, services: [], standby: false, standbyDuration: '', standbyMotivo: '',
    arrivalTime: '07:00', departureTime: '18:00', lunchBreak: '01:00',
    noturno: false, noturnoStart: '', noturnoEnd: '', noturnoInterval: '', ...patch };
}

for (const [text, minutes] of [
  ['Equipe parada das 08:00 às 10:30 por falta de energia.', 150],
  ['Das 8h às 10h aguardando liberação da área.', 120],
  ['Aguardamos liberação entre 8 e 10.', 120],
  ['A equipe ficou parada aguardando serviço entre as 10h e 13h atividade ocorreu normal depois', 180],
  ['Equipe parada entre às 10h e às 13h.', 180],
  ['Equipe parada entre 10h e 13h.', 180],
  ['Equipe parada entre as 10:00 e as 13:00.', 180],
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
  ['Equipe parada o dia inteiro aguardando liberação.', 600]
]) {
  test(`calcula o tempo explícito: ${text}`, () => {
    const result = suggestStandby(report(text));
    assert.equal(result?.totalMinutes, minutes);
    assert.equal(result?.duration, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
    assert.equal(result?.warnings.length, 0);
    assert.ok(result.evidence.every(item => result.reason.toLowerCase().includes(item.text.toLowerCase())));
  });
}

test('motivo sugerido é só o texto do colaborador, formatado em frases, sem prefixo', () => {
  assert.equal(suggestStandby(report('Equipe parada das 08:00 às 10:30 por falta de energia.')).reason,
    'Equipe parada das 08:00 às 10:30 por falta de energia.');
  // O recorte em "mas" começa em minúscula: só a inicial muda, nenhuma palavra é acrescentada.
  assert.equal(suggestStandby(report('Não houve paradas de manhã, mas paramos das 14:00 às 15:00.')).reason,
    'Paramos das 14:00 às 15:00.');
  assert.equal(suggestStandby(report('Parada das 08:00 às 09:00; aguardando material das 10:00 às 11:30')).reason,
    'Parada das 08:00 às 09:00. Aguardando material das 10:00 às 11:30.');
  // Desconto do intervalo não entra no motivo: o texto sugerido é o mesmo com ou sem intervalo na jornada.
  const withLunch = suggestStandby(report('Equipe parada entre as 10h e 13h.'));
  assert.ok(withLunch.breaks.length > 0);
  assert.equal(withLunch.reason, 'Equipe parada entre as 10h e 13h.');
  assert.doesNotMatch(withLunch.reason, /Paralisa|identificad|almo[cç]o|descontad/i);
});

test('soma atividades e observações dos serviços sem alterar o formulário', () => {
  const input = report('Parada das 08:00 às 09:00.', { services: [
    { data: { notes: 'Aguardando material das 10:00 às 11:30.' } },
    { data: { Observações: 'Parados das 15:00 às 15:30.' } }
  ] });
  const before = JSON.stringify(input);
  const result = suggestStandby(input);
  assert.equal(result.totalMinutes, 180);
  assert.deepEqual(result.evidence.map(item => item.source), ['Atividades do dia', 'Observações do serviço 1', 'Observações do serviço 2']);
  assert.equal(JSON.stringify(input), before);
});

test('não duplica a mesma anotação copiada nas atividades e nas observações', () => {
  const text = 'Equipe parada por 2 horas por falta de liberação.';
  const result = suggestStandby(report(text, { services: [{ data: { notes: text } }] }));
  assert.equal(result.totalMinutes, 120);
  assert.equal(result.evidence.length, 1);
});

test('conta intervalos coincidentes ou sobrepostos uma vez, inclusive entre serviços', () => {
  const result = suggestStandby(report('Aguardando liberação das 08:00 às 10:00.', { services: [
    { data: { notes: 'Parada das 09:00 às 11:00 por falta de acesso.' } },
    { data: { notes: 'Parados das 08:00 às 10:00.' } }
  ] }));
  assert.equal(result.totalMinutes, 180);
});

test('intervalos atravessando meia-noite também são unidos', () => {
  const result = suggestStandby(report('Parados das 23:00 às 01:00.\nParada das 00:30 às 02:00.', {
    arrivalTime: '22:00', departureTime: '06:00', lunchBreak: '00:00'
  }));
  assert.equal(result.totalMinutes, 180);
});

test('o dia inteiro usa a jornada diurna e noturna, descontando os intervalos', () => {
  const result = suggestStandby(report('Equipe parada o dia todo.', {
    arrivalTime: '07:00', departureTime: '17:00', noturno: true,
    noturnoStart: '18:00', noturnoEnd: '22:00', noturnoInterval: '00:30'
  }));
  assert.equal(result.totalMinutes, 750);
});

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
  'Ficamos parados às 08:00.',
  'Ficamos parados às 08h.',
  'Aguardando liberação até 10h30.',
  'Equipe parada desde 08h30.',
  'Parados das 08:00 às 08:00.',
  'Parada de aproximadamente 2 horas.',
  'Parada das 25:00 às 27:00.',
  'Parada das 08:75 às 09:00.',
  'Parados por 2 horas e 1 hora esperando material.',
  'Pausa em 2 horários diferentes.',
  'Parados por 1h90.',
  'Almoço das 12:00 às 13:00 e equipe parada das 14:00 às 16:00 por falta de energia.',
  'Aguardando material por 1,333 hora.',
  'Parada das 08:00 às 09:00. Parados por 2 horas por falta de material.',
  'Parados por 12 horas.',
  'Parados o dia todo.'
]) {
  test(`pede conferência em vez de inventar um total: ${text}`, () => {
    const input = report(text, text === 'Parados o dia todo.' ? { arrivalTime: '', departureTime: '' } : {});
    const result = suggestStandby(input);
    assert.equal(result?.totalMinutes, null);
    assert.equal(result?.duration, '');
    assert.ok(result?.warnings.length > 0);
  });
}

test('resumo do total não é somado novamente aos períodos discriminados', () => {
  const result = suggestStandby(report('Parada das 08:00 às 09:00; parada das 14:00 às 15:00; total de standby de 2 horas.'));
  assert.equal(result.totalMinutes, 120);
  const conflict = suggestStandby(report('Parada das 08:00 às 09:00; total de standby de 3 horas.'));
  assert.equal(conflict.totalMinutes, null);
  assert.match(conflict.warnings.join(' '), /diverge/);
});

test('standby já preenchido é preservado e a sugestão nunca soma ao valor atual', () => {
  const text = 'Parados por 2 horas.';
  for (const standbyDuration of ['02:00', '02:00:00', '03:00']) {
    assert.equal(suggestStandby(report(text, { standby: true, standbyDuration, standbyMotivo: 'Sem energia' })), null);
  }
  const result = suggestStandby(report(text, { standby: true, standbyDuration: '01:00', standbyMotivo: 'Sem energia' }));
  assert.equal(result.duration, '02:00');
  assert.equal(suggestStandby(report(text, { standby: true, standbyDuration: '02:00' })).duration, '02:00');
});

test('dispensa local não afeta o revisor: o relatório original continua gerando a sugestão', () => {
  const input = report('Parados por 2 horas.');
  assert.deepEqual(suggestStandby(input), suggestStandby(structuredClone(input)));
  const initial = suggestStandby(input);
  assert.equal(initial.key, suggestStandby({ ...input, standby: true, standbyDuration: '00:30' }).key);
  assert.notEqual(initial.key, suggestStandby({ ...input, dailyDescription: 'Parados por 3 horas.' }).key);
});

test('10h a 13h pede confirmação e desconta 1h de almoço somente após o aceite', () => {
  const result = suggestStandby(report('A equipe ficou parada aguardando serviço entre as 10h e 13h atividade ocorreu normal depois'));
  assert.equal(result.duration, '03:00');
  assert.deepEqual(result.breaks, [{ id: 'day', label: 'Intervalo de almoço', minutes: 60, maxOverlapMinutes: 60 }]);
  assert.equal(standbyMinutesAfterBreaks(result, {}), null);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 60 }), 120);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 0 }), 180);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 30 }), 150);
});

test('tempo total escrito não recebe desconto nem pergunta sobre almoço', () => {
  for (const text of ['A equipe ficou aguardando por 5h.', 'Total de standby: 05:00.', 'Equipe parada por cinco horas.']) {
    const result = suggestStandby(report(text));
    assert.equal(result.totalMinutes, 300);
    assert.deepEqual(result.breaks, []);
    assert.equal(standbyMinutesAfterBreaks(result, {}), 300);
  }
});

test('o mesmo intervalo é descontado apenas uma vez entre anotações e serviços sobrepostos', () => {
  const result = suggestStandby(report('Parados das 10h às 13h.', { services: [
    { data: { notes: 'Equipe parada das 11h às 14h.' } }
  ] }));
  assert.equal(result.totalMinutes, 240);
  assert.equal(result.breaks.length, 1);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 60 }), 180);
});

test('dia inteiro já desconta os intervalos e não solicita novo desconto', () => {
  const result = suggestStandby(report('Parados o dia inteiro.'));
  assert.equal(result.totalMinutes, 600);
  assert.deepEqual(result.breaks, []);
});

test('período da jornada inteira mantém o bruto para confirmar o desconto, sem aviso incorreto de excesso', () => {
  const result = suggestStandby(report('Parados das 07h às 18h.'));
  assert.equal(result.totalMinutes, 660);
  assert.deepEqual(result.warnings, []);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 60 }), 600);
});

test('período menor que o almoço permite apenas a parte efetivamente sobreposta', () => {
  const result = suggestStandby(report('Parados entre as 12h30 e 13h.'));
  assert.equal(result.breaks[0].maxOverlapMinutes, 30);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 60 }), null);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 30 }), 0);
  for (const value of [-1, 1.5, NaN, Infinity]) assert.equal(standbyMinutesAfterBreaks(result, { day: value }), null);
});

test('sem intervalo cadastrado não há pergunta ou desconto', () => {
  const result = suggestStandby(report('Parados entre as 10h e 13h.', { lunchBreak: '00:00' }));
  assert.deepEqual(result.breaks, []);
  assert.equal(standbyMinutesAfterBreaks(result, {}), 180);
});

test('pausa noturna pergunta somente sobre o intervalo do turno noturno', () => {
  const result = suggestStandby(report('Parados entre as 23h e 02h.', {
    noturno: true, noturnoStart: '22:00', noturnoEnd: '06:00', noturnoInterval: '01:00'
  }));
  assert.deepEqual(result.breaks.map(option => option.id), ['night']);
  assert.equal(standbyMinutesAfterBreaks(result, { night: 60 }), 120);
});

test('intervalos diurno e noturno exigem respostas independentes', () => {
  const result = suggestStandby(report('Parados das 10h às 13h; parados das 23h às 02h.', {
    noturno: true, noturnoStart: '22:00', noturnoEnd: '06:00', noturnoInterval: '00:30'
  }));
  assert.equal(result.breaks.length, 2);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 60 }), null);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 60, night: 30 }), 270);
});

test('aceite com desconto permanece válido ao reabrir; mudar a anotação ou a jornada exige nova revisão', () => {
  const input = report('Parados entre as 10h e 13h.');
  const result = suggestStandby(input);
  const fields = reviewedStandbyFields(result, '02:00', 'Espera de liberação, descontada uma hora de almoço.', 60);
  assert.equal(fields.standbySuggestionReview.deductedBreakMinutes, 60);
  const saved = JSON.parse(JSON.stringify({ ...input, ...fields }));
  assert.equal(suggestStandby(saved), null);
  assert.equal(suggestStandby({ ...saved, arrivalTime: '07:00:00', departureTime: '18:00:00', lunchBreak: '01:00:00' }), null);
  assert.ok(suggestStandby({ ...saved, dailyDescription: 'Parados entre as 10h e 14h.' }));
  assert.ok(suggestStandby({ ...saved, lunchBreak: '00:30' }));
  assert.ok(suggestStandby({ ...saved, standby: false, standbyDuration: '' }));
});

test('se o período era só intervalo, confirma sem standby e não reapresenta a mesma sugestão', () => {
  const input = report('Equipe parada entre as 12h e 13h.');
  const result = suggestStandby(input);
  const fields = reviewedStandbyFields(result, '00:00', result.reason, 60);
  assert.equal(fields.standby, false);
  assert.equal(fields.standbyDuration, '');
  assert.equal(fields.standbyMotivo, '');
  assert.equal(suggestStandby({ ...input, ...fields }), null);
});

test('recibos antigos, incompletos ou inválidos não ocultam uma sugestão pendente', () => {
  for (const value of [undefined, null, {}, { version: 1, sourceKey: 'invalid' },
    { version: 1, sourceKey: 'a'.repeat(16), standby: false, totalMinutes: 60, deductedBreakMinutes: 0 }]) {
    assert.equal(readStandbyReviewReceipt(value), null);
    assert.ok(suggestStandby(report('Parados entre as 10h e 13h.', { standbySuggestionReview: value })));
  }
});

test('o aceite do desconto sobrevive ao rascunho e não é herdado por um rascunho antigo', async () => {
  const { reportDraftToRdoState } = await server.ssrLoadModule('/src/utils/reportDraft.ts');
  const { useRdoStore } = await server.ssrLoadModule('/src/store/rdoStore.ts');
  const input = report('Parados entre as 10h e 13h.');
  const fields = reviewedStandbyFields(suggestStandby(input), '02:00', 'Aguardando liberação.', 60);
  const draft = JSON.parse(JSON.stringify({ id: 'break-draft', payload: { ...input, ...fields } }));
  useRdoStore.getState().reset();
  useRdoStore.getState().hydrate(reportDraftToRdoState(draft));
  assert.equal(suggestStandby(useRdoStore.getState()), null);
  useRdoStore.getState().hydrate(reportDraftToRdoState({ ...draft, payload: { ...draft.payload, standbySuggestionReview: undefined, standby: false } }));
  assert.equal(useRdoStore.getState().standbySuggestionReview, null);
  assert.ok(suggestStandby(useRdoStore.getState()));
  useRdoStore.getState().reset();
});

// --- Responsabilidade da pausa: cliente (standby no RDO) x nossa conta (registro interno) ---

for (const [text, expected] of [
  ['Equipe parada das 08:00 às 10:00 aguardando PT.', 'client'],
  ['Aguardando liberação da APR por 2 horas.', 'client'],
  ['Parados por 1 hora por falta de energia.', 'client'],
  ['Equipe parada 2 horas sem frente de serviço.', 'client'],
  ['Parados por 2 horas por falha de energia.', 'client'],
  ['Equipe parada por 2 horas devido a falha na bomba.', 'internal'],
  ['Paralisação de 1 hora: mangueira rompeu e foi feito reparo.', 'internal'],
  ['Parados por 3 horas após acidente com colaborador.', 'internal'],
  ['Parados por 2 horas.', null]
]) {
  test(`identifica a responsabilidade da pausa (${expected ?? 'indefinida'}): ${text}`, () => {
    assert.equal(suggestStandby(report(text)).responsibility, expected);
  });
}

test('causas diferentes em trechos distintos sugerem "parte de cada" e pré-calculam nossa parte', () => {
  const result = suggestStandby(report('Parados por 2 horas aguardando PT. Parados por 1 hora por falha na bomba.'));
  assert.equal(result.responsibility, 'both');
  assert.equal(result.totalMinutes, 180);
  assert.equal(result.internalMinutes, 60);
});

test('pausa por nossa conta não vira standby do RDO e fica só no registro interno', () => {
  const suggestion = suggestStandby(report('Equipe parada por 2 horas devido a falha na bomba.'));
  const fields = reviewedStandbyFields(suggestion, '02:00', 'Falha na bomba.', 0, 'internal');
  assert.equal(fields.standby, false);
  assert.equal(fields.standbyDuration, '');
  assert.equal(fields.internalStandby, true);
  assert.equal(fields.internalStandbyDuration, '02:00');
  assert.equal(fields.internalStandbyMotivo, 'Falha na bomba.');
  assert.equal(fields.standbySuggestionReview.internalMinutes, 120);
  // A mesma anotação não volta a sugerir após a decisão.
  assert.equal(suggestStandby(report('Equipe parada por 2 horas devido a falha na bomba.', fields)), null);
});

test('"parte de cada" divide o total entre cliente e nossa conta', () => {
  const text = 'Parados por 2 horas aguardando PT. Parados por 1 hora por falha na bomba.';
  const suggestion = suggestStandby(report(text));
  const fields = reviewedStandbyFields(suggestion, '03:00', 'PT e bomba.', 0, 'both', '01:00');
  assert.equal(fields.standby, true);
  assert.equal(fields.standbyDuration, '02:00');
  assert.equal(fields.internalStandby, true);
  assert.equal(fields.internalStandbyDuration, '01:00');
  assert.equal(suggestStandby(report(text, fields)), null);
});

test('registro manual somando cliente + nossa conta cobre a pausa detectada', () => {
  const input = report('Parados por 3 horas.', {
    standby: true, standbyDuration: '02:00', standbyMotivo: 'Aguardando PT',
    internalStandby: true, internalStandbyDuration: '01:00', internalStandbyMotivo: 'Falha na bomba'
  });
  assert.equal(suggestStandby(input), null);
});

// --- Revisão desatualizada: o texto muda depois que a sugestão foi aplicada ---

test('anotação editada depois de aplicar a sugestão: a sugestão volta atualizada, inclusive para um tempo menor', () => {
  const input = report('Equipe parada das 08:00 às 12:00 aguardando liberação.');
  const suggestion = suggestStandby(input);
  const fields = reviewedStandbyFields(suggestion, suggestion.duration, suggestion.reason, 0, 'client');
  assert.equal(suggestStandby({ ...input, ...fields }), null);
  const shorter = suggestStandby({ ...input, ...fields, dailyDescription: 'Equipe parada das 08:00 às 10:00 aguardando liberação.' });
  assert.equal(shorter.totalMinutes, 120);
  assert.equal(shorter.stale, true);
  assert.equal(shorter.clears, false);
  // Corrigir só a redação (mesmos horários) não reabre a revisão.
  assert.equal(suggestStandby({ ...input, ...fields, dailyDescription: 'A equipe ficou parada das 08:00 às 12:00, aguardando a liberação da área.' }), null);
});

test('anotação sem pausa depois de aplicar a sugestão: propõe remover o standby aplicado', () => {
  const input = report('Equipe parada das 08:00 às 10:00 aguardando liberação.');
  const suggestion = suggestStandby(input);
  const fields = reviewedStandbyFields(suggestion, suggestion.duration, suggestion.reason, 0, 'client');
  const edited = { ...input, ...fields, dailyDescription: 'Serviço executado normalmente.' };
  const clear = suggestStandby(edited);
  assert.equal(clear.clears, true);
  assert.equal(clear.totalMinutes, 0);
  assert.deepEqual(clear.evidence, []);
  const cleared = reviewedStandbyFields(clear, '00:00', '', 0);
  assert.equal(cleared.standby, false);
  assert.equal(cleared.internalStandby, false);
  assert.equal(suggestStandby({ ...edited, ...cleared }), null);
});

test('standby alterado à mão depois da sugestão continua valendo como registro manual', () => {
  const input = report('Equipe parada das 08:00 às 12:00 aguardando liberação.');
  const suggestion = suggestStandby(input);
  const fields = reviewedStandbyFields(suggestion, suggestion.duration, suggestion.reason, 0, 'client');
  const manual = { ...input, ...fields, standbyDuration: '05:00', dailyDescription: 'Equipe parada das 08:00 às 10:00 aguardando liberação.' };
  assert.equal(suggestStandby(manual), null);
  assert.equal(suggestStandby({ ...manual, dailyDescription: 'Serviço executado normalmente.' }), null);
});

test('recibo antigo (versão 1) continua reconhecido; mudar a anotação reabre a revisão', () => {
  // Gerado pelo código anterior à análise por IA para esta anotação e jornada.
  const text = 'Equipe parada das 08:00 às 10:00 aguardando liberação.';
  const legacy = { standby: true, standbyDuration: '02:00', standbyMotivo: `Paralisações registradas: ${text}`,
    standbySuggestionReview: { version: 1, sourceKey: 'e08c1e8ec6323e5d', standby: true, totalMinutes: 120, deductedBreakMinutes: 0, internalMinutes: 0 } };
  const input = report(text, legacy);
  assert.ok(readStandbyReviewReceipt(input.standbySuggestionReview));
  assert.equal(suggestStandby(input), null);
  assert.equal(suggestStandbyFromAnalysis(input, [pause({ trecho: text, inicio: '08:00', fim: '10:00', responsabilidade: 'cliente' })]), null);
  const edited = suggestStandby({ ...input, dailyDescription: 'Equipe parada das 08:00 às 11:00 aguardando liberação.' });
  assert.equal(edited.stale, true);
  assert.equal(edited.totalMinutes, 180);
});

// --- Pausas extraídas pelo GPT: as contas continuam determinísticas no frontend ---

function pause(patch = {}) {
  return { fonte: 0, trecho: '', inicio: null, fim: null, duracaoMinutos: null, diaInteiro: false,
    resumoDoTotal: false, tempoIncerto: false, responsabilidade: 'indefinida', ...patch };
}

test('queda de energia com restabelecimento (atravessando a meia-noite) vira o intervalo correto', () => {
  const text = 'Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05;';
  const input = report(text, { arrivalTime: '07:00', departureTime: '19:00', lunchBreak: '01:00',
    noturno: true, noturnoStart: '19:00', noturnoEnd: '07:00', noturnoInterval: '01:00' });
  const result = suggestStandbyFromAnalysis(input, [pause({ trecho: 'Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05', inicio: '22:57', fim: '02:05', responsabilidade: 'cliente' })]);
  assert.equal(result.method, 'ai');
  assert.equal(result.totalMinutes, 188);
  assert.equal(result.duration, '03:08');
  assert.equal(result.responsibility, 'client');
  assert.deepEqual(result.breaks.map(option => option.id), ['night']);
  assert.equal(standbyMinutesAfterBreaks(result, { night: 0 }), 188);
});

test('pausas da IA em várias fontes: união de horários, resumo do total e responsabilidade mista', () => {
  const input = report('Aguardando PT das 08:00 às 10:00. Total de standby: 3 horas.', { services: [
    { data: { notes: 'Bomba travou; parados das 09:00 às 11:00.' } }
  ] });
  const result = suggestStandbyFromAnalysis(input, [
    pause({ trecho: 'Aguardando PT das 08:00 às 10:00', inicio: '08:00', fim: '10:00', responsabilidade: 'cliente' }),
    pause({ trecho: 'Total de standby: 3 horas', duracaoMinutos: 180, resumoDoTotal: true }),
    pause({ fonte: 1, trecho: 'Bomba travou; parados das 09:00 às 11:00', inicio: '09:00', fim: '11:00', responsabilidade: 'nossa_conta' })
  ]);
  assert.equal(result.totalMinutes, 180);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.responsibility, 'both');
  assert.deepEqual(result.evidence.map(item => item.source), ['Atividades do dia', 'Atividades do dia', 'Observações do serviço 1']);
});

test('pausa da IA com tempo incerto pede conferência; fonte inexistente é ignorada; lista vazia não sugere', () => {
  const input = report('Equipe aguardando liberação por cerca de 2 horas.');
  const uncertain = suggestStandbyFromAnalysis(input, [pause({ trecho: 'Equipe aguardando liberação por cerca de 2 horas', duracaoMinutos: 120, tempoIncerto: true })]);
  assert.equal(uncertain.totalMinutes, null);
  assert.ok(uncertain.warnings.length > 0);
  assert.equal(suggestStandbyFromAnalysis(input, [pause({ fonte: 5, trecho: 'x', duracaoMinutos: 60 })]), null);
  assert.equal(suggestStandbyFromAnalysis(input, []), null);
});

test('IA e palavras-chave com os mesmos horários geram a mesma chave: aplicar por uma não reabre pela outra', () => {
  const text = 'Equipe parada das 08:00 às 10:00 aguardando liberação.';
  const input = report(text);
  const local = suggestStandby(input);
  const ai = suggestStandbyFromAnalysis(input, [pause({ trecho: 'Equipe parada das 08:00 às 10:00 aguardando liberação', inicio: '08:00', fim: '10:00', responsabilidade: 'cliente' })]);
  assert.equal(ai.key, local.key);
  const fields = reviewedStandbyFields(ai, ai.duration, ai.reason, 0, 'client');
  assert.equal(suggestStandby({ ...input, ...fields }), null);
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

test('palavras-chave (reserva sem IA) ao menos apontam a queda de energia para conferência', () => {
  const result = suggestStandby(report('Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05;'));
  assert.equal(result.method, 'local');
  assert.equal(result.evidence.length, 1);
  assert.equal(result.totalMinutes, null);
});

// --- Continuação: frases que detalham a mesma parada não somam nem travam o total ---

test('continuação da pausa anterior entra nos trechos e no motivo, sem somar nem exigir tempo próprio', () => {
  const lines = [
    'Às 14h10 houve queda de energia na planta, com restabelecimento às 15h40;',
    'Foi identificado vazamento de vapor na contenção;',
    'As atividades foram paralisadas preventivamente;',
    'A equipe permaneceu aguardando a normalização da condição.'
  ];
  const input = report('', { services: [{ data: { notes: lines.join('\n') } }] });
  const base = pause({ fonte: 1, trecho: 'Às 14h10 houve queda de energia na planta, com restabelecimento às 15h40', inicio: '14:10', fim: '15:40', responsabilidade: 'cliente' });
  const result = suggestStandbyFromAnalysis(input, [
    base,
    pause({ fonte: 1, trecho: 'As atividades foram paralisadas preventivamente', continuacao: true, responsabilidade: 'cliente' }),
    pause({ fonte: 1, trecho: 'A equipe permaneceu aguardando a normalização da condição', continuacao: true, responsabilidade: 'indefinida' })
  ]);
  assert.equal(result.totalMinutes, 90);
  assert.equal(result.duration, '01:30');
  assert.deepEqual(result.warnings, []);
  assert.equal(result.evidence.length, 3);
  assert.equal(result.reason, 'Às 14h10 houve queda de energia na planta, com restabelecimento às 15h40. '
    + 'As atividades foram paralisadas preventivamente. A equipe permaneceu aguardando a normalização da condição.');
  assert.equal(result.responsibility, 'client');
  // A chave depende só dos tempos: com ou sem as continuações, a revisão é a mesma.
  assert.equal(result.key, suggestStandbyFromAnalysis(input, [base]).key);
});

test('continuação sem pausa anterior vira pausa comum sem tempo e pede conferência', () => {
  const input = report('As atividades foram paralisadas preventivamente.');
  const result = suggestStandbyFromAnalysis(input, [pause({ trecho: 'As atividades foram paralisadas preventivamente', continuacao: true })]);
  assert.equal(result.totalMinutes, null);
  assert.ok(result.warnings.length > 0);
});

test('continuação por nossa conta não duplica os minutos internos de "parte de cada"', () => {
  const input = report('Bomba travou das 08h às 09h; equipe aguardando o reparo. Aguardando PT das 10h às 11h.');
  const result = suggestStandbyFromAnalysis(input, [
    pause({ trecho: 'Bomba travou das 08h às 09h', inicio: '08:00', fim: '09:00', responsabilidade: 'nossa_conta' }),
    pause({ trecho: 'equipe aguardando o reparo', continuacao: true, responsabilidade: 'nossa_conta' }),
    pause({ trecho: 'Aguardando PT das 10h às 11h', inicio: '10:00', fim: '11:00', responsabilidade: 'cliente' })
  ]);
  assert.equal(result.totalMinutes, 120);
  assert.equal(result.responsibility, 'both');
  assert.equal(result.internalMinutes, 60);
});

// --- Total parcial: pausa sem tempo não apaga o tempo das que têm horário ---

test('pausa nova sem tempo (outra causa, depois da primeira) não apaga o tempo conhecido: total parcial com aviso', () => {
  // Mesma estrutura de um RDO real: jornada 22:00–08:00, queda de energia com horário e, "posteriormente",
  // outra condição que paralisou as atividades sem horário de retorno.
  const notes = 'Durante o turno, houve uma queda de energia às 22h57, com restabelecimento às 02h05.\n\n'
    + 'Posteriormente, foi identificado vazamento de vapor na contenção. Diante dessa condição, as atividades foram paralisadas preventivamente.\n\n'
    + 'A equipe permaneceu aguardando a normalização da condição.';
  const input = report('', { arrivalTime: '22:00', departureTime: '08:00', lunchBreak: '01:00', services: [{ data: { notes } }] });
  const result = suggestStandbyFromAnalysis(input, [
    pause({ fonte: 1, trecho: 'Durante o turno, houve uma queda de energia às 22h57, com restabelecimento às 02h05.', inicio: '22:57', fim: '02:05', responsabilidade: 'cliente' }),
    pause({ fonte: 1, trecho: 'Diante dessa condição, as atividades foram paralisadas preventivamente.', tempoIncerto: true, responsabilidade: 'cliente' }),
    pause({ fonte: 1, trecho: 'A equipe permaneceu aguardando a normalização da condição.', continuacao: true, responsabilidade: 'cliente' })
  ]);
  assert.equal(result.totalMinutes, 188);
  assert.equal(result.duration, '03:08');
  assert.equal(result.partial, true);
  assert.match(result.warnings.join(' '), /pausa sem tempo definido/);
  // O período cruza a jornada 22:00–08:00: pergunta sobre o intervalo de 1 h antes de aplicar.
  assert.deepEqual(result.breaks.map(option => [option.id, option.maxOverlapMinutes]), [['day', 60]]);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 0 }), 188);
  assert.equal(standbyMinutesAfterBreaks(result, { day: 60 }), 128);
});

test('palavras-chave: pausa com horário seguida de outra sem tempo também preenche o total parcial', () => {
  const result = suggestStandby(report('Equipe parada das 08:00 às 10:00 aguardando liberação. Depois parados aguardando material.'));
  assert.equal(result.totalMinutes, 120);
  assert.equal(result.partial, true);
  assert.equal(result.evidence.length, 2);
});

test('sem nenhuma pausa com tempo, o total continua vazio e sem aviso de parcial', () => {
  const result = suggestStandby(report('Equipe parada aguardando liberação. Depois parados aguardando material.'));
  assert.equal(result.totalMinutes, null);
  assert.equal(result.partial, false);
  assert.doesNotMatch(result.warnings.join(' '), /pausa sem tempo definido/);
});

test('recibo v1 de anotação com pausa sem tempo continua reconhecido (chave calculada pela regra antiga)', () => {
  // Gerado pelo código anterior à análise por IA: na época o total vinha vazio e o revisor informou 03:00.
  const input = report('Equipe parada das 08:00 às 10:00 aguardando liberação. Depois parados aguardando material.', {
    standby: true, standbyDuration: '03:00', standbyMotivo: 'Liberação e material.',
    standbySuggestionReview: { version: 1, sourceKey: '665518404c838905', standby: true, totalMinutes: 180, deductedBreakMinutes: 0, internalMinutes: 0 }
  });
  assert.equal(suggestStandby(input), null);
});

// --- Pausa sem horário nem duração: no envio vira só um aviso, sem abrir o diálogo ---

test('pausa sem horário nem duração é só aviso; com algum tempo ou para remover, abre o diálogo', () => {
  assert.equal(standbySuggestionWithoutTime(suggestStandby(report('Equipe parada aguardando liberação. Depois parados aguardando material.'))), true);
  assert.equal(standbySuggestionWithoutTime(suggestStandbyFromAnalysis(report('Atividades paralisadas preventivamente.'),
    [pause({ trecho: 'Atividades paralisadas preventivamente', tempoIncerto: true, responsabilidade: 'cliente' })])), true);
  // Qualquer trecho com tempo (inclusive total parcial ou horários que não fecham) segue para a conferência no diálogo.
  assert.equal(standbySuggestionWithoutTime(suggestStandby(report('Equipe parada das 08:00 às 10:00 aguardando liberação.'))), false);
  assert.equal(standbySuggestionWithoutTime(suggestStandby(report('Equipe parada das 08:00 às 10:00 aguardando liberação. Depois parados aguardando material.'))), false);
  assert.equal(standbySuggestionWithoutTime(suggestStandby(report('Parada das 08:00 às 09:00. Depois parados por 30 minutos.'))), false);
  // Standby aplicado por uma sugestão anterior: anotação sem pausa ainda propõe remover no diálogo.
  const input = report('Equipe parada das 08:00 às 10:00 aguardando liberação.');
  const applied = suggestStandby(input);
  const fields = reviewedStandbyFields(applied, applied.duration, applied.reason, 0, 'client');
  const clear = suggestStandby({ ...input, ...fields, dailyDescription: 'Serviço executado normalmente.' });
  assert.equal(clear.clears, true);
  assert.equal(standbySuggestionWithoutTime(clear), false);
  // Revisão que confirmou "sem standby" (o período era só o almoço) e anotação trocada por pausa sem tempo: só aviso.
  const lunch = report('Equipe parada das 12:00 às 13:00 aguardando liberação.');
  const onlyBreak = suggestStandby(lunch);
  const confirmed = reviewedStandbyFields(onlyBreak, '00:00', '', 60);
  assert.equal(confirmed.standby, false);
  const untimed = suggestStandby({ ...lunch, ...confirmed, dailyDescription: 'Equipe parada aguardando liberação.' });
  assert.equal(untimed.stale, true);
  assert.equal(standbySuggestionWithoutTime(untimed), true);
});

// --- Standby já cadastrado: pausa sem tempo escrito nas anotações não reabre nada ---

test('standby cadastrado à mão e anotação "a equipe ficou em standby" sem horário: nada a sugerir', () => {
  const text = 'A equipe ficou em standby aguardando liberação da PT.';
  const manual = report(text, { standby: true, standbyDuration: '03:00', standbyMotivo: 'Aguardando liberação da PT.' });
  assert.equal(suggestStandby(manual), null);
  // A IA pode ler a frase como o dia inteiro ou como tempo incerto: o cadastro continua valendo.
  assert.equal(suggestStandbyFromAnalysis(manual, [pause({ trecho: text, diaInteiro: true, responsabilidade: 'cliente' })]), null);
  assert.equal(suggestStandbyFromAnalysis(manual, [pause({ trecho: text, tempoIncerto: true, responsabilidade: 'cliente' })]), null);
  // Também com o motivo em branco ou só a pausa por nossa conta cadastrada.
  assert.equal(suggestStandbyFromAnalysis({ ...manual, standbyMotivo: '' }, [pause({ trecho: text, diaInteiro: true })]), null);
  const internal = report(text, { internalStandby: true, internalStandbyDuration: '01:00', internalStandbyMotivo: 'Falha na bomba.' });
  assert.equal(suggestStandby(internal), null);
  // Sem standby cadastrado, a mesma anotação continua virando aviso (sem tempo) ou sugestão do dia inteiro.
  assert.equal(standbySuggestionWithoutTime(suggestStandby(report(text))), true);
  assert.equal(suggestStandbyFromAnalysis(report(text), [pause({ trecho: text, diaInteiro: true })]).totalMinutes, 600);
  // Horário escrito acima do cadastrado continua pedindo conferência.
  assert.equal(suggestStandby({ ...manual, dailyDescription: 'Equipe em standby das 08:00 às 12:00 aguardando PT.' }).totalMinutes, 240);
});

test('standby aplicado pela revisão e anotação reescrita sem horário: não reabre a revisão', () => {
  const input = report('Equipe parada das 08:00 às 10:00 aguardando liberação.');
  const applied = suggestStandby(input);
  const saved = { ...input, ...reviewedStandbyFields(applied, applied.duration, applied.reason, 0, 'client') };
  const rewritten = { ...saved, dailyDescription: 'A equipe ficou em standby aguardando liberação.' };
  assert.equal(suggestStandby(rewritten), null);
  assert.equal(suggestStandbyFromAnalysis(rewritten, [pause({ trecho: 'A equipe ficou em standby aguardando liberação', diaInteiro: true })]), null);
});

test('pausa sem tempo acrescentada depois da revisão não reabre; mudar o horário revisado reabre', () => {
  const timed = 'Equipe parada das 08:00 às 10:00 aguardando liberação.';
  const input = report(timed);
  const applied = suggestStandby(input);
  const saved = { ...input, ...reviewedStandbyFields(applied, applied.duration, applied.reason, 0, 'client') };
  const added = `${timed} À tarde a equipe ficou em standby aguardando material.`;
  assert.equal(suggestStandby({ ...saved, dailyDescription: added }), null);
  assert.equal(suggestStandbyFromAnalysis({ ...saved, dailyDescription: added }, [
    pause({ trecho: 'Equipe parada das 08:00 às 10:00 aguardando liberação', inicio: '08:00', fim: '10:00', responsabilidade: 'cliente' }),
    pause({ trecho: 'À tarde a equipe ficou em standby aguardando material', tempoIncerto: true })
  ]), null);
  const changed = suggestStandby({ ...saved, dailyDescription: `Equipe parada das 08:00 às 11:00 aguardando liberação. À tarde a equipe ficou em standby aguardando material.` });
  assert.equal(changed.stale, true);
  assert.equal(changed.totalMinutes, 180);
  assert.equal(changed.partial, true);
});

// --- Revisão feita continua valendo enquanto as anotações e a jornada forem as revisadas ---

test('recibo antigo (sem impressão do texto): nova análise da IA vazia ou diferente não reabre nem propõe remover o standby', () => {
  // Caso real (2026-12-07): turno 22:00–08:00, anotação "stand by"; o colaborador informou 09:00 sobre a pausa sem tempo.
  const input = report('stand by', { arrivalTime: '22:00', departureTime: '08:00', lunchBreak: '01:00:00' });
  const reviewed = suggestStandby(input);
  assert.equal(reviewed.totalMinutes, null);
  const { textKey: _ignored, ...legacyReceipt } = reviewedStandbyFields(reviewed, '09:00', 'Stand by.', 0, 'client').standbySuggestionReview;
  const saved = { ...input, standby: true, standbyDuration: '09:00', standbyMotivo: 'Stand by.', standbySuggestionReview: legacyReceipt };
  assert.equal(suggestStandbyFromAnalysis(saved, []), null, 'resposta vazia da IA não propõe remover');
  assert.equal(suggestStandbyFromAnalysis(saved, [pause({ trecho: 'stand by', diaInteiro: true })]), null, 'IA lendo o dia inteiro não reabre');
  assert.equal(suggestStandby(saved), null);
  // Com a anotação realmente sem pausa, a remoção continua sendo proposta.
  const clear = suggestStandbyFromAnalysis({ ...saved, dailyDescription: 'Serviço executado normalmente.' }, []);
  assert.equal(clear.clears, true);
});

test('recibo novo guarda a impressão do texto: mesma anotação não reabre; mudar horário ou jornada reabre', () => {
  const input = report('Houve queda de energia às 22h57, com restabelecimento às 02h05.', { arrivalTime: '22:00', departureTime: '08:00' });
  const energia = pause({ trecho: 'Houve queda de energia às 22h57, com restabelecimento às 02h05', inicio: '22:57', fim: '02:05', responsabilidade: 'cliente' });
  const suggestion = suggestStandbyFromAnalysis(input, [energia]);
  const fields = reviewedStandbyFields(suggestion, suggestion.duration, suggestion.reason, 0, 'client');
  assert.match(fields.standbySuggestionReview.textKey, /^[0-9a-f]{16}$/);
  assert.ok(readStandbyReviewReceipt(fields.standbySuggestionReview));
  const saved = { ...input, ...fields };
  // A IA, analisando de novo o mesmo texto, devolve outra leitura (ou nada): a revisão feita continua valendo.
  assert.equal(suggestStandbyFromAnalysis(saved, [{ ...energia, inicio: null, fim: null, tempoIncerto: true }]), null);
  assert.equal(suggestStandbyFromAnalysis(saved, []), null);
  // Mudou o horário na anotação: reabre com a nova conta.
  const edited = suggestStandbyFromAnalysis({ ...saved, dailyDescription: 'Houve queda de energia às 22h57, com restabelecimento às 01h05.' },
    [{ ...energia, trecho: 'Houve queda de energia às 22h57, com restabelecimento às 01h05', fim: '01:05' }]);
  assert.equal(edited.stale, true);
  assert.equal(edited.totalMinutes, 128);
  // Mudou só a jornada: também reabre.
  assert.equal(suggestStandbyFromAnalysis({ ...saved, departureTime: '07:00' }, [energia]).stale, true);
  assert.equal(readStandbyReviewReceipt({ ...fields.standbySuggestionReview, textKey: 'não é hex' }), null);
});

test('somente turno noturno: intervalo vira de janta e a jornada vai para a IA como noturna', () => {
  const night = { arrivalTime: '19:00', departureTime: '07:00', lunchBreak: '01:00', somenteNoturno: true };
  const result = suggestStandby(report('Equipe parada entre 22h e 01h aguardando liberação.', night));
  assert.equal(result.duration, '03:00');
  assert.deepEqual(result.breaks, [{ id: 'day', label: 'Intervalo de janta', minutes: 60, maxOverlapMinutes: 60 }]);
  assert.notEqual(result.key, suggestStandby(report('Equipe parada entre 22h e 01h aguardando liberação.', { ...night, somenteNoturno: false })).key);
  assert.deepEqual(standbyAnalysisRequest(report('Parados por 1 hora.', night)).jornada, {
    diurna: null,
    noturna: { entrada: '19:00', saida: '07:00', intervalo: '01:00' }
  });
});
