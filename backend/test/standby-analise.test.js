import assert from 'node:assert/strict';
import test from 'node:test';

process.env.OPENAI_API_KEY = '';
const {
  INSTRUCOES_STANDBY,
  MAX_CARACTERES_TOTAL,
  analisarStandby,
  definirOrcamentoStandby,
  limparCacheStandby,
  normalizarPausas
} = await import('../src/lib/anotacoes/standby.js');
const { createStandbyAnaliseRouter } = await import('../src/routes/resources/standby-analise.js');

const jornada = { diurna: { entrada: '07:00', saida: '19:00', intervalo: '01:00' }, noturna: { entrada: '19:00', saida: '07:00', intervalo: '01:00' } };
const quedaDeEnergia = 'Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05;';

function pausa(patch = {}) {
  return { fonte: 0, trecho: '', inicio: null, fim: null, fimOrigem: null, duracaoMinutos: null, diaInteiro: false,
    resumoDoTotal: false, tempoIncerto: false, continuacao: false, responsabilidade: 'cliente', ...patch };
}
function respostaFalsa(pausas, extra = {}) {
  return { status: 'completed', model: 'gpt-6-luna', output_text: JSON.stringify({ pausas }),
    usage: { input_tokens: 700, output_tokens: 80, output_tokens_details: { reasoning_tokens: 0 } }, ...extra };
}
// Simula a regra real da API de Respostas: com json_object, a palavra "json" precisa estar na ENTRADA
// (nas instruções não basta). Sem isso, a API devolve 400 — foi o que aconteceu em produção.
function erroDaApi(status, code, param) {
  return Object.assign(new Error(`erro ${status}`), { status, code, param });
}
function openaiFalso(handler) {
  const chamadas = [];
  return { chamadas, responses: { create: async params => {
    chamadas.push(params);
    if (params.text?.format?.type === 'json_object' && !/json/i.test(String(params.input))) {
      throw erroDaApi(400, 'invalid_request_error', 'input');
    }
    return handler(params);
  } } };
}
function corpoDaEntrada(input) {
  return JSON.parse(String(input).slice(String(input).indexOf('\n') + 1));
}

const orcamentoFalso = { reservas: [], tokens: [], bloquear: null };
test.beforeEach(() => {
  limparCacheStandby();
  orcamentoFalso.reservas = [];
  orcamentoFalso.tokens = [];
  orcamentoFalso.bloquear = null;
  definirOrcamentoStandby({
    reservar: async ({ userId }) => {
      if (orcamentoFalso.bloquear) throw orcamentoFalso.bloquear;
      orcamentoFalso.reservas.push(userId);
    },
    registrar: async ({ tokens }) => { orcamentoFalso.tokens.push(tokens); }
  });
});

test('queda de energia com restabelecimento: chamada em JSON simples, anotações só no input', async () => {
  const openai = openaiFalso(() => respostaFalsa([pausa({
    trecho: 'Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05', inicio: '22:57', fim: '02:05', fimOrigem: 'escrito', responsabilidade: 'cliente'
  })]));
  const r = await analisarStandby({ fontes: [{ indice: 0, nome: 'Atividades do dia', texto: quedaDeEnergia }], jornada }, { usuarioId: 'u1', openai });
  assert.deepEqual(r.pausas, [pausa({ trecho: 'Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05', inicio: '22:57', fim: '02:05',
    inicioOrigem: 'escrito', fimOrigem: 'escrito', responsabilidade: 'cliente' })]);
  const [p] = openai.chamadas;
  assert.equal(p.store, false);
  assert.equal(p.instructions, INSTRUCOES_STANDBY);
  assert.match(p.input.split('\n')[0], /JSON/);
  assert.deepEqual(corpoDaEntrada(p.input), { jornada, fontes: [{ indice: 0, nome: 'Atividades do dia', texto: quedaDeEnergia }] });
  // JSON simples (o json_schema estrito deixava cada chamada várias vezes mais lenta); a validação é do backend.
  assert.deepEqual(p.text.format, { type: 'json_object' });
  assert.match(p.instructions, /Responda somente com um objeto JSON/);
  assert.match(p.safety_identifier, /^[0-9a-f]{32}$/);
  // Limite diário próprio (não consome as adequações do usuário).
  assert.deepEqual(orcamentoFalso.reservas, ['standby:u1']);
  assert.deepEqual(orcamentoFalso.tokens, [780]);
  assert.match(INSTRUCOES_STANDBY, /queda de energia às 22h57, com restabelecimento às 02h05/);
});

