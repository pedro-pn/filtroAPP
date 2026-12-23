import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

process.env.OPENAI_API_KEY = '';
const { default: env } = await import('../src/config/env.js');
const { definirOrcamentoContagem, lerTicketsDaFoto, ticketsDaResposta } = await import('../src/lib/particle-counts/leitura-openai.js');
const { apagarLeiturasDaFoto, caminhoDaFoto, consultarLeituras, lerFotoDeContagem, tipoDaImagem } = await import('../src/lib/particle-counts/leituras.js');
const { createParticleCountsRouter } = await import('../src/routes/resources/particle-counts.js');

// Tickets inventados (feature 045): nenhum valor de ticket real.
const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/particle-count/tickets.json', import.meta.url), 'utf8'));
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PDF = Buffer.from('%PDF-1.7 teste');

function openaiFalso(tickets, extra = {}) {
  const chamadas = [];
  return {
    chamadas,
    responses: {
      create: async params => {
        chamadas.push(params);
        return { status: 'completed', model: params.model, output_text: JSON.stringify({ tickets }),
          usage: { input_tokens: 1800, output_tokens: 400 }, ...extra };
      }
    }
  };
}

const orcamento = { reservas: [], tokens: [], bloquear: null };
test.beforeEach(() => {
  orcamento.reservas = [];
  orcamento.tokens = [];
  orcamento.bloquear = null;
  definirOrcamentoContagem({
    reservar: async ({ userId }) => {
      if (orcamento.bloquear) throw orcamento.bloquear;
      orcamento.reservas.push(userId);
    },
    registrar: async ({ tokens }) => { orcamento.tokens.push(tokens); }
  });
});

test('leitura: foto vai como imagem em alta resolução, sem guardar na OpenAI, com modelo próprio quando configurado', async () => {
  const openai = openaiFalso([fixtures.nasInicial]);
  const anterior = env.openaiOcrModel;
  env.openaiOcrModel = 'modelo-de-leitura';
  try {
    const lida = await lerTicketsDaFoto(JPEG, { openai, usuarioId: 'u1' });
    const [chamada] = openai.chamadas;
    assert.equal(chamada.model, 'modelo-de-leitura');
    assert.equal(chamada.store, false);
    assert.equal(chamada.text.format.type, 'json_schema');
    assert.equal(chamada.text.format.strict, true);
    const imagem = chamada.input[0].content.find(item => item.type === 'input_image');
    assert.equal(imagem.detail, 'high');
    assert.match(imagem.image_url, /^data:image\/jpeg;base64,/);
    assert.match(chamada.input[0].content[0].text, /JSON/, 'json_object exige a palavra JSON na entrada');
    assert.equal(chamada.safety_identifier.length, 32);
    assert.ok(!chamada.safety_identifier.includes('u1'));
    assert.deepEqual(orcamento.reservas, ['contagem:u1']);
    assert.deepEqual(orcamento.tokens, [2200]);
    assert.equal(lida.outcome, 'TICKETS');
    assert.equal(lida.tickets[0].checks.confirmed, true);
    assert.equal(lida.tickets[0].date, '2026-01-15');
    assert.equal(lida.model, 'modelo-de-leitura');
    assert.equal(lida.inputTokens, 1800);
  } finally {
    env.openaiOcrModel = anterior;
  }
  const padrao = openaiFalso([]);
  await lerTicketsDaFoto(JPEG, { openai: padrao });
  assert.equal(padrao.chamadas[0].model, env.openaiOcrModel || 'gpt-6.2-sol', 'a leitura não cai no modelo geral');
  const vazio = env.openaiOcrModel;
  env.openaiOcrModel = '';
  try {
    const semModelo = openaiFalso([]);
    await lerTicketsDaFoto(JPEG, { openai: semModelo });
    assert.equal(semModelo.chamadas[0].model, 'gpt-6.2-sol', 'OPENAI_OCR_MODEL vazio = gpt-6.2-sol, não OPENAI_MODEL');
  } finally {
    env.openaiOcrModel = vazio;
  }
});

test('leitura: foto sem ticket, ticket sem faixas e dois tickets na mesma foto', async () => {
  assert.equal((await lerTicketsDaFoto(JPEG, { openai: openaiFalso([]) })).outcome, 'NOT_TICKET');
  const vazio = { ...fixtures.nasInicial, rows: [{ size: '6-14', count: null, code: null }] };
  assert.equal((await lerTicketsDaFoto(JPEG, { openai: openaiFalso([vazio]) })).outcome, 'NOT_TICKET');
  const dois = await lerTicketsDaFoto(JPEG, { openai: openaiFalso([fixtures.nasInicial, fixtures.nasFinal]) });
  assert.deepEqual(dois.tickets.map(ticket => [ticket.index, ticket.testNumber]), [[0, '101'], [1, '102']]);
});

