import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { listCollaboratorDocumentTypes, type CollaboratorDocumentType } from '../../../api/efetivoPlanning';
import type { ProjectWorkflow, ProjectWorkflowPatch } from '../../../api/projectWorkflow';
import { Alert, Badge, Field, Input } from '../../../components/ui/ds';
import { RemoveIconButton } from '../../../components/ui/RemoveIconButton';
import {
  COLLABORATOR_DOCUMENT_CATEGORIES,
  COLLABORATOR_DOCUMENT_CATEGORY_LABELS,
  normalizeDocumentTypeCode,
  type CollaboratorDocumentCategory,
  type CollaboratorDocumentRequirement
} from '../../../../../shared/modules/collaborator-documents.js';
import { ProjectWorkflowCategory } from './ProjectWorkflowCategory';
import './ProjectWorkflowCollaboratorDocuments.css';

const GROUP_LABELS: Record<CollaboratorDocumentCategory | 'OTHER', string> = {
  TRAINING: 'Treinamentos (NRs e cursos)',
  EXAM: 'Exames',
  DOCUMENT: 'Documentos',
  CERTIFICATE: 'Certificados',
  OTHER: 'Outros'
};

function matches(item: CollaboratorDocumentType, search: string) {
  const term = search.trim().toLocaleLowerCase('pt-BR');
  return !term || item.title.toLocaleLowerCase('pt-BR').includes(term) || item.typeCode.toLocaleLowerCase('pt-BR').includes(term);
}

/**
 * Documentos de cada colaborador que o cliente exige para a obra, escolhidos no catálogo publicado pelo
 * Conecta. Alimentam o filtro opcional da seleção de equipe e a lista de aptos do Acompanhamento; não
 * entram na prontidão da documentação antecipada nem bloqueiam etapas.
 */
export function ProjectWorkflowCollaboratorDocuments({ workflow, saving, onPatch }: {
  workflow: ProjectWorkflow;
  saving: boolean;
  onPatch: (payload: ProjectWorkflowPatch) => void;
}) {
  const canEdit = workflow.permissions.canEdit;
  const current = workflow.collaboratorDocumentRequirements;
  const selected = current || [];
  const selectedCodes = new Set(selected.map(item => normalizeDocumentTypeCode(item.typeCode)));
  const [search, setSearch] = useState('');
  const catalog = useQuery({ queryKey: ['efetivo-documentation-types'], queryFn: listCollaboratorDocumentTypes, staleTime: 5 * 60_000, enabled: canEdit });
  const groups = useMemo(() => {
    const items = (catalog.data?.items || []).filter(item => matches(item, search));
    return [...COLLABORATOR_DOCUMENT_CATEGORIES, 'OTHER' as const]
      .map(category => ({ category, items: items.filter(item => (item.category || 'OTHER') === category) }))
      .filter(group => group.items.length);
  }, [catalog.data, search]);
  const save = (items: CollaboratorDocumentRequirement[]) => onPatch({ action: 'collaborator_documents', version: workflow.version, items });
  const toggle = (item: CollaboratorDocumentType, checked: boolean) => save(checked
    ? [...selected, { typeCode: item.typeCode, title: item.title, category: item.category }]
    : selected.filter(entry => normalizeDocumentTypeCode(entry.typeCode) !== normalizeDocumentTypeCode(item.typeCode)));
  const status = current === null ? 'Não informado' : selected.length ? `${selected.length} documento${selected.length === 1 ? '' : 's'}` : 'Nenhum documento';
  return (
    <ProjectWorkflowCategory
      title="Documentação exigida dos colaboradores"
      description="Marque os documentos, exames, treinamentos e certificados de cada colaborador que precisarão ser enviados ao cliente. A lista serve para filtrar a equipe e mostrar quem está apto; não bloqueia etapas."
      area="Planejamento"
      status={status}
      complete={selected.length > 0}
      className="project-workflow-collaborator-documents"
      data-project-workflow-collaborator-documents
    >
      <div className="project-workflow-collaborator-documents__selected" aria-label="Documentos exigidos">
        {selected.length ? <ul>
          {selected.map(item => (
            <li key={item.typeCode}>
              <span><strong>{item.typeCode}</strong>{normalizeDocumentTypeCode(item.title) !== item.typeCode ? <small>{item.title}</small> : null}</span>
              {item.category ? <Badge tone="neutral">{COLLABORATOR_DOCUMENT_CATEGORY_LABELS[item.category]}</Badge> : null}
              {canEdit ? <RemoveIconButton label={`Remover ${item.typeCode} da documentação exigida`} disabled={saving} onClick={() => save(selected.filter(entry => entry.typeCode !== item.typeCode))} /> : null}
            </li>
          ))}
        </ul> : <p className="project-workflow-category-note">{current === null ? 'Nenhum documento cadastrado ainda. Escolha abaixo o que o cliente vai exigir de cada colaborador.' : 'Nenhum documento exigido cadastrado.'}</p>}
      </div>
      {canEdit ? <div className="project-workflow-collaborator-documents__catalog">
        {catalog.isLoading ? <p className="project-workflow-category-note">Carregando o catálogo de documentos do RH…</p>
          : catalog.isError ? <Alert tone="warning" action={{ label: 'Tentar novamente', onClick: () => { void catalog.refetch(); } }}>Não foi possível carregar o catálogo de documentos do RH.</Alert>
          : !catalog.data?.configured ? <Alert tone="info">A integração de RH (Conecta) não está configurada; o catálogo de documentos fica indisponível.</Alert>
          : !catalog.data.items.length ? <Alert tone="info">O Conecta ainda não publicou nenhum documento de colaborador.</Alert>
          : <>
            <Field id="collaborator-document-search" label="Buscar documento" optionalText=""><Input id="collaborator-document-search-control" size="sm" type="search" placeholder="Código ou nome (ex.: NR-35, ASO)" value={search} onChange={event => setSearch(event.target.value)} /></Field>
            {groups.length ? groups.map(group => (
              <fieldset key={group.category} className="project-workflow-collaborator-documents__group">
                <legend>{GROUP_LABELS[group.category]}</legend>
                {group.items.map(item => {
                  const checked = selectedCodes.has(normalizeDocumentTypeCode(item.typeCode));
                  const id = `collaborator-document-${item.typeCode.replace(/[^A-Za-z0-9_-]/g, '_')}`;
                  return (
                    <label key={item.typeCode} htmlFor={id} className={checked ? 'is-checked' : ''}>
                      <input id={id} type="checkbox" checked={checked} disabled={saving} onChange={event => toggle(item, event.target.checked)} />
                      <span><strong>{item.typeCode}</strong>{normalizeDocumentTypeCode(item.title) !== item.typeCode ? <small>{item.title}</small> : null}</span>
                      <small className="project-workflow-collaborator-documents__count">{item.collaboratorCount} colaborador{item.collaboratorCount === 1 ? '' : 'es'}</small>
                    </label>
                  );
                })}
              </fieldset>
            )) : <p className="project-workflow-category-note">Nenhum documento encontrado para “{search}”.</p>}
          </>}
      </div> : null}
    </ProjectWorkflowCategory>
  );
}