test('formato json_schema continua disponível para comparação, com cache separado; formato desconhecido é recusado', async () => {
  const openai = openaiFalso(() => respostaFalsa([]));
  const entrada = { fontes: [{ indice: 0, nome: 'Atividades do dia', texto: 'Serviço normal.' }], jornada };
  await analisarStandby(entrada, { openai });
  await analisarStandby(entrada, { openai, formato: 'json_schema' });
  assert.equal(openai.chamadas.length, 2);
  assert.equal(openai.chamadas[1].text.format.type, 'json_schema');
  assert.equal(openai.chamadas[1].text.format.strict, true);
  assert.ok(openai.chamadas[1].text.format.schema.properties.pausas.items.required.includes('continuacao'));
  await assert.rejects(analisarStandby(entrada, { openai, formato: 'texto' }), e => e.status === 400);
});

test('se a API recusar o JSON simples (400), repete uma vez com o esquema estrito e registra o motivo sem conteúdo', async () => {
  const linhas = [];
  const original = console.warn;
  console.warn = linha => linhas.push(String(linha));
  let r;
  const openai = openaiFalso(params => {
    if (params.text.format.type === 'json_object') throw erroDaApi(400, 'invalid_value', 'text.format');
    return respostaFalsa([pausa({ trecho: 'Equipe parada por 2 horas', duracaoMinutos: 120 })]);
  });
  try {
    r = await analisarStandby({ fontes: [{ indice: 0, nome: 'x', texto: 'Equipe parada por 2 horas.' }], jornada }, { usuarioId: 'u1', openai });
  } finally {
    console.warn = original;
  }
  assert.deepEqual(openai.chamadas.map(c => c.text.format.type), ['json_object', 'json_schema']);
  assert.equal(r.pausas[0].duracaoMinutos, 120);
  assert.deepEqual(JSON.parse(linhas[0]), { evento: 'standby_formato_recusado', formato: 'json_object', status: 400, codigoOpenai: 'invalid_value', param: 'text.format' });
  assert.doesNotMatch(linhas.join('\n'), /Equipe parada/);
});

test('erro da OpenAI: padronizado para o usuário, com código e parâmetro no log e a causa só para diagnóstico', async () => {
  const linhas = [];
  const original = console.warn;
  console.warn = linha => linhas.push(String(linha));
  let falha;
  try {
    await analisarStandby({ fontes: [{ indice: 0, nome: 'x', texto: 'Parados por 1 hora.' }], jornada },
      { openai: openaiFalso(() => { throw erroDaApi(400, 'invalid_request_error', 'input'); }), formato: 'json_schema' });
  } catch (error) {
    falha = error;
  } finally {
    console.warn = original;
  }
  assert.deepEqual([falha.status, falha.codigo], [502, 'FALHA_OPENAI']);
  assert.equal(falha.cause.code, 'invalid_request_error');
  assert.ok(!Object.keys(falha).includes('cause')); // não vai junto se o erro for serializado
  assert.deepEqual(JSON.parse(linhas.at(-1)), { evento: 'standby_analise_falhou', codigo: 'FALHA_OPENAI', status: 400, codigoOpenai: 'invalid_request_error', param: 'input' });
});

test('mesmo conteúdo reaproveita o resultado (sem nova chamada nem custo), inclusive para outro usuário', async () => {
  const openai = openaiFalso(() => respostaFalsa([]));
  const entrada = { fontes: [{ indice: 0, nome: 'Atividades do dia', texto: 'Serviço normal.' }], jornada };
  await analisarStandby(entrada, { usuarioId: 'u1', openai });
  await analisarStandby(entrada, { usuarioId: 'u2', openai });
  assert.equal(openai.chamadas.length, 1);
  assert.equal(orcamentoFalso.reservas.length, 1);
  await analisarStandby({ ...entrada, jornada: { ...jornada, noturna: null } }, { usuarioId: 'u1', openai });
  assert.equal(openai.chamadas.length, 2);
});

