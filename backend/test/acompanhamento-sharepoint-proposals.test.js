import assert from 'node:assert/strict';
import test from 'node:test';

import {
  downloadSharePointProposal,
  isProposalFile,
  missionNumber,
  listSharePointProposals,
  publicSharePointList,
  resetSharePointProposalCache,
  revisionNumber,
  sharePointConfigured
} from '../src/lib/acompanhamento/sharepoint-proposals.js';

const config = {
  sharepointTenantId: 'tenant', sharepointClientId: 'client', sharepointClientSecret: 'secret',
  prismaCrmFiltroappUrl: 'https://prisma.example.invalid/api/filtroapp/v1/production/', prismaCrmFiltroappToken: 'reader-token'
};
const database = (deals = [{ externalId: 'deal-1' }], code = 'OBRA-X') => ({
  project: { findUnique: async () => ({ code }) },
  crmOpportunity: { findMany: async ({ where }) => {
    assert.equal(where.sourceSystem, 'prismaCRM');
    return deals;
  } }
});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const file = (id, name, extra = {}) => ({ id, name, file: { mimeType: 'application/pdf' }, size: 1000,
  webUrl: `https://filtrovalisc.sharepoint.com/sites/arquivos/${id}`, lastModifiedDateTime: '2026-12-01T10:00:00Z', ...extra });
const folder = (id, name) => ({ id, name, folder: { childCount: 1 } });

function graphFake({ folders, tree, onRequest = () => {} }) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push(String(url));
    onRequest(String(url), init);
    if (String(url).startsWith('https://login.microsoftonline.com/')) return json({ access_token: 'graph-token', expires_in: 3600 });
    if (String(url).startsWith('https://prisma.example.invalid/')) {
      assert.equal(init.headers.Authorization, 'Bearer reader-token');
      return json({ folders });
    }
    const children = /\/items\/([^/]+)\/children\?/.exec(String(url));
    if (children) {
      assert.equal(init.headers.Authorization, 'Bearer graph-token');
      return json({ value: tree[decodeURIComponent(children[1])] ?? [] });
    }
    const content = /\/items\/([^/]+)\/content$/.exec(String(url));
    if (content) return new Response(`%PDF-${decodeURIComponent(content[1])}`, { status: 200 });
    throw new Error(`unexpected ${url}`);
  };
  return { fetcher, calls };
}

test('regras de nome iguais às do PrismaCRM', () => {
  assert.equal(revisionNumber('Rev 02'), 2);
  assert.equal(revisionNumber('Revisão_3'), 3);
  assert.equal(revisionNumber('Obra 2026'), null);
  assert.equal(isProposalFile(file('a', 'Proposta Comercial PC1234 rev1.pdf')), true);
  assert.equal(isProposalFile(file('a', 'PC-5839.docx')), true);
  assert.equal(isProposalFile(file('a', 'Proposta Técnica.pdf')), false);
  assert.equal(isProposalFile(file('a', 'Pedido de compra proposta.pdf')), false);
  assert.equal(isProposalFile(file('a', 'proposta.xlsx')), false);
  assert.equal(isProposalFile(folder('a', 'Proposta')), false);
});

test('sem as variáveis, não chama Prisma nem Microsoft', async () => {
  resetSharePointProposalCache();
  assert.equal(sharePointConfigured({ ...config, prismaCrmFiltroappToken: '' }), false);
  const result = await listSharePointProposals('proj_1', { config: { ...config, sharepointClientSecret: '' },
    database: database(), fetcher: async () => assert.fail('não deveria chamar') });
  assert.equal(result.status, 'NOT_CONFIGURED');
});

