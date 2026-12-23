import { corporateDateKey } from '../calendar/corporate-calendar.js';

// Desligado na data do relatório. O próprio dia do desligamento ainda conta como
// trabalhado; inativo sem data de desligamento não entra em data nenhuma. A admissão
// não é conferida: pode ser provisória ou de uma recontratação posterior.
export function isCollaboratorDismissedOn(collaborator, date) {
  if (collaborator?.terminationDate) {
    return corporateDateKey(date) > corporateDateKey(collaborator.terminationDate);
  }
  return collaborator?.isActive === false;
}