test('sem anotação não chama a OpenAI; texto grande demais é recusado; sem chave fica desabilitada', async () => {
  const openai = openaiFalso(() => assert.fail('não deveria chamar'));
  assert.deepEqual(await analisarStandby({ fontes: [{ indice: 0, nome: 'x', texto: '   ' }], jornada }, { openai }), { pausas: [] });
  const grande = Array.from({ length: 5 }, (_, indice) => ({ indice, nome: 'x', texto: 'a'.repeat(4000) }));
  await assert.rejects(analisarStandby({ fontes: grande, jornada }, { openai }), e => e.status === 400 && e.codigo === 'GRANDE_DEMAIS');
  assert.ok(5 * 4000 > MAX_CARACTERES_TOTAL);
  await assert.rejects(analisarStandby({ fontes: [{ indice: 0, nome: 'x', texto: 'y' }], jornada }), e => e.status === 503 && e.codigo === 'DESABILITADA');
});

test('teto de orçamento, resposta incompleta ou inválida viram erro padronizado (o frontend usa a identificação local)', async () => {
  const entrada = texto => ({ fontes: [{ indice: 0, nome: 'x', texto }], jornada });
  orcamentoFalso.bloquear = Object.assign(new Error('Limite.'), { status: 429, codigo: 'LIMITE_DIARIO' });
  await assert.rejects(analisarStandby(entrada('a'), { openai: openaiFalso(() => assert.fail('não deveria chamar')) }), e => e.codigo === 'LIMITE_DIARIO');
  orcamentoFalso.bloquear = null;
  await assert.rejects(analisarStandby(entrada('b'), { openai: openaiFalso(() => respostaFalsa([], { status: 'incomplete' })) }), e => e.codigo === 'INCOMPLETA');
  await assert.rejects(analisarStandby(entrada('c'), { openai: openaiFalso(() => ({ ...respostaFalsa([]), output_text: 'não é json' })) }), e => e.codigo === 'RESPOSTA_INVALIDA');
  await assert.rejects(analisarStandby(entrada('d'), { openai: openaiFalso(() => { throw new Error('boom'); }) }), e => e.status === 502 && !/boom/.test(e.message));
});

test('instruções: fim deduzido, parada até o fim do turno, hipótese fora e cliente como responsabilidade padrão', () => {
  assert.match(INSTRUCOES_STANDBY, /"fim_do_turno"/);
  assert.match(INSTRUCOES_STANDBY, /outra atividade da equipe/);
  assert.match(INSTRUCOES_STANDBY, /em caso de novo alarme/);
  assert.match(INSTRUCOES_STANDBY, /"nossa_conta" SOMENTE quando a causa for problema com equipamento[\s\S]*acidente\/incidente com a nossa equipe/);
  assert.match(INSTRUCOES_STANDBY, /nunca invente um horário/);
  assert.doesNotMatch(INSTRUCOES_STANDBY, /indefinida/);
});

test('normalização: pausa sem apoio na anotação é descartada; horário inválido mantém o que for aproveitável', () => {
  const fontes = [{ indice: 0, texto: 'Equipe parada das 8h às 10h aguardando PT. Choveu forte, paramos por 1 hora.' }, { indice: 3, texto: 'Bomba travou.' }];
  const r = normalizarPausas({ pausas: [
    pausa({ fonte: 7, trecho: 'inexistente', duracaoMinutos: 60 }),
    pausa({ trecho: 'equipe parada das 8h as 10h aguardando PT', inicio: '8:00', fim: '10:00', fimOrigem: 'escrito' }),
    pausa({ trecho: 'Choveu forte, paramos por 1 hora', duracaoMinutos: 60, responsabilidade: 'qualquer' }),
    pausa({ fonte: 3, trecho: 'Parada inventada de 3 horas', duracaoMinutos: 180, responsabilidade: 'nossa_conta' }),
    pausa({ trecho: 'Equipe parada das 8h', inicio: '08:00', fim: '25:00' }),
    pausa({ trecho: 'paramos por 1 hora', duracaoMinutos: 2000 })
  ] }, fontes);
  assert.equal(r.length, 4); // a fonte 7 não existe e a "parada inventada" não está na anotação
  assert.deepEqual([r[0].inicio, r[0].fim, r[0].inicioOrigem, r[0].fimOrigem, r[0].responsabilidade], ['08:00', '10:00', 'escrito', 'escrito', 'cliente']);
  assert.deepEqual([r[1].duracaoMinutos, r[1].responsabilidade], [60, 'cliente']); // sem causa clara, cliente
  assert.deepEqual([r[2].inicio, r[2].fim, r[2].fimOrigem], ['08:00', null, null]); // o começo não se perde
  assert.equal(r[3].duracaoMinutos, null);
  assert.deepEqual(normalizarPausas(null, fontes), []);
});

