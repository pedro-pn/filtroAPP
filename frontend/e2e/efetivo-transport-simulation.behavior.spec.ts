import { expect, test, type Page } from '@playwright/test';

const PAGE = '/test/browser/transport-simulation.html';

function inDays(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function searchTrip(page: Page) {
  await page.getByRole('combobox', { name: 'Origem' }).fill('amostras');
  await page.getByRole('option', { name: /Rua das Amostras/ }).click();
  await page.getByRole('combobox', { name: 'Destino' }).fill('usina');
  await page.getByRole('option', { name: /Usina Beta/ }).click();
  await page.getByLabel('Data da viagem').fill(inDays(20));
  await page.getByRole('button', { name: 'Buscar passagens' }).click();
}

// O preço é o que a pessoa viu no site de compra; o tempo já vem estimado e só é digitado para trocar.
async function fillTicket(page: Page, mode: 'BUS' | 'PLANE', fare: string, travel?: string) {
  const card = page.locator(`[data-transport-mode="${mode}"]`);
  await card.getByLabel('Passagem por pessoa').fill(fare);
  if (travel) await card.getByLabel('Tempo de viagem').fill(travel);
}

// Linha da tabela no desktop ou cartão no celular.
function personRow(page: Page, name: string) {
  return page.locator('[data-transport-result]').locator('tr, .fv-mobile-list__items > li').filter({ hasText: name });
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`preço digitado de cada trajeto define a opção mais barata para cada colaborador (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(PAGE);
    for (const name of [/Ana Exemplo/, /Bruno Modelo/, /Carla Fictícia/]) await page.getByRole('checkbox', { name }).check();
    await expect(page.getByRole('checkbox', { name: /Ana Exemplo/ })).toHaveAccessibleName(/R\$\s92,40\/h/);
    await searchTrip(page);
    await expect(page.getByText('Cidade Alfa/SC → Cidade Beta/RJ')).toBeVisible();

    const bus = page.locator('[data-transport-mode="BUS"]');
    const plane = page.locator('[data-transport-mode="PLANE"]');
    const result = page.locator('[data-transport-result]');
    // Nenhum preço vem da busca, e sem preço ninguém tem custo.
    await expect(bus.getByText('Falta preço', { exact: true })).toHaveCount(2);
    await expect(bus.getByLabel('Passagem por pessoa')).toHaveValue('');
    // O tempo vem estimado, e a tela diz de onde.
    await expect(bus.getByLabel('Tempo de viagem')).toHaveValue('18h30');
    await expect(bus.getByText('cerca de 18h30')).toBeVisible();
    await expect(bus.getByText(/Estimado pelas linhas de ônibus no Google Maps/)).toBeVisible();
    await expect(plane.getByLabel('Tempo de viagem')).toHaveValue('2h10');
    await expect(plane.getByText(/Estimado pelos voos diretos registrados na ANAC/)).toBeVisible();
    await expect(result.getByText('Preencha o preço e o tempo de viagem de ao menos uma opção para calcular.')).toBeVisible();
    await expect(page.locator('.transport-result__summary')).toHaveCount(0);

    // O link abre o site onde a empresa compra, na data da viagem e com a equipe.
    const date = inDays(20);
    const [year, month, day] = date.split('-');
    await expect(plane.getByRole('link', { name: /Ver preço na Livelo/ })).toHaveAttribute('href', `https://livelo.viagens.decolar.com/shop/flights/results/oneway/AAA/GGG/${date}/3/0/0`);
    await expect(plane.getByText('Preço final na Livelo, com taxas, dividido por 3 passageiros.')).toBeVisible();
    await expect(bus.getByRole('link', { name: /Ver preço na ClickBus/ }).first()).toHaveAttribute('href', `https://www.clickbus.com.br/onibus/cidade-alfa-sc/cidade-beta-rj?departureDate=${date}`);
    await expect(bus.getByRole('link', { name: /Ver preço na Quero Passagem/ }).first()).toHaveAttribute('href', `https://queropassagem.com.br/onibus/cidade-alfa-sc-para-cidade-beta-rj?ida=${day}-${month}-${year}`);
    // Viagem em dois trechos: cada um com o próprio link.
    const legs = bus.getByRole('list', { name: 'Trechos' }).getByRole('listitem');
    await expect(legs).toHaveCount(2);
    await expect(legs.nth(1).getByRole('link', { name: /Ver preço na ClickBus/ })).toHaveAttribute('href', `https://www.clickbus.com.br/onibus/cidade-polo-pr/cidade-beta-rj?departureDate=${date}`);

    await fillTicket(page, 'BUS', '289,90');
    await expect(result.getByText('Comparação só com 1 de 3 opções: as outras estão sem preço ou tempo de viagem.')).toBeVisible();
    await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 2.091,70');
    await expect(page.getByText(/Melhor para/)).toHaveCount(0);
    await fillTicket(page, 'PLANE', '812,40');
    // Ônibus: 289,90 + 19h30 × valor-hora. Avião: 812,40 + 7h23 × valor-hora. Quem custa mais por hora vai de avião;
    // para a Carla o ônibus ainda compensa.
    const summary = page.locator('.transport-result__summary');
    await expect(summary).toContainText('R$ 3.717,79');
    await expect(summary).toContainText('2 de avião · 1 de ônibus');
    await expect(summary).toContainText('R$ 822,79 a menos do que mandar todos de ônibus (Cidade Alfa → Cidade Beta)');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('Avião');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('Cidade Alfa (AAA) → Cidade Gama (GGG)');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 1.494,62');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('Ônibus: R$ 2.091,70 (+R$ 597,08)');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 682,22'); // horas em viagem: só para o gestor
    await expect(personRow(page, 'Bruno Modelo')).toContainText('R$ 1.268,32');
    await expect(personRow(page, 'Carla Fictícia')).toContainText('R$ 954,85');
    await expect(personRow(page, 'Carla Fictícia')).toContainText('Avião: R$ 1.064,17 (+R$ 109,32)');
    await expect(plane.getByText('Melhor para 2 colaboradores').first()).toBeVisible();
    await expect(bus.getByText('Melhor para 1 colaborador').first()).toBeVisible();

    // Os valores são de cada trajeto: o segundo começa sem preço, e o ajuste recalcula para todos.
    await bus.getByRole('radio', { name: /2 trechos/ }).check();
    await expect(bus.getByLabel('Passagem por pessoa')).toHaveValue('');
    await expect(bus.getByText('Estimado pelo tempo de carro mais 40%. Confira no site. Inclui 1h em cada troca de bilhete.')).toBeVisible();
    await fillTicket(page, 'BUS', '310', '22h15');
    // Trocado pela pessoa, deixa de ser estimativa.
    await expect(bus.getByRole('radio', { name: /2 trechos · 22h15/ })).toBeChecked();
    await expect(bus.getByText(/Estimado/)).toHaveCount(0);
    await expect(result.getByText(/Comparação só com/)).toHaveCount(0);
    await bus.getByRole('radio', { name: /cerca de|18h30/ }).first().check();
    await expect(bus.getByLabel('Passagem por pessoa')).toHaveValue('289,90');
    await plane.getByLabel('Passagem por pessoa').fill('5.000,00');
    await expect(bus.getByText('Melhor para toda a equipe')).toBeVisible();
    await expect(summary).toContainText('3 de ônibus');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    // O placeId escolhido vai junto, e uma simulação faz uma busca por modal.
    const searches = await ticketSearches(page);
    expect(searches.map(item => `${item.mode}:${item.scope}`).sort()).toEqual(['BUS:PURCHASE_SITES', 'PLANE:PURCHASE_SITES']);
    expect(searches[0].origin.placeId).toBe('p-alfa');
  });
}