test('lista propostas da pasta do projeto: revisões, pastas ignoradas e arquivo servido só se listado', async () => {
  resetSharePointProposalCache();
  const { fetcher, calls } = graphFake({
    folders: [
      { driveId: 'drive-1', folderId: 'root-opp', webUrl: 'https://filtrovalisc.sharepoint.com/sites/arquivos/opp', source: 'opportunity', status: 'ready' },
      { driveId: 'drive-1', folderId: 'root-mission', webUrl: 'javascript:alert(1)', source: 'mission', status: 'ready' },
      { driveId: null, folderId: 'sem-drive', source: 'opportunity', status: 'configuration_required' }
    ],
    tree: {
      'root-mission': [folder('rev1', 'Rev 1'), folder('rev2', 'REV 2'), folder('fat', 'Faturamento'), file('solto', 'Proposta PC100.pdf')],
      rev1: [file('p1', 'Proposta PC100 rev1.pdf')],
      rev2: [file('p2', 'Proposta PC100 rev2.pdf'), file('p2docx', 'Proposta PC100 rev2.docx'), file('tec', 'Proposta Técnica rev2.pdf')],
      fat: [file('nf', 'Proposta faturada.pdf')],
      'root-opp': [file('p2', 'Proposta PC100 rev2.pdf')]
    }
  });
  const result = await listSharePointProposals('proj_1', { config, database: database([{ externalId: 'deal-1' }, { externalId: 'deal-2' }]), fetcher });
  assert.equal(result.status, 'OK');
  assert.deepEqual(result.folders, [{ webUrl: null, source: 'mission' }, { webUrl: 'https://filtrovalisc.sharepoint.com/sites/arquivos/opp', source: 'opportunity' }]);
  assert.deepEqual(result.files.map(item => [item.name, item.revision, item.latest, item.pdf]), [
    ['Proposta PC100 rev2.pdf', 2, true, true],
    ['Proposta PC100 rev2.docx', 2, true, false],
    ['Proposta PC100 rev1.pdf', 1, false, true],
    ['Proposta PC100.pdf', 0, false, true]
  ], 'revisão mais alta primeiro, sem técnica nem faturamento e sem repetir o mesmo item');
  assert.ok(calls.some(url => url.includes('sharepoint-folders?filtroapp_project_id=proj_1&deal_id=deal-1')));
  assert.ok(calls.some(url => url.includes('sharepoint-folders?deal_id=deal-2')));
  assert.ok(!calls.some(url => url.includes('/items/fat/')), 'pasta de faturamento não é aberta');

  const pub = publicSharePointList(result);
  assert.ok(pub.files.every(item => !('_driveId' in item) && !('_itemId' in item) && /^[A-Za-z0-9_-]{32}$/.test(item.key)));

  const before = calls.length;
  await listSharePointProposals('proj_1', { config, database: database(), fetcher });
  assert.equal(calls.length, before, 'lista fica em cache por alguns minutos');

  const downloaded = await downloadSharePointProposal('proj_1', pub.files[0].key, { config, database: database(), fetcher });
  assert.equal(downloaded.mimeType, 'application/pdf');
  assert.equal(downloaded.fileName, 'Proposta PC100 rev2.pdf');
  assert.equal(downloaded.buffer.toString(), '%PDF-p2');

  await assert.rejects(downloadSharePointProposal('proj_1', 'x'.repeat(32), { config, database: database(), fetcher }), { status: 404 });
  await assert.rejects(downloadSharePointProposal('proj_2', pub.files[0].key, { config, database: database([]),
    fetcher: graphFake({ folders: [], tree: {} }).fetcher }), { status: 404 }, 'chave de outro projeto não abre arquivo');
});

test('sem pasta no Prisma ou sem permissão no SharePoint, informa em vez de falhar', async () => {
  resetSharePointProposalCache();
  const empty = await listSharePointProposals('proj_1', { config, database: database([]), fetcher: graphFake({ folders: [], tree: {} }).fetcher });
  assert.equal(empty.status, 'NO_FOLDER');

  resetSharePointProposalCache();
  const denied = await listSharePointProposals('proj_1', { config, database: database(), fetcher: async (url) => {
    if (String(url).startsWith('https://login.microsoftonline.com/')) return json({ access_token: 't', expires_in: 3600 });
    if (String(url).startsWith('https://prisma.example.invalid/')) return json({ folders: [{ driveId: 'd', folderId: 'f', source: 'mission', status: 'ready' }] });
    return json({ error: { code: 'accessDenied' } }, 403);
  } });
  assert.equal(denied.status, 'UNAVAILABLE');
  assert.match(denied.message, /permissão de leitura/);

  resetSharePointProposalCache();
  const prismaDown = await listSharePointProposals('proj_1', { config, database: database(), fetcher: async () => json({ error: 'UNAUTHORIZED' }, 401) });
  assert.equal(prismaDown.status, 'UNAVAILABLE');
  assert.match(prismaDown.message, /PrismaCRM/);
});

test('projeto antigo: envia o número da missão (código do projeto) ao PrismaCRM', async () => {
  resetSharePointProposalCache();
  assert.equal(missionNumber(' 5719 '), '5719');
  assert.equal(missionNumber('OBRA-1'), null);
  assert.equal(missionNumber(null), null);
  const { fetcher, calls } = graphFake({
    folders: [{ driveId: 'drive-1', folderId: 'root-5719', webUrl: null, source: 'mission', status: 'ready' }],
    tree: { 'root-5719': [file('p', 'Proposta PC5719.pdf')] }
  });
  const result = await listSharePointProposals('proj_legado', { config, database: database([], '5719'), fetcher });
  assert.equal(result.status, 'OK');
  assert.deepEqual(result.files.map(item => item.name), ['Proposta PC5719.pdf']);
  assert.ok(calls.some(url => url.includes('sharepoint-folders?filtroapp_project_id=proj_legado&work_code=5719')));
});