test('linha do tempo: fim deduzido por outro horário, parada até o fim do turno e trecho que junta duas frases', () => {
  // Mesma estrutura de um RDO real (horários e valores fictícios): as retomadas não estão escritas.
  const texto = '*Às 21h15, a atividade foi paralisada devido à detecção de gás H₂S no interior do tanque. A equipe foi retirada da frente de trabalho;\n'
    + '*Às 23h05, o bombeiro compareceu ao local e realizou novas medições. Em caso de novo alarme, a atividade deverá ser interrompida;\n'
    + '*Às 03h20, a atividade foi paralisada devido aos ventos e às descargas atmosféricas;\n'
    + '*Às 05h10, a atividade permaneceu suspensa devido à chuva intensa.';
  const r = normalizarPausas({ pausas: [
    pausa({ trecho: 'Às 21h15, a atividade foi paralisada devido à detecção de gás H2S no interior do tanque', inicio: '21:15', fim: '23:05', fimOrigem: 'deduzido' }),
    pausa({ trecho: 'Às 03h20, a atividade foi paralisada devido aos ventos e às descargas atmosféricas Às 05h10, permaneceu suspensa', inicio: '03:20', fim: '05:10', fimOrigem: 'fim_do_turno' }),
    pausa({ trecho: 'Às 05h10, a atividade permaneceu suspensa devido à chuva intensa', inicio: '05:10', continuacao: true })
  ] }, [{ indice: 0, texto }]);
  assert.deepEqual([r[0].inicio, r[0].fim, r[0].inicioOrigem, r[0].fimOrigem], ['21:15', '23:05', 'escrito', 'deduzido']);
  // A saída do turno é calculada no frontend: aqui vai só a origem.
  assert.deepEqual([r[1].inicio, r[1].fim, r[1].fimOrigem], ['03:20', null, 'fim_do_turno']);
  assert.equal(r[1].trecho, '*Às 03h20, a atividade foi paralisada devido aos ventos e às descargas atmosféricas');
  assert.deepEqual([r[2].continuacao, r[2].inicio, r[2].fim], [true, null, null]);
});

test('horário que não está na anotação vale, marcado como deduzido; formas escritas são reconhecidas', () => {
  const origem = (texto, inicio, fim) => {
    const [p] = normalizarPausas({ pausas: [pausa({ trecho: texto, inicio, fim, fimOrigem: 'escrito' })] }, [{ indice: 0, texto }]);
    return [p.inicioOrigem, p.fimOrigem];
  };
  assert.deepEqual(origem('Parados entre 8 e 10 aguardando PT', '08:00', '10:00'), ['escrito', 'escrito']);
  assert.deepEqual(origem('Parados das 8 horas às 9 e meia', '08:00', '09:30'), ['escrito', 'escrito']);
  assert.deepEqual(origem('Parados do meio-dia às 13:15', '12:00', '13:15'), ['escrito', 'escrito']);
  assert.deepEqual(origem('Parados da meia-noite às 1h40', '00:00', '01:40'), ['escrito', 'escrito']);
  assert.deepEqual(origem('Aguardando liberação da área até 10h30', '07:00', '10:30'), ['deduzido', 'escrito']);
  assert.deepEqual(origem('Paramos às 14h por 2 horas', '14:00', '16:00'), ['escrito', 'deduzido']);
});

