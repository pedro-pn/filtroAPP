import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import AdmZip from 'adm-zip';

import { normalizeTicket } from '../../shared/modules/particle-count.js';
import { camposDoResumo, laudoPhotoPaths, resumoContagensDoServico } from '../src/lib/particle-counts/rcpu-summary.js';
import { PARTICLE_TABLE_LEGEND, buildRcpDocx } from '../src/lib/report-rcp.js';

// Tickets inventados (feature 045): nenhum valor de ticket real.
const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/particle-count/tickets.json', import.meta.url), 'utf8'));
const ticket = (name, overrides = {}) => normalizeTicket({ ...fixtures[name], ...overrides });

function report(specialConditions = {}) {
  return {
    reportType: 'RCPU',
    sequenceNumber: 3,
    reportDate: new Date('2026-01-15T12:00:00Z'),
    status: 'APPROVED',
    collaborators: [],
    project: { code: '0000', name: 'Projeto teste', clientName: 'Cliente teste', clientCnpj: '', location: 'Local', contractCode: 'P-0', operator: null },
    specialConditions: {
      serviceType: 'filtragem',
      serviceData: {
        'Houve contagem de partículas?': 'Sim',
        'Contagem inicial NAS': '99',
        'Contagem final NAS': '5',
        'Aprovado pelo cliente?': 'Sim'
      },
      resolvedUnits: [],
      totalMinutes: 60,
      ...specialConditions
    }
  };
}

async function documentText(rep) {
  const zip = new AdmZip(await buildRcpDocx(rep));
  const xml = zip.readAsText('word/document.xml');
  const text = xml.replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return { xml, text };
}

const summary = (initial, final) => ({
  version: 1,
  standard: 'NAS1638',
  initial: { ...initial, storagePath: 'p/1.jpg' },
  final: final ? { ...final, storagePath: 'p/2.jpg' } : null,
  orderBasis: 'datetime',
  warnings: []
});