test('leitura: resposta fora do formato, incompleta, limites de uso e servidor sem chave', async () => {
  await assert.rejects(lerTicketsDaFoto(JPEG, { openai: openaiFalso(null, { output_text: 'não é json' }) }), { status: 502, codigo: 'FALHA_OPENAI' });
  await assert.rejects(lerTicketsDaFoto(JPEG, { openai: openaiFalso([], { status: 'incomplete' }) }), { status: 502, codigo: 'INCOMPLETA' });
  assert.throws(() => ticketsDaResposta({ tickets: 'x' }), { codigo: 'FALHA_OPENAI' });
  // Número no lugar de texto (json_object) é aceito.
  assert.equal(ticketsDaResposta({ tickets: [{ ...fixtures.nasFinal, testNumber: 102, result: 5 }] })[0].result, '5');

  orcamento.bloquear = Object.assign(new Error('x'), { status: 429, codigo: 'LIMITE_DIARIO' });
  const openai = openaiFalso([]);
  await assert.rejects(lerTicketsDaFoto(JPEG, { openai, usuarioId: 'u1' }), { status: 429, codigo: 'LIMITE_DIARIO', message: /limite diário de leituras de contagem/ });
  assert.equal(openai.chamadas.length, 0);

  await assert.rejects(lerTicketsDaFoto(JPEG), { status: 503, codigo: 'DESABILITADA' });
});

function prismaFalso(linhas = []) {
  const rows = new Map(linhas.map(row => [row.storagePath, row]));
  let seq = 0;
  return {
    rows,
    particleCountReading: {
      findUnique: async ({ where }) => rows.get(where.storagePath) || null,
      findFirst: async ({ where }) => [...rows.values()].find(row => row.fileSha256 === where.fileSha256 && row.storagePath !== where.storagePath.not) || null,
      findMany: async ({ where }) => [...rows.values()].filter(row => where.storagePath.in.includes(row.storagePath)),
      upsert: async ({ where, create, update }) => {
        const atual = rows.get(where.storagePath);
        const row = atual ? { ...atual, ...update } : { id: `l${++seq}`, ...create };
        rows.set(where.storagePath, row);
        return row;
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const key of where.storagePath.in) if (rows.delete(key)) count += 1;
        return { count };
      }
    }
  };
}

const lidaFalsa = (tickets = [ticketNormalizado('nasInicial')]) => ({
  outcome: tickets.length ? 'TICKETS' : 'NOT_TICKET', tickets, model: 'modelo-x', promptVersion: 1, durationMs: 900, inputTokens: 10, outputTokens: 5
});
function ticketNormalizado(name) {
  return ticketsDaResposta({ tickets: [fixtures[name]] })[0];
}

test('leituras: grava a primeira leitura e reaproveita pelo caminho e pelo conteúdo, sem nova chamada', async () => {
  const prismaClient = prismaFalso();
  let chamadas = 0;
  const ler = async () => { chamadas += 1; return lidaFalsa(); };
  const readFile = async () => JPEG;

  const primeira = await lerFotoDeContagem({ storagePath: 'Missão 0000 - Teste/a.jpg', arquivo: '/x/a.jpg', usuarioId: 'u1' }, { prismaClient, ler, readFile });
  assert.equal(primeira.reaproveitada, false);
  assert.equal(primeira.estado, 'TICKETS');
  assert.equal(primeira.tickets[0].checks.confirmed, true);
  assert.equal(prismaClient.rows.get('Missão 0000 - Teste/a.jpg').createdByUserId, 'u1');

  const mesma = await lerFotoDeContagem({ storagePath: 'Missão 0000 - Teste/a.jpg', arquivo: '/x/a.jpg' }, { prismaClient, ler, readFile });
  assert.equal(mesma.reaproveitada, true);

  const copia = await lerFotoDeContagem({ storagePath: 'Missão 0000 - Teste/b.jpg', arquivo: '/x/b.jpg', usuarioId: 'u2' }, { prismaClient, ler, readFile });
  assert.equal(copia.reaproveitada, true);
  assert.equal(prismaClient.rows.get('Missão 0000 - Teste/b.jpg').model, 'copia:l1');
  assert.equal(chamadas, 1);

  const refeita = await lerFotoDeContagem({ storagePath: 'Missão 0000 - Teste/b.jpg', arquivo: '/x/b.jpg', refazer: true }, { prismaClient, ler: async () => lidaFalsa([]), readFile });
  assert.equal(refeita.reaproveitada, false);
  assert.equal(refeita.estado, 'NAO_E_TICKET');
  assert.equal(prismaClient.rows.get('Missão 0000 - Teste/b.jpg').model, 'modelo-x');
});