async function ticketSearches(page: Page) {
  const requests = await page.evaluate(() => (window as unknown as { requests: Array<{ path: string; body: { mode: string; scope: string; origin: { placeId: string } } }> }).requests);
  return requests.filter(item => item.path === '/passagens').map(item => item.body);
}

test('sem opção na Decolar, pesquisa em outros sites e avisa que a compra é na Decolar', async ({ page }) => {
  await page.goto(`${PAGE}?semDecolar=1`);
  await page.getByRole('checkbox', { name: /Ana Exemplo/ }).check();
  await searchTrip(page);
  const plane = page.locator('[data-transport-mode="PLANE"]');
  await expect(plane.getByText('Não encontrada na Decolar')).toBeVisible();
  await expect(plane.getByText(/a compra é feita na Decolar/)).toBeVisible();
  await expect(plane.getByText('Outro site', { exact: true })).toBeVisible();
  // O link de compra continua sendo o da Livelo; o outro site aparece só como origem do trajeto.
  await expect(plane.getByRole('link', { name: /Ver preço na Livelo/ })).toBeVisible();
  await expect(plane.getByRole('link', { name: /Trajeto visto em voos\.example/ })).toHaveAttribute('href', 'https://voos.example/alfa-gama');
  await fillTicket(page, 'PLANE', '812,40', '2h10');
  await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 1.494,62');
  // O ônibus achou nos sites de compra: nem aviso nem segunda busca.
  await expect(page.locator('[data-transport-mode="BUS"]').getByText('Outro site', { exact: true })).toHaveCount(0);
  expect((await ticketSearches(page)).map(item => `${item.mode}:${item.scope}`).sort())
    .toEqual(['BUS:PURCHASE_SITES', 'PLANE:OTHER_SITES', 'PLANE:PURCHASE_SITES']);
});

