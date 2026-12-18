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

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`busca as passagens e mostra que o avião sai mais barato pelas horas (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(PAGE);
    await page.getByRole('checkbox', { name: /Ana Exemplo/ }).check();
    await page.getByRole('checkbox', { name: /Bruno Modelo/ }).check();
    await searchTrip(page);
    await expect(page.getByText('Cidade Alfa/SC → Cidade Beta/RJ')).toBeVisible();

    // Ônibus: 289,90 + 19h30 × valor-hora. Avião: 812,40 + 7h23 × valor-hora.
    const bus = page.locator('[data-transport-mode="BUS"]');
    const plane = page.locator('[data-transport-mode="PLANE"]');
    await expect(bus.locator('.transport-mode__sum')).toContainText('R$ 3.585,73');
    await expect(plane.locator('.transport-mode__sum')).toContainText('R$ 2.762,94');
    await expect(plane.getByText('Menor custo total')).toBeVisible();
    await expect(page.locator('[data-transport-verdict]')).toContainText('De avião a equipe gasta R$ 822,79 a menos.');
    await expect(plane.getByRole('link', { name: /passagens\.example/ })).toHaveAttribute('href', 'https://passagens.example/alfa-beta');

    // A tarifa menor (26h) não é a escolhida; trocar a opção e ajustar um valor recalcula na hora.
    await expect(bus.getByRole('radio', { name: /Viação Exemplo/ })).toBeChecked();
    await bus.getByRole('radio', { name: /Expresso Modelo/ }).check();
    await expect(bus.getByLabel('Passagem por pessoa')).toHaveValue('249,50');
    await plane.getByLabel('Passagem por pessoa').fill('5.000,00');
    await expect(bus.getByText('Menor custo total')).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    // O placeId escolhido vai junto, e uma simulação faz uma busca por modal.
    const requests = await page.evaluate(() => (window as unknown as { requests: Array<{ path: string; body: { mode: string; origin: { placeId: string } } }> }).requests);
    const searches = requests.filter(item => item.path === '/passagens');
    expect(searches.map(item => item.body.mode).sort()).toEqual(['BUS', 'PLANE']);
    expect(searches[0].body.origin.placeId).toBe('p-alfa');
  });
}

test('campos obrigatórios, colaborador sem valor-hora e traslado não calculado são avisados', async ({ page }) => {
  await page.goto(`${PAGE}?semRotaAviao=1`);
  await page.getByRole('button', { name: 'Buscar passagens' }).click();
  await expect(page.getByText('Informe o endereço.')).toHaveCount(2);
  await expect(page.getByText('Informe a data da viagem.')).toBeVisible();

  await page.getByRole('checkbox', { name: /Ana Exemplo/ }).check();
  await page.getByRole('checkbox', { name: /Davi Teste/ }).check();
  await searchTrip(page);
  await expect(page.getByText('Comparação incompleta')).toBeVisible();
  await expect(page.locator('[data-transport-verdict]')).toHaveCount(0);
  const plane = page.locator('[data-transport-mode="PLANE"]');
  await expect(plane.getByText('Não calculado. Informe o tempo.')).toBeVisible();
  await plane.getByLabel('Tempo de traslados').fill('abc');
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
  await expect(page.locator('[data-transport-verdict]')).toContainText('De ônibus a equipe gasta');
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
    if (url.pathname.endsWith('/simulador-transporte/colaboradores')) return json([{ id: 'c1', name: 'Ana Exemplo', role: 'Supervisor', hourlyCost: 92.4 }]);
    if (url.pathname.startsWith('/api/notifications')) return json({ items: [], criticalItems: [], unreadCount: 0, snapshotAt: new Date().toISOString(), nextCursor: null });
    if (url.pathname.endsWith('/conferencia-alocacao/pendencias/contagem')) return json({ openWeeks: [], absenceAlertsOpen: 0 });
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
