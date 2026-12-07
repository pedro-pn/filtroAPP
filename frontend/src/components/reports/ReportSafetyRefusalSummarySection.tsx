import { readSafetyRefusals } from '../../../../shared/modules/rdo-safety-refusal.js';
import { Card } from '../ui/ds';
import './SafetyRefusalFields.css';

// Leitura do relatório: recusas de serviço por segurança, como aparecem no RDO.
export function ReportSafetyRefusalSummarySection({ specialConditions }: { specialConditions: unknown }) {
  const refusals = readSafetyRefusals(specialConditions);
  if (!refusals.length) return null;

  return (
    <Card className="rdo-report-detail-card" padding="md" title="Recusa de serviço por segurança">
      <ul className="safety-refusal-summary">
        {refusals.map(item => (
          <li className="safety-refusal-summary__item" key={item.id || `${item.serviceName}-${item.reason}`}>
            <span className="detail-label">{item.serviceName}</span>
            <span className="detail-value">Quem recusou: {item.collaborators.map(collaborator => collaborator.name || collaborator.id).join(', ') || '-'}</span>
            <p className="detail-value safety-refusal-summary__reason">{item.reason}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