test('sem opção na Decolar nem em outros sites, os valores ficam para preencher', async ({ page }) => {
  await page.goto(`${PAGE}?semAviao=1`);
  await searchTrip(page);
  const plane = page.locator('[data-transport-mode="PLANE"]');
  await expect(plane.getByText('Nenhum trajeto encontrado na Decolar nem em outros sites. Se houver passagem, preencha os valores abaixo.')).toBeVisible();
  await expect(plane.getByLabel('Passagem por pessoa')).toHaveValue('');
});

test('conta sem permissão de valor-hora vê o custo e a melhor opção de cada um, sem o valor-hora nem o custo das horas', async ({ page }) => {
  await page.goto(`${PAGE}?comum=1`);
  await page.getByRole('checkbox', { name: /Ana Exemplo/ }).check();
  await expect(page.getByRole('checkbox', { name: /Ana Exemplo/ })).not.toHaveAccessibleName(/\/h/);
  await searchTrip(page);
  await fillTicket(page, 'PLANE', '812,40', '2h10');
  await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 1.494,62');
  const result = page.locator('[data-transport-result]');
  await expect(result.getByRole('columnheader', { name: 'Valor/hora' })).toHaveCount(0);
  await expect(result.getByRole('columnheader', { name: 'Horas em viagem' })).toHaveCount(0);
  await expect(result).not.toContainText('R$ 682,22');
  await expect(result).not.toContainText('92,40');
});

test('campos obrigatórios, colaborador sem valor-hora e traslado não calculado são avisados', async ({ page }) => {
  await page.goto(`${PAGE}?semRotaAviao=1`);
  await page.getByRole('button', { name: 'Buscar passagens' }).click();
  await expect(page.getByText('Informe o endereço.')).toHaveCount(2);
  await expect(page.getByText('Informe a data da viagem.')).toBeVisible();

  await page.getByRole('checkbox', { name: /Ana Exemplo/ }).check();
  await page.getByRole('checkbox', { name: /Davi Teste/ }).check();
  await searchTrip(page);
  await expect(page.getByText('Comparação incompleta')).toBeVisible();
  await fillTicket(page, 'BUS', '289,90', '18h30');
  await expect(personRow(page, 'Davi Teste')).toContainText('Sem custo do cargo');
  await expect(page.locator('.transport-result__summary')).toContainText('Incompleto');
  const plane = page.locator('[data-transport-mode="PLANE"]');
  await expect(plane.getByText('Não calculado. Informe o tempo.')).toBeVisible();
  await plane.getByLabel('Tempo de traslado').fill('abc');
  await expect(plane.getByText('Use horas e minutos, como 18h30.')).toBeVisible();
});

test('falha na busca de um modal não impede comparar com valores digitados', async ({ page }) => {
  await page.goto(`${PAGE}?falhaOnibus=1`);
  await page.getByRole('checkbox', { name: /Carla Fictícia/ }).check();
  await searchTrip(page);
  const bus = page.locator('[data-transport-mode="BUS"]');
  await expect(bus.getByText(/busca de passagens demorou/)).toBeVisible();
  await fillTicket(page, 'BUS', '250', '18:30');
  await fillTicket(page, 'PLANE', '812,40', '2h10');
  // 250 + 19h × 34,10 = 897,90, contra 1.064,17 de avião.
  await expect(personRow(page, 'Carla Fictícia')).toContainText('Passagem informada à mão');
  await expect(personRow(page, 'Carla Fictícia')).toContainText('R$ 897,90');
});