test('RCPU com leitura automática: tabela inicial × final com as seis faixas, ">12", "e" e legenda', async () => {
  const { text, xml } = await documentText(report({ particleCountSummary: summary(ticket('nasAcima12'), ticket('nasFinal')) }));
  assert.match(text, /RESULTADO DAS CONTAGENS DE PARTÍCULAS/);
  assert.match(text, /14\/01\/2026 17:05/);
  assert.match(text, /15\/01\/2026 11:45/);
  assert.match(text, /Nº 100 · LINHA-TESTE/);
  assert.match(text, /NAS 1638/);
  for (const size of ['4-6', '6-14', '14-21', '21-38', '38-70', '>70']) assert.ok(text.includes(size), size);
  assert.match(text, /1\.500\.000/);
  assert.match(text, />12/);
  assert.ok(!/>99</.test(xml), 'classe 99 não aparece crua na tabela');
  assert.match(text, /300e/);
  assert.match(text, /00e/);
  assert.match(text, /40% RH 25°C/, 'umidade do sensor da final');
  assert.ok(text.includes(PARTICLE_TABLE_LEGEND));
  assert.ok(!/\{\{/.test(xml), 'nenhum placeholder sobrando');
  // Quadro existente também com ">12".
  assert.ok(!/Classe inicial:.*?>99</.test(xml));
});

test('RCPU com uma leitura só: colunas da final com "—" e linha de umidade fora quando nenhuma tem', async () => {
  const { text } = await documentText(report({ particleCountSummary: summary(ticket('nasInicial'), null) }));
  assert.match(text, /RESULTADO DAS CONTAGENS/);
  assert.match(text, /—/);
  assert.ok(!text.includes('Umidade (sensor)'));
});

test('RCPU sem leitura automática: sem a tabela, sem placeholder e sem parágrafo vazio a mais', async () => {
  const { text, xml } = await documentText(report());
  assert.ok(!text.includes('RESULTADO DAS CONTAGENS'));
  assert.ok(!/\{\{/.test(xml));
  assert.ok(text.includes('>12'), 'o quadro existente mostra >12');
  const body = xml.slice(xml.indexOf('CONTAGEM DE PART'), xml.indexOf('FOTOS DA ANÁLISE'));
  assert.ok(!/<\/w:tbl>(<w:p\b(?:(?!<w:t[ >]).)*?<\/w:p>){2}<w:tbl>/s.test(body), 'dois parágrafos vazios seguidos');
});

function day(date, fields) {
  return { rdo: { reportDate: new Date(`${date}T12:00:00Z`) }, fields: { 'Houve contagem de partículas?': 'Sim', ...fields } };
}
const laudo = (...paths) => ({ __uploads__: [{ label: 'Foto do laudo', files: paths.map(url => ({ url, fileName: url, mimeType: 'image/jpeg' })) }] });

function txFalso(rows) {
  const calls = [];
  return {
    calls,
    particleCountReading: {
      findMany: async args => {
        calls.push(args);
        return rows.filter(row => args.where.storagePath.in.includes(row.storagePath) && row.outcome === args.where.outcome);
      }
    }
  };
}

test('resumo do serviço de dois dias: inicial no 1º dia, final no 2º, foto repetida conta uma vez', async () => {
  const tx = txFalso([
    { storagePath: 'Missão 0000 - Teste/a.jpg', outcome: 'TICKETS', tickets: [ticket('nasInicial')] },
    { storagePath: 'Missão 0000 - Teste/b.jpg', outcome: 'TICKETS', tickets: [ticket('nasFinal', { date: '16/01/26' })] },
    { storagePath: 'Missão 0000 - Teste/c.jpg', outcome: 'NOT_TICKET', tickets: [] }
  ]);
  const history = [
    day('2026-01-15', { contagemParticulasModo: 'automatico', ...laudo('Missão 0000 - Teste/a.jpg', 'Missão 0000 - Teste/c.jpg') }),
    day('2026-01-16', { contagemParticulasModo: 'automatico', ...laudo('/api/rdo/uploads/file/Missão 0000 - Teste/a.jpg', 'Missão 0000 - Teste/b.jpg') })
  ];
  const resumo = await resumoContagensDoServico(tx, history, { counterSerial: 'AA.0XX.00' });
  assert.equal(resumo.version, 1);
  assert.equal(resumo.standard, 'NAS1638');
  assert.equal(resumo.initial.testNumber, '101');
  assert.equal(resumo.initial.storagePath, 'Missão 0000 - Teste/a.jpg');
  assert.equal(resumo.final.testNumber, '102');
  assert.equal(resumo.initial.checks, undefined, 'o snapshot não guarda a conferência');
  assert.deepEqual(resumo.warnings, []);
  assert.deepEqual(tx.calls[0].where.storagePath.in, ['Missão 0000 - Teste/a.jpg', 'Missão 0000 - Teste/c.jpg', 'Missão 0000 - Teste/b.jpg']);
  assert.deepEqual(camposDoResumo(resumo), { 'Contagem inicial NAS': '8', 'Contagem final NAS': '5', 'Contagem inicial ISO': '', 'Contagem final ISO': '' });
});

test('resumo: modo manual no último dia, serviço antigo com valor digitado e sem leitura confirmada não geram tabela', async () => {
  const rows = [{ storagePath: 'p/a.jpg', outcome: 'TICKETS', tickets: [ticket('nasInicial')] }];
  const manual = [day('2026-01-15', { contagemParticulasModo: 'automatico', ...laudo('p/a.jpg') }), day('2026-01-16', { contagemParticulasModo: 'manual', ...laudo('p/a.jpg') })];
  assert.equal(await resumoContagensDoServico(txFalso(rows), manual), null);
  const antigo = [day('2026-01-15', { 'Contagem inicial NAS': '9', ...laudo('p/a.jpg') })];
  assert.equal(await resumoContagensDoServico(txFalso(rows), antigo), null);
  const semLeitura = [day('2026-01-15', { contagemParticulasModo: 'automatico', ...laudo('p/a.jpg') })];
  assert.equal(await resumoContagensDoServico(txFalso([{ storagePath: 'p/a.jpg', outcome: 'TICKETS', tickets: [ticket('nasLidoErrado')] }]), semLeitura), null);
  assert.equal(await resumoContagensDoServico(txFalso(rows), [day('2026-01-15', { 'Houve contagem de partículas?': 'Não', ...laudo('p/a.jpg') })]), null);
});

test('resumo: só a inicial lida (1º dia de serviço longo) e fotos no campo antigo do laudo', async () => {
  const rows = [{ storagePath: 'p/a.jpg', outcome: 'TICKETS', tickets: [ticket('isoInicial')] }];
  const resumo = await resumoContagensDoServico(txFalso(rows), [day('2026-02-20', { 'Foto do laudo do contador': [{ url: 'p/a.jpg' }] })]);
  assert.equal(resumo.standard, 'ISO4406');
  assert.equal(resumo.final, null);
  assert.match(resumo.warnings.join(' '), /Falta a contagem final/);
  assert.deepEqual(camposDoResumo(resumo), { 'Contagem inicial NAS': '', 'Contagem final NAS': '', 'Contagem inicial ISO': '21/19/17', 'Contagem final ISO': '' });
  assert.deepEqual(laudoPhotoPaths({ 'Foto laudo do contador': ['p/x.jpg', { storagePath: 'p/y.jpg' }], __uploads__: [{ label: 'Fotos do serviço', files: [{ url: 'p/z.jpg' }] }] }), ['p/x.jpg', 'p/y.jpg']);
});

test('RDO (DOCX): NAS 99 sai como ">12" no resumo da contagem do serviço', async () => {
  const { buildReportDocx } = await import('../src/lib/report-docx.js');
  const docx = await buildReportDocx({
    reportType: 'RDO', sequenceNumber: 1, reportDate: '2026-01-15', arrivalTime: '08:00', departureTime: '17:00', lunchBreak: '01:00',
    daytimeCount: 1, collaborators: [], specialConditions: {},
    project: { code: '0000', name: 'Projeto teste', clientName: 'Cliente', clientCnpj: '', location: 'Local', contractCode: '', operator: {} },
    services: [{ serviceType: 'filtragem', finalized: true, extraData: { 'Houve contagem de partículas?': 'Sim', 'Contagem inicial NAS': '99', 'Contagem final NAS': '5' } }]
  });
  const xml = new AdmZip(docx).readAsText('word/document.xml');
  assert.match(xml, /NAS &gt;12/);
  assert.ok(!/NAS 99/.test(xml));
});
