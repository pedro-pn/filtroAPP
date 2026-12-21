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

// Linha da tabela no desktop ou cartão no celular.
function personRow(page: Page, name: string) {
  return page.locator('[data-transport-result]').locator('tr, .fv-mobile-list__items > li').filter({ hasText: name });
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`busca as passagens e escolhe a opção mais barata para cada colaborador (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(PAGE);
    for (const name of [/Ana Exemplo/, /Bruno Modelo/, /Carla Fictícia/]) await page.getByRole('checkbox', { name }).check();
    await expect(page.getByRole('checkbox', { name: /Ana Exemplo/ })).toHaveAccessibleName(/R\$\s92,40\/h/);
    await searchTrip(page);
    await expect(page.getByText('Cidade Alfa/SC → Cidade Beta/RJ')).toBeVisible();

    // Ônibus: 289,90 + 19h30 × valor-hora. Avião: 812,40 + 7h23 × valor-hora. Quem custa mais por hora vai de avião;
    // para a Carla o ônibus ainda compensa.
    const summary = page.locator('.transport-result__summary');
    await expect(summary).toContainText('R$ 3.717,79');
    await expect(summary).toContainText('2 de avião · 1 de ônibus');
    await expect(summary).toContainText('R$ 2.113,46 a menos do que mandar todos de ônibus (Expresso Modelo)');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('Avião');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 1.494,62');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('Ônibus: R$ 2.091,70 (+R$ 597,08)');
    await expect(personRow(page, 'Ana Exemplo')).toContainText('R$ 682,22'); // horas em viagem: só para o gestor
    await expect(personRow(page, 'Bruno Modelo')).toContainText('R$ 1.268,32');
    await expect(personRow(page, 'Carla Fictícia')).toContainText('Viação Exemplo');
    await expect(personRow(page, 'Carla Fictícia')).toContainText('R$ 954,85');
    await expect(personRow(page, 'Carla Fictícia')).toContainText('Avião: R$ 1.064,17 (+R$ 109,32)');

    const bus = page.locator('[data-transport-mode="BUS"]');
    const plane = page.locator('[data-transport-mode="PLANE"]');
    await expect(plane.getByText('Melhor para 2 colaboradores').first()).toBeVisible();
    await expect(bus.getByText('Melhor para 1 colaborador').first()).toBeVisible();
    await expect(plane.getByRole('link', { name: /passagens\.example/ })).toHaveAttribute('href', 'https://passagens.example/alfa-beta');
    // Viagem em dois trechos: cada um com preço e fonte.
    await expect(bus.getByRole('list', { name: 'Trechos' })).toContainText('Cidade Alfa → Cidade Polo · Viação Um');
    await expect(bus.getByRole('link', { name: /horarios\.example/ })).toHaveAttribute('href', 'https://horarios.example/alfa-polo');

    // Selecionar mostra os valores da opção; o ajuste vale só para ela e recalcula para todos.
    await bus.getByRole('radio', { name: /Expresso Modelo/ }).check();
    await expect(bus.getByLabel('Passagem por pessoa')).toHaveValue('249,50');
    await bus.getByRole('radio', { name: /Viação Exemplo/ }).check();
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
  await expect(plane.getByRole('link', { name: /voos\.example/ })).toBeVisible();
  // A opção de outro site entra na conta como qualquer outra.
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
  await expect(plane.getByText('Nenhuma passagem com preço e duração confirmados na Decolar nem em outros sites. Preencha os valores abaixo.')).toBeVisible();
  await expect(plane.getByLabel('Passagem por pessoa')).toHaveValue('');
});

test('conta sem permissão de valor-hora vê o custo e a melhor opção de cada um, sem o valor-hora nem o custo das horas', async ({ page }) => {
  await page.goto(`${PAGE}?comum=1`);
  await page.getByRole('checkbox', { name: /Ana Exemplo/ }).check();
  await expect(page.getByRole('checkbox', { name: /Ana Exemplo/ })).not.toHaveAccessibleName(/\/h/);
  await searchTrip(page);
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
  await bus.getByLabel('Passagem por pessoa').fill('250');
  await bus.getByLabel('Tempo de viagem').fill('18:30');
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