test('leituras: a mesma foto pedida duas vezes ao mesmo tempo gera uma chamada só', async () => {
  const prismaClient = prismaFalso();
  let chamadas = 0;
  let liberar;
  const ler = () => { chamadas += 1; return new Promise(resolve => { liberar = () => resolve(lidaFalsa()); }); };
  const params = { storagePath: 'p/simultanea.jpg', arquivo: '/x/s.jpg' };
  const deps = { prismaClient, ler, readFile: async () => JPEG };
  const primeira = lerFotoDeContagem(params, deps);
  const segunda = lerFotoDeContagem(params, deps);
  await new Promise(resolve => setImmediate(resolve));
  liberar();
  const [a, b] = await Promise.all([primeira, segunda]);
  assert.equal(chamadas, 1);
  assert.deepEqual([a.reaproveitada, b.reaproveitada], [false, true]);
});

test('leituras: arquivo que não é foto não chama a IA; falha da IA não grava nada', async () => {
  const prismaClient = prismaFalso();
  let chamadas = 0;
  await assert.rejects(
    lerFotoDeContagem({ storagePath: 'p/laudo.pdf', arquivo: '/x/laudo.pdf' }, { prismaClient, ler: async () => { chamadas += 1; }, readFile: async () => PDF }),
    { status: 400, codigo: 'INVALIDA' }
  );
  assert.equal(chamadas, 0);
  await assert.rejects(
    lerFotoDeContagem({ storagePath: 'p/a.jpg', arquivo: '/x/a.jpg' }, { prismaClient, ler: async () => { throw Object.assign(new Error('x'), { status: 504, codigo: 'TIMEOUT' }); }, readFile: async () => JPEG }),
    { codigo: 'TIMEOUT' }
  );
  assert.equal(prismaClient.rows.size, 0);
});

test('leituras: consulta na ordem pedida, conferência recalculada e exclusão junto com a foto', async () => {
  const errado = ticketNormalizado('nasLidoErrado');
  const prismaClient = prismaFalso([
    { id: 'l1', storagePath: 'p/1.jpg', outcome: 'TICKETS', tickets: [{ ...errado, checks: { confirmed: true, divergences: [], notes: [] } }] },
    { id: 'l2', storagePath: 'p/2.jpg', outcome: 'NOT_TICKET', tickets: [] }
  ]);
  const leituras = await consultarLeituras(['p/2.jpg', 'p/nao-lida.jpg', 'p/1.jpg'], { prismaClient });
  assert.deepEqual(leituras.map(item => [item.storagePath, item.estado]), [['p/2.jpg', 'NAO_E_TICKET'], ['p/1.jpg', 'TICKETS']]);
  assert.equal(leituras[1].tickets[0].checks.confirmed, false, 'a conferência gravada não vale: é refeita');
  assert.equal(await apagarLeiturasDaFoto(['p/1.jpg', '/relatorios/p/1.jpg'], { prismaClient }), 1);
  assert.equal(prismaClient.rows.has('p/1.jpg'), false);
});

