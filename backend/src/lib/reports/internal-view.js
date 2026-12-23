import { projectView } from '../projects/project-view.js';
import { clientReportView, reportSignatureView } from './client-view.js';

const hasSignature = value => Boolean(value) && typeof value === 'object' && Object.hasOwn(value, 'signatureImage');

function omitSignature({ signatureImage: _signatureImage, ...rest }) {
  return rest;
}

function specialWithoutLeaderSignature(special) {
  let result = special;
  if (hasSignature(special?.__leaderSnapshot)) {
    result = { ...result, __leaderSnapshot: omitSignature(special.__leaderSnapshot) };
  }
  const original = special?.__editOriginalSnapshot;
  if (hasSignature(original?.specialConditions?.__leaderSnapshot)) {
    result = { ...result, __editOriginalSnapshot: { ...original, specialConditions: specialWithoutLeaderSignature(original.specialConditions) } };
  }
  return result;
}

function authorView(user) {
  if (!user) return user;
  return { id: user.id, name: user.name, collaborator: user.collaborator ?? null };
}

// O relatório como as telas internas recebem. Nas respostas não vão:
// - a assinatura do líder: só entra no PDF, montado no servidor, e repete centenas de KB
//   por relatório. Ao salvar, ela é lida de novo do projeto, não do que a tela envia;
// - o e-mail de autor e revisor, usado nos avisos automáticos;
// - os dados técnicos das assinaturas (link, IP, navegador, arquivos das versões), que
//   ficam na trilha de auditoria e no PDF final.
export function internalReportView(report) {
  if (!report) return report;
  const {
    versions: _versions, zapsignDocToken: _docToken, zapsignSignerToken: _signerToken, zapsignDocUrl: _docUrl, ...view
  } = report;
  if (report.specialConditions) view.specialConditions = specialWithoutLeaderSignature(report.specialConditions);
  if (report.project) {
    view.project = projectView(report.project);
    if (hasSignature(view.project.operator)) view.project.operator = omitSignature(view.project.operator);
  }
  if (report.createdBy) view.createdBy = authorView(report.createdBy);
  if (report.reviewedBy) view.reviewedBy = authorView(report.reviewedBy);
  if (Array.isArray(report.reportSignatures)) view.reportSignatures = report.reportSignatures.map(reportSignatureView);
  return view;
}

export function reportViewForRole(role, report) {
  return role === 'CLIENT' ? clientReportView(report) : internalReportView(report);
}
