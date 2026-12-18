import prisma from '../prisma.js';

// Propostas do projeto para o dashboard do acompanhamento, com os PDFs que o FiltroAPP já tem:
// - ComercialAPP (Precifica): revisões recebidas pela integração; os PDFs comercial e técnico são
//   puxados pelo job de sincronização e ficam como versões SYSTEM dos documentos do projeto.
// - Documentos de proposta enviados pelo PrismaCRM (link externo, em geral SharePoint) ou anexados
//   manualmente no fluxo do projeto.
// - Access: só a identificação; o banco do comercial não traz arquivo.

const PROPOSAL_DOCUMENT_TYPES = ['COMMERCIAL_PROPOSAL', 'TECHNICAL_PROPOSAL'];
const DOCUMENT_KIND_LABELS = { COMERCIAL: 'COMMERCIAL', TECNICA: 'TECHNICAL' };

const toNumber = value => value == null ? null : Number(value);
const isHttpUrl = value => typeof value === 'string' && /^https?:\/\//i.test(value);

/** `sourceVersion` das versões SYSTEM: `<código>:<revisão>:<documento>[:<geração>]`. */
function syncedDocumentKey(sourceVersion) {
  const [code, revision, documentId] = String(sourceVersion || '').split(':');
  return code && revision && documentId ? `${code}:${revision}:${documentId}` : null;
}

export async function listProjectProposals(projectId, { database = prisma } = {}) {
  const [project, revisions, syncedVersions, documents, additionals, budget] = await Promise.all([
    database.project.findUnique({ where: { id: projectId }, select: { id: true, commercialProposalCode: true } }),
    database.commercialAppProposal.findMany({
      where: { projectId }, orderBy: [{ proposalCode: 'asc' }, { revisionNumber: 'desc' }],
      select: { externalId: true, proposalCode: true, revisionNumber: true, proposalKind: true, parentProposalCode: true,
        title: true, salePrice: true, selectionStatus: true, approvedAt: true, receivedAt: true, snapshot: true }
    }),
    database.projectDocumentVersion.findMany({
      where: { source: 'SYSTEM', externalId: { startsWith: 'comercialapp:' }, document: { projectId } },
      select: { sourceVersion: true }
    }),
    database.projectDocument.findMany({
      where: { projectId, archivedAt: null, type: { in: PROPOSAL_DOCUMENT_TYPES } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, type: true, title: true, createdAt: true,
        currentVersion: { select: { id: true, source: true, contentKind: true, externalId: true, externalUrl: true,
          originalFileName: true, mimeType: true, versionLabel: true, createdAt: true } } }
    }),
    database.projectAdditionalProposal.findMany({
      where: { projectId, active: true, source: 'ACCESS_IMPORT' },
      select: { proposalCode: true, codProp: true, sourceProposalCodBd: true }
    }),
    database.projectBudget.findUnique({
      where: { projectId_version: { projectId, version: 1 } },
      select: { source: true, sourceProposalCodBd: true }
    })
  ]);
  if (!project) return null;

  const synced = new Set(syncedVersions.map(version => syncedDocumentKey(version.sourceVersion)).filter(Boolean));
  const commercialApp = revisions.map(({ snapshot, ...revision }) => ({
    externalId: revision.externalId,
    proposalCode: revision.proposalCode,
    revisionNumber: revision.revisionNumber,
    kind: revision.proposalKind === 'ADDITIONAL' ? 'ADDITIONAL' : 'MAIN',
    parentProposalCode: revision.parentProposalCode,
    title: revision.title,
    salePrice: toNumber(revision.salePrice),
    selected: revision.selectionStatus === 'SELECTED',
    approvedAt: revision.approvedAt,
    receivedAt: revision.receivedAt,
    documents: (snapshot?.documents ?? []).map(document => ({
      id: document.id,
      kind: DOCUMENT_KIND_LABELS[document.kind] ?? 'OTHER',
      fileName: document.fileName,
      available: synced.has(`${revision.proposalCode}:${revision.revisionNumber}:${document.id}`)
    }))
  }));

  // Os PDFs do ComercialAPP já aparecem na revisão; aqui ficam só os demais documentos de proposta.
  const projectDocuments = documents
    .filter(document => document.currentVersion && !(document.currentVersion.source === 'SYSTEM'
      && String(document.currentVersion.externalId || '').startsWith('comercialapp:')))
    .map(document => {
      const version = document.currentVersion;
      const managed = version.contentKind === 'MANAGED_FILE';
      return {
        documentId: document.id,
        versionId: version.id,
        type: document.type === 'TECHNICAL_PROPOSAL' ? 'TECHNICAL' : 'COMMERCIAL',
        title: document.title,
        source: version.source,
        fileName: version.originalFileName,
        versionLabel: version.versionLabel,
        createdAt: version.createdAt,
        file: managed ? { mimeType: version.mimeType } : null,
        externalUrl: !managed && isHttpUrl(version.externalUrl) ? version.externalUrl : null
      };
    })
    .filter(document => document.file || document.externalUrl);

  const accessCodBds = [budget?.source === 'ACCESS_IMPORT' ? budget.sourceProposalCodBd : null,
    ...additionals.map(item => item.sourceProposalCodBd)].filter(value => value != null);
  const accessRows = accessCodBds.length ? await database.commercialProposal.findMany({
    where: { codBd: { in: accessCodBds } },
    select: { codBd: true, codProp: true, nRev: true, salePrice: true, proposalDate: true }
  }) : [];
  const access = accessRows.map(row => ({
    proposalCode: String(row.codProp),
    revisionNumber: row.nRev,
    kind: row.codBd === budget?.sourceProposalCodBd && budget?.source === 'ACCESS_IMPORT' ? 'MAIN' : 'ADDITIONAL',
    salePrice: toNumber(row.salePrice),
    proposalDate: row.proposalDate
  })).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'MAIN' ? -1 : 1));

  return { projectId, proposalCode: project.commercialProposalCode ?? null, commercialApp, documents: projectDocuments, access };
}

/** Confere que a versão é o arquivo atual de um documento de proposta do projeto. */
export async function findProjectProposalFileVersion(projectId, documentId, versionId, { database = prisma } = {}) {
  return database.projectDocumentVersion.findFirst({
    where: { id: versionId, documentId, contentKind: 'MANAGED_FILE',
      document: { projectId, archivedAt: null, type: { in: PROPOSAL_DOCUMENT_TYPES } } },
    select: { id: true, documentId: true }
  });
}
