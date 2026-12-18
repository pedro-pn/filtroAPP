import test from 'node:test';
import assert from 'node:assert/strict';
import { findProjectProposalFileVersion, listProjectProposals } from '../src/lib/acompanhamento/project-proposals.js';

function fakeDatabase(overrides = {}) {
  const calls = {};
  const table = (name, rows) => ({
    findMany: async args => { calls[name] = args; return rows; },
    findFirst: async args => { calls[name] = args; return rows[0] ?? null; },
    findUnique: async args => { calls[name] = args; return rows[0] ?? null; }
  });
  return { calls, database: {
    project: table('project', overrides.project ?? [{ id: 'p1', commercialProposalCode: '5839' }]),
    commercialAppProposal: table('commercialAppProposal', overrides.revisions ?? [
      { externalId: 'ext-main-2', proposalCode: '5839', revisionNumber: 2, proposalKind: 'MAIN', parentProposalCode: null,
        title: 'Limpeza química', salePrice: '221047.00', selectionStatus: 'SELECTED', approvedAt: null, receivedAt: new Date('2026-10-01'),
        snapshot: { documents: [{ id: 'doc-c', kind: 'COMERCIAL', fileName: 'comercial.pdf' }, { id: 'doc-t', kind: 'TECNICA', fileName: 'tecnica.pdf' }] } },
      { externalId: 'ext-add-0', proposalCode: '5901', revisionNumber: 0, proposalKind: 'ADDITIONAL', parentProposalCode: '5839',
        title: 'Adicional', salePrice: null, selectionStatus: 'STAGED', approvedAt: null, receivedAt: new Date('2026-11-01'), snapshot: {} }
    ]),
    projectDocumentVersion: table('projectDocumentVersion', overrides.versions ?? [
      { sourceVersion: '5839:2:doc-c:gen-1' }, { sourceVersion: '5839:1:doc-t' }
    ]),
    projectDocument: table('projectDocument', overrides.documents ?? [
      { id: 'd1', type: 'COMMERCIAL_PROPOSAL', title: 'Proposta comercial', createdAt: new Date(),
        currentVersion: { id: 'v1', source: 'SYSTEM', contentKind: 'MANAGED_FILE', externalId: 'comercialapp:5839:COMMERCIAL_PROPOSAL' } },
      { id: 'd2', type: 'COMMERCIAL_PROPOSAL', title: 'Proposta no SharePoint', createdAt: new Date(),
        currentVersion: { id: 'v2', source: 'CRM', contentKind: 'EXTERNAL_REFERENCE', externalUrl: 'https://empresa.sharepoint.com/p.pdf' } },
      { id: 'd3', type: 'TECHNICAL_PROPOSAL', title: 'Técnica anexada', createdAt: new Date(),
        currentVersion: { id: 'v3', source: 'MANUAL', contentKind: 'MANAGED_FILE', originalFileName: 'tecnica.pdf', mimeType: 'application/pdf' } },
      { id: 'd4', type: 'COMMERCIAL_PROPOSAL', title: 'Link inválido', createdAt: new Date(),
        currentVersion: { id: 'v4', source: 'CRM', contentKind: 'EXTERNAL_REFERENCE', externalUrl: 'javascript:alert(1)' } }
    ]),
    projectAdditionalProposal: table('projectAdditionalProposal', overrides.additionals ?? [{ proposalCode: '4100', codProp: 4100, sourceProposalCodBd: 77 }]),
    projectBudget: table('projectBudget', overrides.budget ?? [{ source: 'COMERCIAL_APP', sourceProposalCodBd: null }]),
    commercialProposal: table('commercialProposal', overrides.access ?? [{ codBd: 77, codProp: 4100, nRev: 1, salePrice: '1000', proposalDate: null }])
  } };
}

test('propostas do projeto: revisões do ComercialAPP com PDFs sincronizados, documentos do CRM/manuais e Access', async () => {
  const { database } = fakeDatabase();
  const result = await listProjectProposals('p1', { database });
  assert.equal(result.proposalCode, '5839');
  const [main, additional] = result.commercialApp;
  assert.equal(main.selected, true);
  assert.equal(main.salePrice, 221047);
  assert.deepEqual(main.documents, [
    { id: 'doc-c', kind: 'COMMERCIAL', fileName: 'comercial.pdf', available: true },
    // A técnica sincronizada é de outra revisão: ainda não está disponível nesta.
    { id: 'doc-t', kind: 'TECHNICAL', fileName: 'tecnica.pdf', available: false }
  ]);
  assert.equal(additional.kind, 'ADDITIONAL');
  assert.equal(additional.selected, false);
  assert.deepEqual(additional.documents, []);
  // Versões SYSTEM do ComercialAPP já aparecem nas revisões; links não http são descartados.
  assert.deepEqual(result.documents.map(document => [document.documentId, document.source, document.externalUrl, Boolean(document.file)]), [
    ['d2', 'CRM', 'https://empresa.sharepoint.com/p.pdf', false],
    ['d3', 'MANUAL', null, true]
  ]);
  assert.deepEqual(result.access, [{ proposalCode: '4100', revisionNumber: 1, kind: 'ADDITIONAL', salePrice: 1000, proposalDate: null }]);
});

test('propostas do projeto: projeto inexistente e arquivo restrito a documentos de proposta', async () => {
  assert.equal(await listProjectProposals('x', { database: fakeDatabase({ project: [] }).database }), null);
  const { database, calls } = fakeDatabase({ versions: [{ id: 'v3', documentId: 'd3' }] });
  assert.deepEqual(await findProjectProposalFileVersion('p1', 'd3', 'v3', { database }), { id: 'v3', documentId: 'd3' });
  assert.deepEqual(calls.projectDocumentVersion.where, { id: 'v3', documentId: 'd3', contentKind: 'MANAGED_FILE',
    document: { projectId: 'p1', archivedAt: null, type: { in: ['COMMERCIAL_PROPOSAL', 'TECHNICAL_PROPOSAL'] } } });
});
