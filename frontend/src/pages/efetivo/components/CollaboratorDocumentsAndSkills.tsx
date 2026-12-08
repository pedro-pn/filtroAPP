import { useQuery } from '@tanstack/react-query';

import { listDocumentationProjects } from '../../../api/efetivoPlanning';
import { collaboratorSkillEntries, collaboratorSkillLevelMeta, type CollaboratorSkillLevels } from '../../../../../shared/modules/collaborator-skills.js';
import { ConectaCompliancePanel } from './ConectaCompliancePanel';
import '../../../components/efetivo/CollaboratorSkillTags.css';
import './CollaboratorDocuments.css';

/**
 * Aba "Documentação e habilidades" do diálogo do colaborador: documentos do RH no período (com os exigidos
 * pela obra destacados) e a matriz de habilidades completa, inclusive o que ainda não foi avaliado.
 */
export function CollaboratorDocumentsAndSkills({ collaboratorId, skillLevels, date, endDate = date, projectId }: {
  collaboratorId: string;
  skillLevels?: CollaboratorSkillLevels | null;
  date: string;
  endDate?: string;
  projectId?: string;
}) {
  const projects = useQuery({ queryKey: ['efetivo-documentation-projects'], queryFn: listDocumentationProjects, staleTime: 60_000, enabled: Boolean(projectId) });
  const required = projects.data?.find(item => item.projectId === projectId)?.requirements;
  const skills = collaboratorSkillEntries(skillLevels, { includeZero: true }).sort((left, right) => right.level - left.level);
  return (
    <div className="efetivo-collaborator-profile" data-collaborator-profile={collaboratorId}>
      <ConectaCompliancePanel collaboratorId={collaboratorId} date={date} endDate={endDate} layout="table" requiredDocuments={required} />
      <section className="efetivo-collaborator-skills" aria-label="Habilidades">
        <header><strong>Habilidades</strong><span>Níveis de 0 a 3 da matriz do Efetivo</span></header>
        <ul>
          {skills.map(entry => {
            const meta = collaboratorSkillLevelMeta(entry.level);
            return (
              <li key={entry.key} className={`fv-skill-level--${entry.level}`}>
                <span className="fv-skill-tag__level" aria-hidden="true">{entry.level}</span>
                <span className="efetivo-collaborator-skills__name">{entry.label}</span>
                <small>{entry.level === 0 ? 'Sem experiência ou não avaliado' : meta.label}</small>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
