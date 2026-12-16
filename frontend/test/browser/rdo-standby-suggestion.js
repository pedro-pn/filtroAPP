// Run in a Playwright CLI session opened on the local Vite origin. All API calls are simulated.
async page => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const origin = new URL(page.url()).origin;
  const requests = [];
  let role = 'COLLABORATOR';
  const user = () => ({ id: 'standby-user', name: 'Usuário de teste', username: 'standby', role,
    accountType: 'INTERNAL', moduleRoles: [role === 'MANAGER' ? 'rdo:manager' : 'rdo:collaborator'],
    reportEmissionPermissions: ['SITE_RDO'], isActive: true });
  const project = { id: 'standby-project', code: '101', name: 'Projeto de teste', clientName: 'Cliente',
    location: 'Oficina', additionalWorkLocations: [], plannedServices: [], isActive: true,
    visibleToCollaborators: true, operatorId: 'colab-1', operator: { id: 'colab-1', name: 'Ana' },
    authorizedUsers: [], clientSigners: [], clientEmailCc: [], surveys: [], reportSequences: [],
    workdayHours: '09:00', weekendWorkdayHours: '08:00', includesSaturday: false, includesSunday: false };
  const emptyReport = { id: 'standby-report', projectId: project.id, project, reportType: 'RDO',
    status: 'PENDING', sequenceNumber: 1, reportDate: '2026-10-02', arrivalTime: '08:00',
    departureTime: '17:00', lunchBreak: '01:00:00', createdByUserId: 'standby-user',
    createdAt: '2026-10-02T12:00:00Z', updatedAt: '2026-10-02T12:00:00Z',
    collaborators: [{ collaboratorId: 'colab-1' }], services: [], specialConditions: {} };
  let savedReport = structuredClone(emptyReport);
  const resources = { projects: [project], collaborators: [{ id: 'colab-1', name: 'Ana', role: 'Técnico', isActive: true }],
    units: [], manometers: [], counters: [], equipments: [], equipment: [], rdoSlotMap: {},
    drafts: [], sequenceReports: [], inhibitionOptions: { vessels: [], systems: [] } };
  await page.addInitScript(() => {
    localStorage.setItem('filtrovali-react-token', 'standby-test-token');
    localStorage.setItem('filtrovali-tutorial-done:standby-user', '1');
    localStorage.setItem('filtrovali:rdo-dds-novelty:v2:standby-user', '1');
  });
  await page.unroute('**/api/**');
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    const body = request.postData() ? request.postDataJSON() : {};
    if (['POST', 'PUT', 'PATCH'].includes(request.method())) requests.push({ path, body });
    let response = [];
    if (path === '/api/auth/me') response = { user: user() };
    else if (path.includes('/notifications')) response = { items: [], criticalItems: [], unreadCount: 0, nextCursor: null };
    else if (path.includes('/bootstrap/new-report') || path.includes('/bootstrap/report-detail/')) response = resources;
    else if (path.includes('/bootstrap/gestor')) response = { ...resources, activeProjects: [project], archivedProjects: [], surveys: [], projectSegments: [], surveyQuestions: [] };
    else if (path.endsWith('/planning-context') || path.endsWith('/collaborator-prefill')) response = null;
    else if (path.endsWith('/availability')) response = { conflicts: [], holidays: [] };
    else if (path.endsWith('/anotacoes/config')) response = { disponivel: false };
    else if (path === '/api/rdo/reports/counts') response = { totals: (body.queries || []).map(() => 0) };
    else if (path === '/api/rdo/reports' && request.method() === 'POST') {
      savedReport = { ...emptyReport, ...body, status: 'PENDING' };
      response = savedReport;
    } else if (path === '/api/rdo/reports') response = url.searchParams.has('pageSize')
      ? { items: [], pagination: { total: 0, page: 1, pageSize: 25, totalPages: 0 }, groups: [] } : [];
    else if (path === '/api/rdo/reports/standby-report') {
      if (request.method() === 'PUT') savedReport = { ...savedReport, ...body };
      response = savedReport;
    } else if (path.endsWith('/standby-report/status')) {
      savedReport = { ...savedReport, ...body };
      response = savedReport;
    } else if (path.includes('/drafts') && request.method() !== 'GET') response = { id: 'draft-1', ...body };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
  });
  const newForm = async () => {
    await page.goto(`${origin}/rdo/relatorio/novo?tipo=obra`);
    await page.locator('#rdo-project').selectOption(project.id);
    await page.locator('#rdo-date').fill('2026-10-02');
    await page.locator('#rdo-arrival').fill('08:00');
    await page.locator('#rdo-departure').fill('17:00');
    await page.locator('#rdo-lunch').fill('01:00:00');
    await page.getByRole('combobox', { name: 'Adicionar colaborador', exact: true }).selectOption('colab-1');
    await page.getByRole('button', { name: 'Próximo', exact: true }).click();
    await page.getByRole('dialog', { name: 'Qual serviço foi executado hoje?' }).getByRole('button', { name: 'Não houve serviço hoje', exact: true }).click();
    await page.locator('#rdo-description').waitFor();
  };
  const dialog = () => page.getByRole('dialog', { name: 'Paradas nas anotações', exact: true });
  const notice = () => page.locator('.standby-suggestion');
  const total = () => dialog().locator('.standby-totals__sum dd').innerText();
  const submitButton = () => page.getByRole('button', { name: 'Enviar relatório', exact: true });
  const button = name => dialog().getByRole('button', { name, exact: true });
  const submitted = () => page.waitForURL(url => !url.pathname.includes('/relatorio/novo'));
  const fitsViewport = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  // Colaborador: aviso logo abaixo da anotação, cancelar, dispensar. A dispensa não esconde a sugestão do revisor.
  await page.setViewportSize({ width: 1365, height: 1000 });
  await newForm();
  const original = 'Equipe parada das 08:00 às 10:00 aguardando liberação.';
  await page.locator('#rdo-description').fill(original);
  await notice().waitFor();
  assert((await notice().innerText()).includes('Parada: 2h'), 'A sugestão durante a digitação deve calcular duas horas');
  const field = await page.locator('#rdo-description').boundingBox();
  const box = await notice().boundingBox();
  assert(box.y >= field.y + field.height && box.y - field.y - field.height < 120, 'O aviso fica logo abaixo da anotação');
  await submitButton().click();
  await dialog().waitFor();
  assert(requests.filter(item => item.path === '/api/rdo/reports').length === 0, 'O diálogo deve preceder o envio');
  await button('Fechar').click();
  assert(await page.locator('#rdo-description').inputValue() === original, 'Cancelar mantém o texto original');
  await submitButton().click();
  await button('Não foi pausa').click();
  await submitted();
  assert(savedReport.specialConditions.standby === false, 'Dispensar não deve preencher o standby');
  assert(!savedReport.specialConditions.standbySuggestionReview, 'A dispensa do colaborador não vale como revisão');

  // Revisor: reencontra a sugestão, corrige o horário e aprova.
  role = 'MANAGER';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/rdo/gestor/relatorio/standby-report`);
  await page.locator('.standby-balloon').getByRole('button', { name: 'Ver', exact: true }).click();
  await notice().getByRole('button', { name: 'Conferir', exact: true }).click();
  await button('Corrigir').click();
  await dialog().getByLabel('Fim', { exact: true }).fill('09:45');
  assert(await total() === '1h45', 'Corrigir o horário refaz o total');
  assert(await fitsViewport(), 'O diálogo deve caber no celular');
  await page.screenshot({ path: 'output/playwright/standby-dialog-mobile.png' });
  await button('Confirmar').click();
  await notice().waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1365, height: 1000 });
  await page.getByRole('button', { name: 'Salvar e Aprovar', exact: true }).click();
  await page.waitForURL(url => !url.pathname.includes('/relatorio/standby-report'));
  assert(savedReport.specialConditions.standbyDetails.total === '01:45', 'O horário corrigido deve chegar ao servidor');
  assert(savedReport.specialConditions.standbyDetails.motivo === original, 'O motivo é o texto do colaborador');
  assert(savedReport.dailyDescription === original, 'Confirmar não deve alterar a anotação original');
  assert(requests.some(item => item.path.endsWith('/status') && item.body.status === 'APPROVED'), 'O fluxo deve concluir a aprovação');

  // Observação de serviço também gera a sugestão; o "não" do revisor fica gravado e não volta a perguntar.
  savedReport = { ...structuredClone(emptyReport), services: [{ id: 'svc-1', serviceType: 'mecanica', system: 'Sistema',
    startTime: '10:00', endTime: '17:00', finalized: false,
    extraData: { equipmentId: 'EQ-1', 'Equipamento(s)': 'EQ-1', material: 'Aço', etapas: ['Preparação'], Observações: 'Parados das 08:00 às 10:00 por falta de energia.' } }] };
  await page.goto(`${origin}/rdo/gestor/relatorio/standby-report`);
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await button('Não foi pausa').click();
  await page.getByText('Relatório atualizado.', { exact: true }).waitFor();
  assert(savedReport.specialConditions.standby === false, 'Dispensar e salvar deve preservar o standby desmarcado');
  await page.goto(`${origin}/rdo/gestor/relatorio/standby-report`);
  await page.locator('#rdo-description').waitFor();
  await page.waitForTimeout(500);
  assert(await notice().count() === 0, 'A resposta do revisor vale ao reabrir');

  // Sem horário: o envio segue em silêncio, e o revisor informa início e fim no próprio formulário.
  role = 'COLLABORATOR';
  await newForm();
  await page.locator('#rdo-description').fill('Equipe parada aguardando material.');
  await notice().getByLabel('Início da parada', { exact: true }).waitFor();
  await submitButton().click();
  await submitted();
  assert(savedReport.specialConditions.standby === false, 'Pausa sem horário não preenche o standby');
  role = 'MANAGER';
  await page.goto(`${origin}/rdo/gestor/relatorio/standby-report`);
  await notice().getByLabel('Início da parada', { exact: true }).fill('14:00');
  await notice().getByLabel('Fim da parada', { exact: true }).fill('14:45');
  await notice().getByRole('button', { name: 'Usar horário', exact: true }).click();
  assert((await page.locator('.standby-notice').innerText()).includes('Pausa registrada: 45 min'), 'O horário informado registra a pausa sem diálogo');

  // Almoço das 12h às 13h sai sem perguntar; duração escrita não recebe desconto; só almoço não é pausa.
  role = 'COLLABORATOR';
  for (const [text, shown, saved] of [
    ['A equipe ficou parada aguardando serviço entre as 10h e 13h atividade ocorreu normal depois', '2h', '02:00'],
    ['A equipe ficou aguardando por 5h.', '5h', '05:00']
  ]) {
    await newForm();
    await page.locator('#rdo-description').fill(text);
    await submitButton().click();
    await dialog().waitFor();
    assert(await dialog().getByRole('radio').count() === 0, 'O almoço não gera pergunta');
    assert(await total() === shown, `Total esperado: ${shown}`);
    await button('Confirmar e enviar').click();
    await submitted();
    assert(savedReport.specialConditions.standbyDetails.total === saved, `O servidor deve receber ${saved}`);
  }
  await newForm();
  await page.locator('#rdo-description').fill('Equipe parada entre as 12h e 13h.');
  await submitButton().click();
  await submitted();
  assert(savedReport.specialConditions.standby === false, 'Uma parada que é só o almoço não vira standby');

  // Cliente e nossa conta na mesma anotação: cada parte no seu registro, sem dividir à mão.
  await newForm();
  await page.locator('#rdo-description').fill('Parados das 08:00 às 10:00 aguardando PT. Parados das 14:00 às 15:00 por falha na bomba.');
  await submitButton().click();
  await dialog().waitFor();
  assert((await dialog().innerText()).includes('Por nossa conta'), 'Falha na bomba deve sair como nossa conta');
  await page.screenshot({ path: 'output/playwright/standby-dialog-desktop.png' });
  await button('Confirmar e enviar').click();
  await submitted();
  assert(savedReport.specialConditions.standbyDetails.total === '02:00', 'Só a parte do cliente vira standby do RDO');
  assert(savedReport.specialConditions.internalStandbyDetails.total === '01:00', 'A parte nossa fica no registro interno');
  return { passed: true, scenarios: ['live notice', 'cancel', 'collaborator dismissal and reviewer rediscovery', 'balloon', 'fix time and approve',
    'legacy service notes', 'reviewer dismissal persists', 'silent submission without time', 'inline time', 'automatic lunch',
    'explicit 5h unchanged', 'only lunch', 'client and internal pauses'] };
}