test('caminho e tipo: aceita a URL de download e reconhece JPEG/PNG/WebP', () => {
  assert.equal(caminhoDaFoto('/api/rdo/uploads/file/Miss%C3%A3o%200000%20-%20Teste/a.jpg'), 'Missão 0000 - Teste/a.jpg');
  assert.equal(caminhoDaFoto('1766400000000-uuid.jpg'), '1766400000000-uuid.jpg');
  assert.equal(caminhoDaFoto('data:image/jpeg;base64,xx'), '');
  assert.equal(tipoDaImagem(JPEG), 'image/jpeg');
  assert.equal(tipoDaImagem(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png');
  assert.equal(tipoDaImagem(Buffer.from('RIFF0000WEBPVP8 ')), 'image/webp');
  assert.equal(tipoDaImagem(PDF), null);
});

function autenticarComo(req, res, next) {
  const role = req.headers['x-test-role'];
  if (!role) return res.status(401).json({ error: 'Sessão ausente.' });
  req.auth = { user: { id: `u-${role}`, accountType: 'INTERNAL', moduleRoles: [role] } };
  next();
}
function dispatch(router, rota, { method = 'POST', role, body } = {}) {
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

function rotas(overrides = {}) {
  const chamadas = [];
  const router = createParticleCountsRouter({
    authenticate: autenticarComo,
    limites: [],
    configurada: () => true,
    autorizarFoto: async (_req, storagePath) => !storagePath.startsWith('outro/'),
    arquivoDaFoto: async storagePath => (storagePath.includes('sumiu') ? null : `/disco/${storagePath}`),
    ler: async params => { chamadas.push(params); return { storagePath: params.storagePath, estado: 'TICKETS', tickets: [], reaproveitada: false }; },
    consultar: async caminhos => caminhos.map(storagePath => ({ storagePath, estado: 'NAO_E_TICKET', tickets: [], reaproveitada: true })),
    ...overrides
  });
  return { router, chamadas };
}

test('rota: só quem preenche ou revisa o RDO; cliente e outros módulos não', async () => {
  const { router, chamadas } = rotas();
  const body = { storagePath: 'p/a.jpg' };
  assert.equal((await dispatch(router, '/ler', { body })).status, 401);
  for (const role of ['rdo:client', 'acompanhamento:manager']) {
    assert.equal((await dispatch(router, '/ler', { role, body })).status, 403, role);
    assert.equal((await dispatch(router, '/consultar', { role, body: { storagePaths: ['p/a.jpg'] } })).status, 403, role);
  }
  assert.equal(chamadas.length, 0);
  for (const role of ['rdo:manager', 'rdo:coordinator', 'rdo:collaborator']) {
    assert.equal((await dispatch(router, '/ler', { role, body })).status, 200, role);
  }
});

test('rota ler: corpo, foto inexistente, sem acesso, servidor sem chave e erro padronizado', async () => {
  const role = 'rdo:collaborator';
  const { router, chamadas } = rotas();
  for (const body of [{}, { storagePath: '' }, { storagePath: 'x'.repeat(501) }, { storagePath: 'p/a.jpg', refazer: 'sim' }, { storagePath: 'data:image/png;base64,xx' }]) {
    const r = await dispatch(router, '/ler', { role, body });
    assert.deepEqual([r.status, r.body.codigo], [400, 'INVALIDA'], JSON.stringify(body).slice(0, 40));
  }
  assert.equal((await dispatch(router, '/ler', { role, body: { storagePath: 'p/sumiu.jpg' } })).status, 404);
  assert.equal((await dispatch(router, '/ler', { role, body: { storagePath: 'outro/a.jpg' } })).status, 403);
  const ok = await dispatch(router, '/ler', { role, body: { storagePath: '/api/rdo/uploads/file/p/a.jpg', refazer: true } });
  assert.equal(ok.status, 200);
  assert.deepEqual(chamadas, [{ storagePath: 'p/a.jpg', arquivo: '/disco/p/a.jpg', refazer: true, usuarioId: 'u-rdo:collaborator' }]);

  const desligada = rotas({ configurada: () => false });
  const r = await dispatch(desligada.router, '/ler', { role, body: { storagePath: 'p/a.jpg' } });
  assert.deepEqual([r.status, r.body.codigo], [503, 'DESABILITADA']);

  const falha = rotas({ ler: async () => { throw Object.assign(new Error('A leitura da foto demorou demais.'), { status: 504, codigo: 'TIMEOUT' }); } });
  const erro = await dispatch(falha.router, '/ler', { role, body: { storagePath: 'p/a.jpg' } });
  assert.deepEqual([erro.status, erro.body], [504, { error: 'A leitura da foto demorou demais.', codigo: 'TIMEOUT' }]);
});

test('rota consultar: omite fotos sem acesso, autoriza cada foto uma vez, devolve a referência pedida e informa se a leitura está habilitada', async () => {
  const role = 'rdo:coordinator';
  const autorizadas = [];
  const { router } = rotas({ configurada: () => false, autorizarFoto: async (_req, caminho) => { autorizadas.push(caminho); return caminho.startsWith('p/'); } });
  const r = await dispatch(router, '/consultar', { role, body: { storagePaths: ['p/a.jpg', 'outro/b.jpg', '/api/rdo/uploads/file/p/a.jpg', 'p/c.jpg', 'p/c.jpg'] } });
  assert.equal(r.status, 200);
  assert.deepEqual(autorizadas, ['p/a.jpg', 'outro/b.jpg', 'p/c.jpg']);
  // Referência antiga ("/api/rdo/uploads/file/...") recebe a mesma leitura, com a chave que o formulário usa.
  assert.deepEqual(r.body.leituras.map(item => item.storagePath), ['p/a.jpg', '/api/rdo/uploads/file/p/a.jpg', 'p/c.jpg']);
  assert.equal(r.body.habilitada, false);
  for (const body of [{}, { storagePaths: [] }, { storagePaths: Array.from({ length: 31 }, (_, i) => `p/${i}.jpg`) }]) {
    assert.equal((await dispatch(router, '/consultar', { role, body })).status, 400);
  }
});