test('só a duração no texto: horário inventado pelo modelo é descartado e fica o tempo', () => {
  const ler = (texto, patch, trecho = texto) => {
    const [p] = normalizarPausas({ pausas: [pausa({ trecho, ...patch })] }, [{ indice: 0, texto }]);
    return [p.inicio, p.fim, p.fimOrigem, p.duracaoMinutos, p.diaInteiro];
  };
  // Respostas reais da avaliação de 2026-12-16: a entrada do turno virou o começo da pausa.
  assert.deepEqual(ler('A bomba de flushing apresentou falha e ficamos parados por uma hora e meia até o reparo.',
    { inicio: '07:00', fim: '08:30', fimOrigem: 'deduzido' }), [null, null, null, 90, false]);
  assert.deepEqual(ler('Equipe parada por cerca de 2 horas aguardando guindaste.',
    { inicio: '07:00', fim: '09:00', fimOrigem: 'deduzido', tempoIncerto: true }), [null, null, null, 120, false]);
  // Com 6 horas, o horário inventado passaria pelas 12h e descontaria um almoço que o texto não cita.
  assert.deepEqual(ler('Parados por 6 horas sem energia.', { inicio: '07:00', fim: '13:00', duracaoMinutos: 360 }), [null, null, null, 360, false]);
  assert.deepEqual(ler('Parados por 3 horas sem energia.', { inicio: '22:30', fim: '01:30', fimOrigem: 'deduzido' }), [null, null, null, 180, false]);
  // Nem horário nem duração: não vira "da entrada até o fim do turno". O formulário pergunta.
  assert.deepEqual(ler('A equipe ficou parada aguardando liberação da área.', { inicio: '07:00', fimOrigem: 'fim_do_turno' }), [null, null, null, null, false]);
  assert.deepEqual(ler('Equipe parada o dia todo aguardando liberação.', { inicio: '07:00', fimOrigem: 'fim_do_turno', diaInteiro: true }), [null, null, null, null, true]);
  // Parte do dia citada no texto sustenta a dedução.
  assert.deepEqual(ler('Equipe parada a tarde toda aguardando material.', { inicio: '13:00', fimOrigem: 'fim_do_turno' }), ['13:00', null, 'fim_do_turno', null, false]);
});

test('começo escrito e duração: o fim é calculado, também na virada do dia', () => {
  const ler = (texto, patch) => {
    const [p] = normalizarPausas({ pausas: [pausa({ trecho: texto, ...patch })] }, [{ indice: 0, texto }]);
    return [p.inicio, p.fim, p.inicioOrigem, p.fimOrigem, p.duracaoMinutos];
  };
  assert.deepEqual(ler('Às 14h paramos por 2 horas aguardando a PT.', { inicio: '14:00', duracaoMinutos: 120 }), ['14:00', '16:00', 'escrito', 'deduzido', null]);
  assert.deepEqual(ler('Às 23h30 paramos por 1h40.', { inicio: '23:30', duracaoMinutos: 100, fimOrigem: 'fim_do_turno' }), ['23:30', '01:10', 'escrito', 'deduzido', null]);
  // Horário por extenso também é horário escrito.
  assert.deepEqual(ler('Parados das oito às dez horas.', { inicio: '08:00', fim: '10:00', fimOrigem: 'escrito' }), ['08:00', '10:00', 'escrito', 'escrito', null]);
});

test('tempo aproximado mantém o valor citado', () => {
  const texto = 'Equipe aguardando liberação por cerca de 2 horas.';
  const [p] = normalizarPausas({ pausas: [pausa({ trecho: texto, duracaoMinutos: 120, tempoIncerto: true })] }, [{ indice: 0, texto }]);
  assert.deepEqual([p.duracaoMinutos, p.tempoIncerto], [120, true]);
});

test('continuação: vale só sem tempo próprio e depois de outra pausa', () => {
  const texto = 'Às 14h10 houve queda de energia, com restabelecimento às 15h40; foi identificado vazamento de vapor; '
    + 'as atividades foram paralisadas preventivamente; a equipe permaneceu aguardando a normalização.';
  const r = normalizarPausas({ pausas: [
    pausa({ trecho: 'as atividades foram paralisadas preventivamente', continuacao: true }),
    pausa({ fonte: '0', trecho: 'Às 14h10 houve queda de energia, com restabelecimento às 15h40', inicio: '14:10', fim: '15:40' }),
    pausa({ trecho: 'as atividades foram paralisadas preventivamente', continuacao: true, tempoIncerto: true, inicio: 'null', fim: '' }),
    pausa({ trecho: 'a equipe permaneceu aguardando a normalização', continuacao: true, duracaoMinutos: '30' }),
    pausa({ trecho: 'o técnico demorou', continuacao: true })
  ] }, [{ indice: 0, texto }]);
  assert.deepEqual(r.map(p => p.continuacao), [false, false, true, false]);
  assert.equal(r[1].fonte, 0);
  assert.deepEqual([r[2].inicio, r[2].fim, r[2].tempoIncerto], [null, null, false]);
  assert.equal(r[3].duracaoMinutos, 30); // duração própria: pausa nova
});