test('sem mapa no servidor a comparação funciona só com valores digitados', async ({ page }) => {
  await page.goto(`${PAGE}?desligado=1`);
  await expect(page.getByText(/busca de endereços e passagens está desligada/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Buscar passagens' })).toHaveCount(0);
});

// Aplicativo inteiro com a API simulada: menu, URL, permissão e guia de novidade.
async function openApp(page: Page, moduleRoles: string[], path: string, { seen = false, efetivoExtraPermissions = ['TRANSPORT_SIMULATION'] } = {}) {
  const calls: string[] = [];
  // Dentro da janela de novidade (17 a 27/12/2026).
  await page.clock.setFixedTime(new Date('2026-12-18T15:00:00.000Z'));
  await page.addInitScript(alreadySeen => {
    localStorage.setItem('filtrovali-react-token', 'synthetic-transport-token');
    // O tutorial geral do Efetivo tem prioridade no primeiro acesso; aqui ele já foi visto.
    localStorage.setItem('filtrovali:efetivo-tutorial-done:v2:u-transporte', '1');
    if (alreadySeen) localStorage.setItem('filtrovali:transport-simulation-novelty:v1:u-transporte', '1');
  }, seen);
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    calls.push(url.pathname);
    const json = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/me') {
      return json({ user: { id: 'u-transporte', username: 'transporte', name: 'Conta Exemplo', email: 'conta@example.com', role: 'COLLABORATOR', accountType: 'INTERNAL', moduleRoles, efetivoExtraPermissions, reportEmissionPermissions: [], isActive: true } });
    }
    if (url.pathname.endsWith('/simulador-transporte/config')) return json({ maps: true, tickets: true });
    if (url.pathname.endsWith('/simulador-transporte/colaboradores')) return json([{ id: 'c1', name: 'Ana Exemplo', role: 'Supervisor', hasRate: true }]);
    if (url.pathname.startsWith('/api/notifications')) return json({ items: [], criticalItems: [], unreadCount: 0, snapshotAt: new Date().toISOString(), nextCursor: null });
    if (url.pathname.endsWith('/conferencia-alocacao/pendencias/contagem')) return json({ openWeeks: [], absenceAlertsOpen: 0 });
    // A semana da Conferência não importa aqui: erro controlado em vez de uma lista vazia, que derruba o quadro.
    if (url.pathname.includes('/conferencia-alocacao/semanas/')) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Indisponível no teste.' }) });
    return json([]);
  });
  await page.goto(path);
  return calls;
}

