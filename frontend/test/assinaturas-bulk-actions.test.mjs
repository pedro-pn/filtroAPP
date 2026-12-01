import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const source = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

const card = (id, overrides = {}) => ({
  id, title: `Documento ${id}`, originalFileName: `${id}.pdf`, status: 'RASCUNHO', pageCount: 1, signerCount: 0, signedCount: 0,
  progressLabel: '0 de 0 assinaturas', hasExpiredInvites: false, isArchived: false, createdAt: '2026-11-30T12:00:00Z', completedAt: null,
  permissions: { isOwner: true, access: 'OWNER', canEdit: true }, ...overrides
});

test('seleção em lote: lote conta todos os PDFs, compartilhados e finalizando ficam de fora', async t => {
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, esbuild: { jsx: 'automatic' }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  t.after(() => server.close());
  const selection = await server.ssrLoadModule('/src/pages/assinaturas/utils/bulkSelection.ts');
  const batch = card('lote-1', { batchId: 'lote-1', title: 'Lote de 2 documentos', permissions: undefined,
    batchDocuments: [card('b1', { batchId: 'lote-1' }), card('b2', { batchId: 'lote-1', status: 'CONCLUIDO' })] });
  const shared = card('shared', { permissions: { isOwner: false, access: 'EDIT', canEdit: true } });
  const finalizing = card('final', { status: 'FINALIZANDO' });

  await t.test('chaves, ids e motivos', () => {
    assert.equal(selection.bulkSelectionKey(batch), 'lote:lote-1');
    assert.equal(selection.bulkSelectionKey(card('lote-1')), 'doc:lote-1', 'lote e documento com o mesmo id não colidem');
    assert.deepEqual(selection.bulkDocumentIds(batch), ['b1', 'b2']);
    assert.equal(selection.bulkDocumentCount([batch, card('a')]), 3);
    assert.equal(selection.bulkUnselectableReason(card('a')), '');
    assert.equal(selection.bulkUnselectableReason(batch), '', 'lote do próprio usuário pode ser selecionado');
    assert.match(selection.bulkUnselectableReason(shared), /proprietário/);
    assert.match(selection.bulkUnselectableReason(finalizing), /finalização/);
    assert.match(selection.bulkUnselectableReason({ ...batch, batchDocuments: [finalizing] }), /finalização/);
    assert.equal(selection.bulkDeleteNeedsTypedConfirmation([card('a')]), false);
    assert.equal(selection.bulkDeleteNeedsTypedConfirmation([batch]), true, 'PDF concluído dentro do lote exige digitação');
  });

  await t.test('mensagens e seleção depois do resultado', () => {
    assert.deepEqual(selection.bulkActionResultMessage({ action: 'arquivar', succeeded: ['a', 'b'], failed: [] }), { tone: 'success', message: '2 documentos arquivados.' });
    assert.deepEqual(selection.bulkActionResultMessage({ action: 'excluir', succeeded: ['a'], failed: [] }), { tone: 'success', message: '1 documento excluído.' });
    const partial = selection.bulkActionResultMessage({ action: 'excluir', succeeded: ['a'], failed: [{ id: 'b', error: 'Aguarde a finalização do documento antes de excluí-lo.' }] });
    assert.equal(partial.tone, 'error');
    assert.equal(partial.message, '1 de 2 documentos foi excluído. 1 documento não pôde ser excluído: Aguarde a finalização do documento antes de excluí-lo.');
    assert.match(selection.bulkActionResultMessage({ action: 'restaurar', succeeded: [], failed: [{ id: 'a', error: 'X.' }, { id: 'b', error: 'X.' }] }).message,
      /^Nenhum documento foi restaurado\. 2 documentos não puderam ser restaurados: X\.$/);
    const remaining = selection.bulkSelectionAfterResult([batch, card('a')], { action: 'arquivar', succeeded: ['b1', 'a'], failed: [{ id: 'b2', error: 'x' }] });
    assert.deepEqual([...remaining], ['lote:lote-1'], 'só o lote com falha continua selecionado');
  });

  await t.test('card no modo de seleção é uma caixa de seleção sem controles aninhados', async () => {
    const { DocumentCard } = await server.ssrLoadModule('/src/pages/assinaturas/components/DocumentCard.tsx');
    const normal = renderToStaticMarkup(createElement(DocumentCard, { document: card('a'), onOpen() {} }));
    assert.match(normal, /<button[^>]*aria-label="Abrir documento Documento a"/);
    assert.doesNotMatch(normal, /role="checkbox"|assinaturas-document__check/);
    const selected = renderToStaticMarkup(createElement(DocumentCard, { document: batch, onOpen() {}, selection: { selected: true, unavailableReason: '', onToggle() {} } }));
    assert.match(selected, /<button[^>]*role="checkbox"[^>]*aria-checked="true"[^>]*aria-label="Selecionar lote Lote de 2 documentos"/);
    assert.match(selected, /fv-card--selected/);
    assert.doesNotMatch(selected, /aria-pressed/, 'caixa de seleção não mistura aria-pressed');
    assert.equal((selected.match(/<button/g) || []).length, 1);
    const unchecked = renderToStaticMarkup(createElement(DocumentCard, { document: card('a'), onOpen() {}, selection: { selected: false, unavailableReason: '', onToggle() {} } }));
    assert.match(unchecked, /aria-checked="false"/);
    const unavailable = renderToStaticMarkup(createElement(DocumentCard, { document: shared, onOpen() {}, selection: { selected: false, unavailableReason: 'Motivo.', onToggle() {} } }));
    assert.doesNotMatch(unavailable, /<button|role="checkbox"/, 'card indisponível não é clicável durante a seleção');
    assert.match(unavailable, /assinaturas-document--unavailable[\s\S]*Motivo\./);
  });

  await t.test('ações oferecem arquivar nos ativos e restaurar nos arquivados', async () => {
    const { DocumentBulkActions } = await server.ssrLoadModule('/src/pages/assinaturas/components/DocumentBulkActions.tsx');
    const props = { archived: false, documentCount: 3, selectedCards: 2, selectableCards: 2, pending: false, onAction() {}, onSelectAll() {}, onClearSelection() {}, onExit() {} };
    const active = renderToStaticMarkup(createElement(DocumentBulkActions, props));
    assert.match(active, /role="group" aria-label="Ações para os documentos selecionados"/);
    assert.match(active, /3 documentos selecionados/);
    assert.match(active, />Arquivar</);
    assert.doesNotMatch(active, /<button(?=[^>]*disabled="")(?=[^>]*fv-button--danger)/, 'com seleção, excluir fica habilitado');
    assert.doesNotMatch(active, />Restaurar</);
    assert.match(active, /Desmarcar todos/);
    const archived = renderToStaticMarkup(createElement(DocumentBulkActions, { ...props, archived: true, documentCount: 0, selectedCards: 0 }));
    assert.match(archived, />Restaurar</);
    assert.match(archived, /Selecione os documentos/);
    assert.match(archived, /Selecionar todos/);
    assert.match(archived, /<button(?=[^>]*disabled="")(?=[^>]*fv-button--danger)[^>]*>(?:(?!<\/button>)[\s\S])*Excluir<\/span><\/button>/, 'sem seleção, excluir fica desabilitado');
  });

  await t.test('biblioteca oferece a seleção ao lado do subtítulo da lista só quando a página fornece a ação em lote', async () => {
    const { DocumentLibrary } = await server.ssrLoadModule('/src/pages/assinaturas/components/DocumentLibrary.tsx');
    const base = { data: { items: [card('a'), shared], nextCursor: null }, loading: false, error: false, loadingMore: false, loadMoreError: false, archived: false, query: '', status: '',
      onQueryChange() {}, onStatusChange() {}, onDateFromChange() {}, onDateToChange() {}, onArchiveChange() {}, onClearFilters() {}, onRetry() {}, onLoadMore() {}, onNew() {}, onOpen() {} };
    assert.doesNotMatch(renderToStaticMarkup(createElement(DocumentLibrary, base)), />Selecionar</);
    const withBulk = renderToStaticMarkup(createElement(DocumentLibrary, { ...base, onBulkAction: async () => null }));
    assert.match(withBulk, /<button(?![^>]*disabled)[^>]*>(?:(?!<\/button>)[\s\S])*fv-button__label">Selecionar<\/span><\/button>/);
    const besideHeading = title => new RegExp(`assinaturas-library__section-heading"><h2>${title}</h2><button[^>]*>(?:(?!</button>)[\\s\\S])*>Selecionar</span></button></div>`);
    assert.match(withBulk, besideHeading('Documentos em andamento'), 'botão fica logo ao lado do subtítulo "Documentos em andamento"');
    assert.match(withBulk, /aria-label="Selecionar documentos em andamento"/);
    assert.doesNotMatch(renderToStaticMarkup(createElement(DocumentLibrary, base)), /assinaturas-library__section-heading/);
    const onlyConcluded = renderToStaticMarkup(createElement(DocumentLibrary, { ...base, data: { items: [card('c', { status: 'CONCLUIDO', completedAt: '2026-11-30T13:00:00Z' })], nextCursor: null }, onBulkAction: async () => null }));
    assert.match(onlyConcluded, besideHeading('Assinados recentemente'));
    const both = renderToStaticMarkup(createElement(DocumentLibrary, { ...base, data: { items: [card('a'), card('c', { status: 'CONCLUIDO', completedAt: '2026-11-30T13:00:00Z' })], nextCursor: null }, onBulkAction: async () => null }));
    assert.match(both, besideHeading('Documentos em andamento'));
    assert.match(both, besideHeading('Assinados recentemente'));
    assert.equal((both.match(/>Selecionar<\/span>/g) || []).length, 2, 'em andamento e assinados têm cada um o seu botão');
    assert.match(both, /aria-label="Selecionar assinados recentemente"/);
    assert.doesNotMatch(withBulk, /assinaturas-bulk"/, 'ações só aparecem depois de iniciar a seleção');
    const onlyShared = renderToStaticMarkup(createElement(DocumentLibrary, { ...base, data: { items: [shared], nextCursor: null }, onBulkAction: async () => null }));
    assert.match(onlyShared, /<button(?=[^>]*disabled="")(?=[^>]*title="Nenhum documento desta seção)/);
    const empty = renderToStaticMarkup(createElement(DocumentLibrary, { ...base, data: { items: [], nextCursor: null }, onBulkAction: async () => null }));
    assert.doesNotMatch(empty, />Selecionar</);
  });
});

test('ações da seleção ficam ao lado do subtítulo da lista, sem barra fixa no rodapé', () => {
  const library = source('pages/assinaturas/components/DocumentLibrary.tsx');
  const css = source('pages/assinaturas/AssinaturasPage.ds.css');
  assert.match(library, /if \(section\.key === activeKey\) \{\s*return \(\s*<DocumentBulkActions/, 'na seção em seleção as ações substituem o botão Selecionar');
  assert.match(library, /renderCard\(card, section\.key === activeKey\)/, 'só os cards da seção em seleção viram caixas de seleção');
  const bulkRules = css.match(/\.assinaturas-bulk\s*\{[^}]*\}/g) || [];
  assert.ok(bulkRules.length);
  for (const rule of bulkRules) assert.doesNotMatch(rule, /position:\s*fixed/);
  assert.doesNotMatch(css, /data-bulk-open|--assinaturas-bulk-space/);
});

test('página liga a biblioteca à rota de ações em lote e invalida as listas', () => {
  const page = source('pages/assinaturas/AssinaturasPage.tsx');
  const hooks = source('hooks/useAssinaturas.ts');
  const api = source('api/assinaturas.ts');
  assert.match(page, /onBulkAction=\{runBulkAction\}/);
  assert.match(page, /bulkPending=\{mutations\.bulkAction\.isPending\}/);
  assert.match(page, /bulkActionResultMessage\(result\)/);
  assert.match(api, /assinaturaApiPath\('\/documentos\/acoes-em-lote'\), \{ action, documentIds \}/);
  assert.match(hooks, /bulkAction: useMutation\([\s\S]*?queryKey: \['assinaturas', 'list'\][\s\S]*?queryKey: \['assinaturas', 'doc'\][\s\S]*?queryKey: \['assinaturas', 'batch'\]/);
});