test('logs registram só métricas, nunca o texto das anotações', async () => {
  const linhas = [];
  const original = console.info;
  console.info = linha => linhas.push(String(linha));
  try {
    await analisarStandby({ fontes: [{ indice: 0, nome: 'x', texto: 'Sr. Fulano parou o sistema 52300 por 2 horas.' }], jornada },
      { openai: openaiFalso(() => respostaFalsa([pausa({ trecho: 'Sr. Fulano parou o sistema 52300 por 2 horas', duracaoMinutos: 120 })])) });
  } finally {
    console.info = original;
  }
  assert.equal(linhas.length, 1);
  const log = JSON.parse(linhas[0]);
  assert.deepEqual([log.evento, log.formato, log.pausas, log.tokensEntrada], ['standby_analisado', 'json_object', 1, 700]);
  assert.doesNotMatch(linhas[0], /Fulano|52300/);
});

// ------------------------------------------------------------------ rota
function autenticarComo(req, res, next) {
  const role = req.headers['x-test-role'];
  if (!role) return res.status(401).json({ error: 'Sessão ausente.' });
  req.auth = { user: { id: `u-${role}`, accountType: 'INTERNAL', moduleRoles: [role] } };
  next();
}
function dispatch(router, rota, { method = 'GET', role, body } = {}) {
  const url = new URL(rota, 'http://local.test');
  const request = { method, url: url.pathname, originalUrl: url.pathname, headers: role ? { 'x-test-role': role } : {}, query: {}, body, ip: '127.0.0.1' };
  return new Promise((resolve, reject) => {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ status: this.statusCode, body: payload }); return this; },
      setHeader() {}, getHeader() { return undefined; }
    };
    router.handle(request, response, error => (error ? reject(error) : resolve({ status: 404, body: null })));
  });
}

const corpo = { fontes: [{ indice: 0, nome: 'Atividades do dia', texto: quedaDeEnergia }], jornada };

test('rota: quem preenche ou revisa o RDO (inclusive colaborador); cliente e outros módulos não', async () => {
  let chamadas = 0;
  const router = createStandbyAnaliseRouter({ authenticate: autenticarComo, limites: [], configurada: () => true,
    analisar: async () => { chamadas += 1; return { pausas: [] }; } });
  assert.equal((await dispatch(router, '/', { method: 'POST', body: corpo })).status, 401);
  for (const role of ['rdo:client', 'acompanhamento:manager']) {
    assert.equal((await dispatch(router, '/', { method: 'POST', role, body: corpo })).status, 403, role);
  }
  assert.equal(chamadas, 0);
  for (const role of ['rdo:manager', 'rdo:coordinator', 'rdo:collaborator']) {
    const r = await dispatch(router, '/', { method: 'POST', role, body: corpo });
    assert.deepEqual([r.status, r.body], [200, { pausas: [] }], role);
  }
});

test('rota: config sem segredos; validação do corpo; erro padronizado', async () => {
  process.env.OPENAI_API_KEY = 'sk-nao-pode-vazar';
  const router = createStandbyAnaliseRouter({ authenticate: autenticarComo, limites: [], configurada: () => true,
    analisar: async entrada => {
      if (entrada.fontes[0]?.texto === 'falha') throw Object.assign(new Error('A OpenAI demorou demais para responder.'), { status: 504, codigo: 'TIMEOUT' });
      return { pausas: [] };
    } });
  const role = 'rdo:collaborator';
  const config = await dispatch(router, '/config', { role });
  assert.deepEqual(config.body, { disponivel: true });
  for (const body of [{}, { fontes: 'x', jornada }, { fontes: [{ indice: -1, nome: 'x', texto: 'y' }], jornada },
    { fontes: [{ indice: 0, nome: 'x', texto: 'y'.repeat(4001) }], jornada }]) {
    const r = await dispatch(router, '/', { method: 'POST', role, body });
    assert.deepEqual([r.status, r.body.codigo], [400, 'INVALIDA']);
  }
  const falha = await dispatch(router, '/', { method: 'POST', role, body: { fontes: [{ indice: 0, nome: 'x', texto: 'falha' }], jornada } });
  assert.deepEqual([falha.status, falha.body.codigo], [504, 'TIMEOUT']);
  process.env.OPENAI_API_KEY = '';
});
