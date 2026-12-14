// A lista explícita faz novas escritas exigirem um cenário de persistência.
export const API_WRITE_SIMULATION_CASES = [
  'rh.conecta.events.post',
  'quality.records.create',
  'logistics.unloadings.create',
  'acompanhamento.opportunities.post',
  'efetivo.projects.create',
  'efetivo.projects.commercialFact.post',
  'efetivo.projects.commercialStatus.post',
  'efetivo.projects.document.post'
];
