import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

const source = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

const documentFixture = (overrides = {}) => ({
  id: 'doc-1', title: 'Contrato de prestação', originalFileName: 'contrato-v3.pdf', status: 'CONCLUIDO', pageCount: 1, signerCount: 0, signedCount: 0,
  progressLabel: '0 de 0 assinaturas', hasExpiredInvites: false, isArchived: false, archivedAt: null, batchId: null,
  createdAt: '2026-11-30T12:00:00Z', completedAt: '2026-11-30T13:00:00Z', signers: [], fields: [],
  permissions: { isOwner: true, access: 'OWNER', canEdit: false }, ...overrides
});

test('tela do documento oferece Renomear para quem pode editar, em qualquer status exceto finalizando', async t => {
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, esbuild: { jsx: 'automatic' }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  t.after(() => server.close());
  const { ToastContext } = await server.ssrLoadModule('/src/components/ui/ToastContext.ts');
  const { DocumentDetailView } = await server.ssrLoadModule('/src/pages/assinaturas/components/DocumentDetailView.tsx');
  const render = document => renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(ToastContext.Provider, { value: { showToast() {} } }, createElement(MemoryRouter, {},
      createElement(DocumentDetailView, { document, tab: 'audit', pageNumber: 1, onTabChange() {}, onPageChange() {}, onBack() {} })))));
  const renameButton = /<button(?=[^>]*fv-button)[^>]*>(?:(?!<\/button>)[\s\S])*>Renomear<\/span><\/button>/;

  const concluded = render(documentFixture());
  assert.match(concluded, renameButton, 'concluído pode ser renomeado');
  assert.doesNotMatch(concluded.match(renameButton)[0], /disabled=""/);
  assert.match(concluded, /fv-page-header__actions[\s\S]*Renomear/, 'botão fica no cabeçalho, ao lado do título');
  for (const status of ['RASCUNHO', 'AGUARDANDO_ASSINATURAS', 'CANCELADO']) assert.match(render(documentFixture({ status })), renameButton, status);
  assert.match(render(documentFixture({ archivedAt: '2026-11-30T14:00:00Z', isArchived: true })), renameButton, 'arquivado também');
  const finalizing = render(documentFixture({ status: 'FINALIZANDO' })).match(renameButton)[0];
  assert.match(finalizing, /disabled=""/);
  assert.match(finalizing, /title="Aguarde a geração do PDF final\."/);
  assert.match(render(documentFixture({ status: 'AGUARDANDO_ASSINATURAS', permissions: { isOwner: false, access: 'EDIT', canEdit: false } })), renameButton, 'compartilhado com edição');
  assert.doesNotMatch(render(documentFixture({ permissions: { isOwner: false, access: 'VIEW', canEdit: false } })), />Renomear</, 'só visualização não renomeia');
});

test('renomear usa PATCH só com o título, atualiza documento, lista e lote, e o diálogo preserva o nome do arquivo', () => {
  const api = source('api/assinaturas.ts');
  const hooks = source('hooks/useAssinaturas.ts');
  const dialog = source('pages/assinaturas/components/RenameDocumentDialog.tsx');
  assert.match(api, /apiClient\.patch<\{ id: string; title: string \}>\(assinaturaApiPath\(`\/documentos\/\$\{id\}`\), \{ title \}\)/);
  assert.match(hooks, /rename: useMutation\(\{[\s\S]*?renameSignatureDocument\(id, title\)[\s\S]*?invalidate\(variables\.id\)[\s\S]*?queryKey: \['assinaturas', 'batch'\]/);
  assert.match(dialog, /DOCUMENT_TITLE_MAX_LENGTH = 180/, 'mesmo limite do backend');
  assert.match(dialog, /O arquivo continua como/);
  assert.match(dialog, /if \(next === title\) \{ onClose\(\); return; \}/, 'sem mudança, não chama a API');
});
