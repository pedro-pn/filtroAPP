import { lazy, Suspense, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ExternalLink, FileText } from 'lucide-react';

import {
  downloadCommercialAppDocument,
  downloadProjectProposalDocument,
  getProjectProposals,
  type ProjectProposalsResponse
} from '../../api/acompanhamentoComercial';
import { downloadBlob } from '../../utils/download';
import { BrandLoading } from '../brand/BrandLoading';
import { AppIcon } from '../icons/AppIcon';
import { Modal } from '../ui/Modal';
import { Alert, Badge, Button, EmptyState, Skeleton } from '../ui/ds';
import { useToast } from '../ui/ToastContext';
import { brl, fmtDate } from './projectDetailModel';
import './ProjectReportsDialog.css';
import './ProjectProposalsDialog.css';

const PdfCanvasViewer = lazy(() => import('./PdfCanvasViewer').then(module => ({ default: module.PdfCanvasViewer })));

export interface ProposalProject { projectId: string; code: string }

type Revision = ProjectProposalsResponse['commercialApp'][number];
type ProposalDocument = ProjectProposalsResponse['documents'][number];
interface PdfPreview { title: string; fileName: string; blob: Blob }

const DOCUMENT_LABELS = { COMMERCIAL: 'PDF comercial', TECHNICAL: 'PDF técnico', OTHER: 'Documento' } as const;
const SOURCE_LABELS: Record<ProposalDocument['source'], string> = { CRM: 'PrismaCRM', MANUAL: 'Anexo do projeto', SYSTEM: 'Sistema' };