test('a seção aparece no menu para quem tem a permissão e abre pela URL', async ({ page }) => {
  await openApp(page, ['efetivo:viewer'], '/efetivo?section=transporte', { seen: true });
  await expect(page.getByRole('heading', { name: 'Simulador de transporte' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Ana Exemplo/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Simulador de transporte' }).or(page.getByRole('button', { name: 'Simulador de transporte' })).first()).toBeVisible();
  await page.waitForTimeout(2_000);
  await expect(page.locator('.driver-popover')).toHaveCount(0);
});

test('sem a permissão, nem o gestor do Efetivo encontra a seção ou chama a API dela', async ({ page }) => {
  const calls = await openApp(page, ['efetivo:manager', 'acompanhamento:manager'], '/efetivo?section=colaboradores', { efetivoExtraPermissions: [] });
  await expect(page.getByRole('heading', { name: 'Colaboradores', exact: true })).toBeVisible();
  await expect(page.getByText('Simulador de transporte')).toHaveCount(0);
  await page.goto('/efetivo?section=transporte');
  await expect.poll(() => calls.filter(path => path === '/api/auth/me').length).toBeGreaterThan(1);
  await page.waitForTimeout(2_000);
  await expect(page.locator('[data-transport-trip]')).toHaveCount(0);
  expect(calls.filter(path => path.includes('simulador-transporte'))).toEqual([]);
});

test('o guia de novidade apresenta a seção uma única vez', async ({ page }) => {
  await openApp(page, ['efetivo:viewer'], '/efetivo?section=transporte');
  const guide = page.locator('.driver-popover');
  await expect(guide).toContainText('Simulador de transporte');
  await guide.getByRole('button', { name: 'Conhecer' }).click();
  for (const title of ['Origem, destino e data', 'Equipe']) {
    await expect(guide).toContainText(title);
    await guide.getByRole('button', { name: 'Próximo' }).click();
  }
  await expect(guide).toContainText('Ônibus e avião');
  await guide.getByRole('button', { name: 'Entendi' }).click();
  await expect(guide).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('filtrovali:transport-simulation-novelty:v1:u-transporte'))).toBe('1');
});

test('quem só confere alocação continua abrindo na Conferência e vê o simulador no menu', async ({ page }) => {
  await openApp(page, ['efetivo:allocation-review'], '/efetivo', { seen: true });
  await expect(page.getByRole('heading', { name: 'Conferência', exact: true })).toBeVisible();
  await page.goto('/efetivo?section=transporte');
  await expect(page.getByRole('heading', { name: 'Simulador de transporte' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Ana Exemplo/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Áreas de Efetivo Operacional' }).getByRole('link')).toHaveText(['Conferência', 'Simulador de transporte']);
});

// Gestão de contas: a permissão aparece quando a conta tem algum papel do Efetivo.
test('a permissão do simulador é marcada na conta junto com o acesso ao Efetivo', async ({ page }) => {
  const admin = { id: 'u-admin', username: 'admin', name: 'Admin Exemplo', email: 'admin@example.com', role: 'MANAGER', accountType: 'ADMIN', moduleRoles: ['rdo:manager'], reportEmissionPermissions: [], isActive: true };
  const account = { id: 'u-conta', username: 'conta', name: 'Conta Exemplo', email: null, role: 'COLLABORATOR', accountType: 'INTERNAL', moduleRoles: ['rdo:collaborator'], reportEmissionPermissions: [], efetivoExtraPermissions: [], isActive: true };
  await page.addInitScript(() => {
    localStorage.setItem('filtrovali-react-token', 'synthetic-transport-admin-token');
    localStorage.setItem('filtrovali:hub-first-login-tutorial:u-admin', '1');
  });
  const saved: Array<{ moduleRoles: string[]; efetivoExtraPermissions: string[] }> = [];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/auth/me') return route.fulfill({ json: { user: admin } });
    if (path === '/api/notifications') return route.fulfill({ json: { items: [], criticalItems: [], unreadCount: 0, nextCursor: null, snapshotAt: new Date().toISOString() } });
    if (path === '/api/admin/accounts') return route.fulfill({ json: [account] });
    if (path === `/api/admin/accounts/${account.id}` && route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      saved.push(body);
      return route.fulfill({ json: { ...account, ...body } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/admin/accounts');
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  const permission = page.getByRole('checkbox', { name: /^Simulador de transporte/ });
  await expect(permission).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Efetivo Operacional - Visualizador' }).check();
  await expect(permission).not.toBeChecked();
  await permission.check();
  await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0].moduleRoles).toContain('efetivo:viewer');
  expect(saved[0].efetivoExtraPermissions).toEqual(['TRANSPORT_SIMULATION']);
  // Tirar o acesso ao Efetivo esconde e desmarca a permissão.
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Efetivo Operacional - Visualizador' }).uncheck();
  await expect(permission).toHaveCount(0);
});

test('sem estimativa, o tempo de viagem fica para digitar', async ({ page }) => {
  await page.goto(`${PAGE}?semEstimativa=1`);
  await page.getByRole('checkbox', { name: /Ana Exemplo/ }).check();
  await searchTrip(page);
  const plane = page.locator('[data-transport-mode="PLANE"]');
  await expect(plane.getByText('Falta preço e tempo')).toBeVisible();
  await expect(plane.getByLabel('Tempo de viagem')).toHaveValue('');
  await fillTicket(page, 'PLANE', '812,40');
  await expect(plane.getByText('Falta tempo', { exact: true })).toBeVisible();
  await expect(page.locator('.transport-result__summary')).toHaveCount(0);
  await fillTicket(page, 'PLANE', '812,40', '2h10');
  await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 1.494,62');
});

test('trocar a data descarta os preços digitados, que eram da data anterior', async ({ page }) => {
  await page.goto(PAGE);
  await searchTrip(page);
  const plane = page.locator('[data-transport-mode="PLANE"]');
  await expect(plane.getByRole('link', { name: /Ver preço na Livelo/ })).toHaveAttribute('href', new RegExp(`/${inDays(20)}/1/0/0$`));
  await fillTicket(page, 'PLANE', '812,40', '2h10');
  await page.getByLabel('Data da viagem').fill(inDays(400));
  await page.getByRole('button', { name: 'Buscar passagens' }).click();
  await expect(page.getByText('As empresas ainda não vendem passagens para essa data.')).toBeVisible();
  await page.getByLabel('Data da viagem').fill(inDays(30));
  await page.getByRole('button', { name: 'Buscar passagens' }).click();
  await expect(plane.getByRole('link', { name: /Ver preço na Livelo/ })).toHaveAttribute('href', new RegExp(`/${inDays(30)}/1/0/0$`));
  await expect(plane.getByLabel('Passagem por pessoa')).toHaveValue('');
  // O trajeto é o mesmo: não gasta outra busca.
  expect(await ticketSearches(page)).toHaveLength(2);
});