function pdfFileName(name: string | null | undefined, fallback: string) {
  const base = (name || fallback).trim() || fallback;
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

/**
 * Propostas do projeto (principal e adicionais) com os PDFs que o FiltroAPP já recebeu:
 * revisões do ComercialAPP (Precifica), documentos do PrismaCRM (links, em geral SharePoint)
 * e anexos do fluxo do projeto. Propostas do Access aparecem só como identificação.
 */
export function ProjectProposalsButton({ projects, label = 'Propostas e PDFs' }: { projects: ProposalProject[]; label?: string }) {
  const [open, setOpen] = useState(false);
  if (!projects.length) return null;
  return <>
    <Button type="button" size="sm" variant="secondary" iconLeft={<AppIcon icon={FileText} />} aria-haspopup="dialog"
      className="acp-proposals-trigger" data-acp-proposals-open onClick={() => setOpen(true)}>{label}</Button>
    {open ? <ProjectProposalsDialog projects={projects} onClose={() => setOpen(false)} /> : null}
  </>;
}

function ProjectProposalsDialog({ projects, onClose }: { projects: ProposalProject[]; onClose: () => void }) {
  const toast = useToast();
  const [preview, setPreview] = useState<PdfPreview | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const queries = useQueries({ queries: projects.map(project => ({
    queryKey: ['project-proposals', project.projectId],
    queryFn: () => getProjectProposals(project.projectId)
  })) });

  async function openPdf(key: string, title: string, fileName: string, load: () => Promise<Blob>) {
    if (opening) return;
    setOpening(key);
    try {
      setPreview({ title, fileName, blob: await load() });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível abrir o PDF.', 'error');
    } finally {
      setOpening(null);
    }
  }

  const openRevisionDocument = (projectId: string, revision: Revision, document: Revision['documents'][number]) => openPdf(
    `${revision.externalId}:${document.id}`,
    `Proposta ${revision.proposalCode} · revisão ${revision.revisionNumber} · ${DOCUMENT_LABELS[document.kind]}`,
    pdfFileName(document.fileName, `proposta-${revision.proposalCode}-rev${revision.revisionNumber}`),
    () => downloadCommercialAppDocument(projectId, revision.externalId, document.id));

  const openProjectDocument = (projectId: string, document: ProposalDocument) => openPdf(
    document.versionId, document.title, pdfFileName(document.fileName, document.title),
    () => downloadProjectProposalDocument(projectId, document.documentId, document.versionId));

  return <>
    <Modal open={!preview} onClose={onClose} closeOnBackdrop appearance="design-system" title="Propostas do projeto"
      size="lg" fullscreenOnMobile={false} panelClassName="acp-proposals-modal">
      <div className="acp-proposals" data-acp-proposals-dialog>
        {projects.map((project, index) => {
          const query = queries[index];
          return <section key={project.projectId} className="acp-proposals-project" aria-label={`Propostas da missão ${project.code}`}>
            {projects.length > 1 ? <h3>Missão {project.code || 'sem código'}</h3> : null}
            {query?.isLoading ? <Skeleton height={96} />
              : query?.isError ? <Alert tone="warning" title="Não foi possível carregar as propostas."
                action={<Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Tentar novamente</Button>} />
                : query?.data ? <ProposalList data={query.data} opening={opening}
                  onOpenRevision={(revision, document) => void openRevisionDocument(project.projectId, revision, document)}
                  onOpenDocument={document => void openProjectDocument(project.projectId, document)} /> : null}
          </section>;
        })}
      </div>
    </Modal>
    <Modal open={Boolean(preview)} onClose={() => setPreview(null)} appearance="design-system" title="Visualizar proposta"
      size="full" panelClassName="acp-pdf-viewer-modal">
      {preview ? <div className="acp-pdf-viewer">
        <header className="acp-pdf-viewer-head">
          <p>{preview.title}</p>
          <div className="acp-pdf-viewer-actions">
            <Button size="sm" variant="primary" type="button" onClick={() => downloadBlob(preview.blob, preview.fileName)}>Baixar PDF</Button>
            <Button size="sm" variant="secondary" type="button" onClick={() => setPreview(null)}>Voltar às propostas</Button>
          </div>
        </header>
        <Suspense fallback={<BrandLoading label="Preparando visualizador" />}>
          <PdfCanvasViewer blob={preview.blob} />
        </Suspense>
      </div> : null}
    </Modal>
  </>;
}

function ProposalList({ data, opening, onOpenRevision, onOpenDocument }: {
  data: ProjectProposalsResponse; opening: string | null;
  onOpenRevision: (revision: Revision, document: Revision['documents'][number]) => void;
  onOpenDocument: (document: ProposalDocument) => void;
}) {
  const selected = data.commercialApp.filter(revision => revision.selected)
    .sort((a, b) => (a.kind === b.kind ? a.proposalCode.localeCompare(b.proposalCode) : a.kind === 'MAIN' ? -1 : 1));
  const others = data.commercialApp.filter(revision => !revision.selected);
  const empty = !data.commercialApp.length && !data.documents.length && !data.access.length;
  if (empty) return <EmptyState title="Nenhuma proposta vinculada"
    description={data.proposalCode ? `A proposta ${data.proposalCode} ainda não chegou pelo ComercialAPP nem tem PDF anexado ao projeto.`
      : 'O projeto ainda não tem proposta vinculada.'} />;

  const revisionCard = (revision: Revision) => <li key={revision.externalId} className="acp-proposal" data-acp-proposal={revision.externalId}>
    <div className="acp-proposal__head">
      <strong>Proposta {revision.proposalCode}</strong>
      <span>Revisão {revision.revisionNumber}</span>
      <Badge tone={revision.kind === 'MAIN' ? 'info' : 'neutral'}>{revision.kind === 'MAIN' ? 'Principal' : 'Adicional'}</Badge>
      {revision.selected ? <Badge tone="success">Vigente</Badge> : null}
    </div>
    <p className="acp-proposal__meta">
      {revision.title ? <span>{revision.title}</span> : null}
      {revision.salePrice != null ? <span>Venda {brl(revision.salePrice)}</span> : null}
      {revision.kind === 'ADDITIONAL' && revision.parentProposalCode ? <span>Mãe {revision.parentProposalCode}</span> : null}
      <span>{revision.approvedAt ? `Aprovada em ${fmtDate(revision.approvedAt)}` : `Recebida em ${fmtDate(revision.receivedAt)}`}</span>
      <span>Precifica</span>
    </p>
    <div className="acp-proposal__actions">
      {revision.documents.length ? revision.documents.map(document => <Button key={document.id} type="button" size="sm"
        variant={document.kind === 'COMMERCIAL' ? 'primary' : 'secondary'} iconLeft={<AppIcon icon={FileText} />}
        disabled={!document.available || Boolean(opening)} loading={opening === `${revision.externalId}:${document.id}`}
        title={document.available ? document.fileName : 'PDF ainda não sincronizado do Precifica'}
        onClick={() => onOpenRevision(revision, document)}>
        {DOCUMENT_LABELS[document.kind]}{document.available ? '' : ' (sincronizando)'}
      </Button>) : <span className="acp-proposal__empty">Revisão sem PDF no Precifica.</span>}
    </div>
  </li>;

  return <div className="acp-proposals-list">
    {selected.length ? <ul>{selected.map(revisionCard)}</ul> : null}
    {data.documents.length ? <>
      <h4>Documentos de proposta do projeto</h4>
      <ul>{data.documents.map(document => <li key={document.versionId} className="acp-proposal" data-acp-proposal-document={document.documentId}>
        <div className="acp-proposal__head">
          <strong>{document.title}</strong>
          {document.versionLabel ? <span>{document.versionLabel}</span> : null}
          <Badge tone="neutral">{document.type === 'TECHNICAL' ? 'Técnica' : 'Comercial'}</Badge>
        </div>
        <p className="acp-proposal__meta"><span>{SOURCE_LABELS[document.source]}</span><span>Atualizado em {fmtDate(document.createdAt)}</span></p>
        <div className="acp-proposal__actions">
          {document.file ? <Button type="button" size="sm" variant="primary" iconLeft={<AppIcon icon={FileText} />}
            disabled={Boolean(opening)} loading={opening === document.versionId} onClick={() => onOpenDocument(document)}>Abrir PDF</Button>
            : document.externalUrl ? <a className="fv-button fv-button--primary fv-button--sm" href={document.externalUrl} target="_blank" rel="noopener noreferrer">
              <AppIcon icon={ExternalLink} size="sm" /><span className="fv-button__label">Abrir no SharePoint/CRM</span>
            </a> : null}
        </div>
      </li>)}</ul>
    </> : null}
    {data.access.length ? <>
      <h4>Propostas do Access</h4>
      <ul>{data.access.map(item => <li key={`${item.proposalCode}-${item.revisionNumber}`} className="acp-proposal">
        <div className="acp-proposal__head">
          <strong>Proposta {item.proposalCode}</strong><span>Revisão {item.revisionNumber}</span>
          <Badge tone={item.kind === 'MAIN' ? 'info' : 'neutral'}>{item.kind === 'MAIN' ? 'Principal' : 'Adicional'}</Badge>
        </div>
        <p className="acp-proposal__meta">
          {item.salePrice != null ? <span>Venda {brl(item.salePrice)}</span> : null}
          {item.proposalDate ? <span>Emitida em {fmtDate(item.proposalDate)}</span> : null}
          <span>O banco do Access não traz o PDF; anexe-o nos documentos do projeto para abrir por aqui.</span>
        </p>
      </li>)}</ul>
    </> : null}
    {others.length ? <details className="acp-proposals-others">
      <summary>Outras revisões recebidas ({others.length})</summary>
      <ul>{others.map(revisionCard)}</ul>
    </details> : null}
  </div>;
}
