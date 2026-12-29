import { expect, test } from '@playwright/test';

import { WEEK, expectNoHorizontalOverflow, mockApi, weekResponse } from './support/allocationReview';

// Conferência semanal de alocação (feature 037). API simulada: nenhuma chamada sai do navegador.

test('quem só confere alocação abre direto a Conferência e não chama APIs do resto do Efetivo', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-03T15:00:00.000Z'));
  await page.setViewportSize({ width: 1366, height: 900 });
  const { unexpected } = await mockApi(page, ['efetivo:allocation-review']);
  await page.goto('/efetivo');
  await expect(page.getByRole('heading', { name: 'Conferência', exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Alocação da semana por colaborador' })).toBeVisible();
  await expect(page.locator('.allocation-review-week__label')).toContainText('26/10 a 01/11/2026');
  await expect(page.getByRole('button', { name: 'Ver tutorial' })).toHaveCount(0);
  expect(unexpected.filter(item => item.includes('/efetivo') || item.includes('/workforce'))).toEqual([]);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: '../output/playwright/allocation-review/desktop-grid.png', fullPage: true });
});

test('corrigir um dia divergente envia a versão atual e a escolha', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { writes } = await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await page.getByRole('button', { name: /Bruno Cavalcanti, 28\/10: .*pendente/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Bruno Cavalcanti' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('As fontes não batem')).toBeVisible();
  await expect(dialog.getByText('etiqueta “5484”')).toBeVisible();
  await page.screenshot({ path: '../output/playwright/allocation-review/desktop-panel.png' });
  await dialog.getByRole('radio', { name: /5484 · Missão 5484/ }).check();
  await dialog.getByText('Qui 29/10').click();
  await dialog.getByRole('button', { name: 'Confirmar escolha' }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ method: 'PUT', path: `/api/efetivo/conferencia-alocacao/semanas/${WEEK}/dias`, version: '2' });
  expect((writes[0].body as { items: unknown[] }).items).toEqual([
    { collaboratorId: 'c-bruno', date: '2026-10-28', kind: 'PROJECT', projectIds: ['p5484'], note: null },
    { collaboratorId: 'c-bruno', date: '2026-10-29', kind: 'PROJECT', projectIds: ['p5484'], note: null }
  ]);
});

test('"Outro projeto" sem projeto marca o campo em vermelho', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { writes } = await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await page.getByRole('button', { name: /Caio Menezes, 29\/10: Sem informação/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Caio Menezes' });
  await dialog.getByRole('radio', { name: 'Outro projeto…', exact: true }).check();
  await dialog.getByRole('button', { name: 'Confirmar escolha' }).click();
  await expect(dialog.locator('.field-invalid')).toBeVisible();
  await expect(dialog.getByText('Escolha o projeto.')).toBeVisible();
  expect(writes).toEqual([]);
});

test('Falta avisa de ponto normal ou extra e permite salvar e repetir a escolha', async ({ page }) => {
  const { writes } = await mockApi(page, ['efetivo:allocation-review']);
  const response = weekResponse();
  response.rows[0].days[1].sources.ponto.normalHours = 0;
  response.rows[0].days[1].sources.ponto.he70Hours = 1;
  await page.route(`**/api/efetivo/conferencia-alocacao/semanas/${WEEK}`, route => route.fulfill({ json: response }));
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await page.getByRole('button', { name: /Ana Teixeira, 26\/10/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Ana Teixeira' });
  await dialog.getByRole('radio', { name: 'Falta', exact: true }).check();
  const warning = dialog.locator('#allocation-review-falta-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('26/10');
  await dialog.getByText('Ter 27/10', { exact: true }).click();
  await expect(warning).toContainText('26/10, 27/10');
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect((writes[0].body as { items: unknown[] }).items).toEqual([
    { collaboratorId: 'c-ana', date: '2026-10-26', kind: 'FALTA', projectIds: [], note: null },
    { collaboratorId: 'c-ana', date: '2026-10-27', kind: 'FALTA', projectIds: [], note: null }
  ]);
});

test('Falta sem horas de ponto não exibe aviso, mesmo com etiqueta', async ({ page }) => {
  await mockApi(page, ['efetivo:allocation-review']);
  const response = weekResponse();
  const ponto = response.rows[0].days[0].sources.ponto;
  ponto.normalHours = 0; ponto.he70Hours = 0; ponto.he100Hours = 0;
  ponto.tags = ['Falta injustificada'];
  await page.route(`**/api/efetivo/conferencia-alocacao/semanas/${WEEK}`, route => route.fulfill({ json: response }));
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await page.getByRole('button', { name: /Ana Teixeira, 26\/10/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Ana Teixeira' });
  await dialog.getByRole('radio', { name: 'Falta', exact: true }).check();
  await expect(dialog.getByRole('radio', { name: 'Falta', exact: true })).toBeChecked();
  await expect(dialog.locator('#allocation-review-falta-warning')).toHaveCount(0);
});

test('seleção múltipla e conferir linhas sem pendência', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { writes } = await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await page.getByRole('button', { name: /Ana Teixeira, 26\/10/ }).first().click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: /Ana Teixeira, 27\/10/ }).first().click({ modifiers: ['Shift'] });
  await expect(page.getByRole('region', { name: 'Ações para os dias selecionados' })).toContainText('2 dias selecionados');
  await page.getByRole('region', { name: 'Ações para os dias selecionados' }).getByRole('button', { name: 'Sede' }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect((writes[0].body as { items: Array<{ kind: string }> }).items.map(item => item.kind)).toEqual(['SEDE', 'SEDE']);
  await page.getByRole('button', { name: 'Conferir linhas sem pendência (1)' }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({ path: `/api/efetivo/conferencia-alocacao/semanas/${WEEK}/linhas/conferir`, body: { allReady: true } });
});

test('no celular a grade vira cards, sem rolagem horizontal da página', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await expect(page.locator('.allocation-review-card').first()).toBeVisible();
  await expect(page.locator('.allocation-review-table-wrap')).toBeHidden();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: '../output/playwright/allocation-review/mobile-cards.png', fullPage: true });
  await page.getByRole('button', { name: 'Selecionar dias' }).click();
  await page.locator('.allocation-review-card').first().getByRole('button', { name: /26\/10/ }).click();
  await expect(page.getByRole('region', { name: 'Ações para os dias selecionados' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Concluir seleção' }).click();
  await page.locator('.allocation-review-card').nth(1).getByRole('button', { name: /28\/10/ }).click();
  await expect(page.getByRole('dialog', { name: 'Bruno Cavalcanti' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: '../output/playwright/allocation-review/mobile-panel.png' });
});

test('"Por nome" é o padrão e vem antes de "Por projeto"', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  const group = page.getByRole('group', { name: 'Agrupar' }).getByRole('button');
  await expect(group.nth(0)).toHaveText('Por nome');
  await expect(group.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(group.nth(1)).toHaveText('Por projeto');
  await expect(page.locator('.allocation-review-table__group')).toHaveCount(0);
  await group.nth(1).click();
  await expect(page).toHaveURL(/agrupar=proj/);
  await expect(page.locator('.allocation-review-table__group').first()).toBeVisible();
});

test('o cabeçalho dos dias fica fixo ao rolar a tabela para baixo', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  await mockApi(page, ['efetivo:allocation-review'], { weekCopies: 6 });
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  const wrap = page.locator('.allocation-review-table-wrap');
  await wrap.scrollIntoViewIfNeeded();
  const scrolled = await wrap.evaluate(element => { element.scrollTop = element.scrollHeight; return element.scrollTop; });
  expect(scrolled).toBeGreaterThan(0);
  const offset = await page.evaluate(() => {
    const container = document.querySelector('.allocation-review-table-wrap')!.getBoundingClientRect();
    const header = document.querySelector('.allocation-review-table thead th:nth-child(2)')!.getBoundingClientRect();
    return Math.round(header.top - container.top);
  });
  expect(Math.abs(offset)).toBeLessThanOrEqual(2);
  await expect(page.locator('.allocation-review-table thead th').nth(1)).toBeInViewport();
});

test('visão do mês mostra o mês inteiro e abre a semana ao clicar num dia', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await page.getByRole('group', { name: 'Visão' }).getByRole('button', { name: 'Mês' }).click();
  await expect(page).toHaveURL(/visao=mes/);
  const table = page.getByRole('table', { name: 'Alocação do mês por colaborador' });
  await expect(table).toBeVisible();
  await expect(table.locator('thead th')).toHaveCount(33);
  await expect(page.getByRole('list', { name: 'Semanas do mês' }).getByRole('button')).toHaveCount(5);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: '../output/playwright/allocation-review/desktop-month.png', fullPage: true });
  await table.getByRole('button', { name: /Bruno Cavalcanti, 28\/10/ }).click();
  await expect(page).toHaveURL(/semana=2026-10-26/);
  await expect(page).not.toHaveURL(/visao=mes/);
  await expect(page.getByRole('table', { name: 'Alocação da semana por colaborador' })).toBeVisible();
});

test('visão do mês no celular vira calendário por colaborador', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&visao=mes&mes=2026-10`);
  await expect(page.locator('.allocation-review-month-calendar').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: '../output/playwright/allocation-review/mobile-month.png', fullPage: true });
});

test('a grade é uma parada de Tab só e as setas andam entre os dias', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  const table = page.getByRole('table', { name: 'Alocação da semana por colaborador' });
  await expect(table.locator('[data-grid-cell][tabindex="0"]')).toHaveCount(1);
  await table.getByRole('button', { name: /Ana Teixeira, 26\/10/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(table.getByRole('button', { name: /Ana Teixeira, 27\/10/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(table.getByRole('button', { name: /Bruno Cavalcanti, 27\/10/ })).toBeFocused();
  await page.keyboard.press('End');
  await expect(table.getByRole('button', { name: /Bruno Cavalcanti, 01\/11/ })).toBeFocused();
  await expect(table.locator('[data-grid-cell][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Bruno Cavalcanti' })).toBeVisible();
});

test('clicar nas pendências do resumo filtra a grade', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await mockApi(page, ['efetivo:allocation-review']);
  await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
  await page.locator('[data-allocation-review-summary]').getByRole('button', { name: /1 divergência/ }).click();
  await expect(page).toHaveURL(/mostrar=pend/);
  await expect(page.getByRole('table', { name: 'Alocação da semana por colaborador' }).locator('tbody tr')).toHaveCount(2);
  await expect(page.getByText('Para fechar: Faltam 3 colaboradores para conferir.')).toBeVisible();
});

// Feature 043: fonte "Localização" no painel do dia. Endereços e coordenadas fictícios.
function withLocation() {
  const response = weekResponse();
  const day = response.rows[0].days[0] as Record<string, unknown>;
  day.location = {
    state: 'inconclusive',
    reason: 'Ainda não há local cadastrado para comparar com a alocação do dia.',
    unconfirmedSite: false, gpsProjectIds: [], gpsSede: false, sharedCandidates: [], travel: null,
    punches: [
      {
        sequence: 0, time: '07:02', type: '1ª Entrada', source: 'APP',
        city: 'Cidade Exemplo Com Um Nome Bem Comprido Para Testar Quebra - SC',
        address: 'Rua Fictícia Muito Longa Para Testar o Corte do Texto, 1234 - Bairro Inventado, Cidade Exemplo - SC',
        declaredAddress: null, latitude: -23.55052, longitude: -46.63331, accuracyM: 18,
        reliable: true, flags: [], nearest: null
      },
      {
        sequence: 1, time: '12:10', type: '1ª Saída', source: 'WHATSAPP', city: 'Cidade Exemplo - SC', address: null,
        declaredAddress: null, latitude: -23.551, longitude: -46.634, accuracyM: null,
        reliable: false, flags: ['WHATSAPP'], nearest: null
      },
      {
        sequence: 2, time: '13:05', type: '2ª Entrada', source: 'APP', city: null, address: null,
        declaredAddress: 'RUA INVENTADA, 10 - BAIRRO FICTICIO, CIDADE EXEMPLO - SC', latitude: null, longitude: null,
        accuracyM: null, reliable: false, flags: ['NO_FIX', 'DECLARED_ADDRESS'], nearest: null
      }
    ]
  };
  return response;
}

for (const viewport of [{ width: 360, height: 780, name: 'mobile' }, { width: 1366, height: 900, name: 'desktop' }]) {
  test(`043: painel do dia mostra a Localização sem rolagem horizontal (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await mockApi(page, ['efetivo:allocation-review']);
    await page.route(`**/api/efetivo/conferencia-alocacao/semanas/${WEEK}`, route => route.fulfill({ json: withLocation() }));
    await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
    const cell = viewport.width < 640
      ? page.locator('.allocation-review-card').first().getByRole('button', { name: /26\/10/ })
      : page.getByRole('button', { name: /Ana Teixeira, 26\/10/ }).first();
    await cell.click();
    const dialog = page.getByRole('dialog', { name: 'Ana Teixeira' });
    const location = dialog.locator('.allocation-review-location');
    await expect(location).toBeVisible();
    await expect(location.getByRole('list', { name: 'Batidas do dia' }).getByRole('listitem')).toHaveCount(3);
    const map = location.getByRole('link', { name: 'Ver no mapa a batida das 07:02' });
    await expect(map).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=-23.55052,-46.63331');
    await expect(map).toHaveAttribute('target', '_blank');
    await expect(map).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(location.getByText('WhatsApp: confiança baixa')).toBeVisible();
    await expect(location.getByText('Informado pelo colaborador: RUA INVENTADA')).toBeVisible();
    await expect(location.getByRole('link', { name: /13:05/ })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    const overflow = await location.evaluate(element => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await location.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../output/playwright/allocation-review/043-location-${viewport.name}.png` });
  });
}

// Feature 043, US3: locais das obras na visão "Locais" da conferência. Dados fictícios.
function workSitesResponse() {
  const site = (id: string, extra: Record<string, unknown> = {}) => ({
    id, scope: 'PROJECT', projectId: 'p5620', origin: 'BUDGET', status: 'SUGGESTED', precision: 'PRECISE',
    latitude: -23.55052, longitude: -46.63331, radiusM: 2000, label: 'Orçamento: Obra principal com um nome bastante comprido para testar',
    referenceAddress: 'Rua Fictícia Muito Longa Para Testar a Quebra de Linha, 1234 - Bairro Inventado, Cidade Exemplo - SC, 88000-000, Brasil',
    geocodeConfidence: 'exata', sourceDetail: null, decidedBy: null, decidedAt: null, updatedAt: null, ...extra
  });
  return {
    sede: [site('sede', { scope: 'SEDE', projectId: null, status: 'CONFIRMED', label: 'Sede', decidedBy: { id: 'u', name: 'Equipe Alocação' } })],
    projects: [
      { project: { id: 'p5620', code: '5620', name: 'Thyssenkrupp Laminação', clientName: 'Thyssenkrupp', isActive: true, offshore: false },
        sites: [site('s1'), site('s2', { origin: 'REGISTRATION', precision: 'REGION', radiusM: 30000, geocodeConfidence: 'regiao', label: 'Cadastro: Cidade Exemplo - SC' })],
        observations: [], openReconciliation: null },
      { project: { id: 'p5484', code: '5484', name: 'Missão 5484', clientName: 'Cliente Fictício', isActive: true, offshore: false },
        sites: [], observations: [], openReconciliation: null }
    ],
    counts: { suggested: 2, confirmed: 1, reconciliationsOpen: 0, projectsWithoutSite: 1 },
    lastPreparedAt: '2026-11-30T09:00:00.000Z',
    preparationWarnings: [{ projectId: 'p5484', message: 'Não foi possível localizar "Lugar Fictício": Não encontrei.' }]
  };
}

for (const viewport of [{ width: 360, height: 780, name: 'mobile' }, { width: 1366, height: 900, name: 'desktop' }]) {
  test(`043: locais das obras sem rolagem horizontal e formulário com campos em vermelho (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await mockApi(page, ['efetivo:allocation-review']);
    const writes: unknown[] = [];
    await page.route('**/api/efetivo/conferencia-alocacao/locais**', route => {
      if (route.request().method() !== 'GET') { writes.push(route.request().postDataJSON()); return route.fulfill({ status: 500, json: { error: 'não deveria salvar' } }); }
      return route.fulfill({ json: workSitesResponse() });
    });
    await page.goto('/efetivo?section=conferencia&visao=locais');
    const section = page.locator('[data-work-sites]');
    await expect(section).toBeVisible();
    await expect(page.getByRole('group', { name: 'Visão' }).getByRole('button', { name: 'Locais' })).toHaveAttribute('aria-pressed', 'true');
    await expect(section.locator('[data-work-site-project="5620"]').getByRole('listitem')).toHaveCount(2);
    await expect(section.getByText('Sem local', { exact: true })).toBeVisible();
    await expect(section.getByText('Avisos da última atualização')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `../output/playwright/allocation-review/043-work-sites-${viewport.name}.png`, fullPage: true });

    await page.reload();
    await expect(page.getByRole('group', { name: 'Visão' }).getByRole('button', { name: 'Locais' })).toHaveAttribute('aria-pressed', 'true');

    await section.locator('[data-work-site-project="5484"]').getByRole('button', { name: 'Acrescentar local' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo local de 5484' });
    await dialog.getByRole('button', { name: 'Salvar local' }).click();
    await expect(dialog.locator('.field-invalid')).toHaveCount(2);
    await expect(dialog.getByText('Informe a coordenada ou cole o link do mapa.')).toBeVisible();
    await expect(dialog.getByText('Informe um nome para o local.')).toBeVisible();
    await dialog.getByLabel(/Coordenada ou link do mapa/).fill('Rua Tal, 10');
    await dialog.getByRole('button', { name: 'Salvar local' }).click();
    await expect(dialog.getByText('Use "latitude, longitude" ou cole o link do Google Maps.')).toBeVisible();
    expect(writes).toEqual([]);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `../output/playwright/allocation-review/043-work-site-form-${viewport.name}.png` });
  });
}

// Feature 043, US2: estados da Localização na grade, filtro "GPS diverge" e selo "GPS aqui".
function withLocationStates() {
  const response = weekResponse();
  const location = (state: string, extra: Record<string, unknown> = {}) => ({
    state, reason: 'Motivo fictício.', unconfirmedSite: false, gpsProjectIds: [], gpsSede: false,
    sharedCandidates: [], travel: null, punches: [], ...extra
  });
  for (const row of response.rows) {
    for (const day of row.days as Array<Record<string, unknown>>) day.location = location('confirms');
  }
  const bruno = response.rows.find(row => row.collaborator.id === 'c-bruno')!;
  (bruno.days[2] as Record<string, unknown>).location = location('diverges', {
    reason: 'Há batida no local de outra obra ou da Sede, e nenhuma no local da alocação.', gpsProjectIds: ['p5484']
  });
  return response;
}

for (const viewport of [{ width: 360, height: 780, name: 'mobile' }, { width: 1366, height: 900, name: 'desktop' }]) {
  test(`043: filtro "GPS diverge", 4º ponto e selo "GPS aqui" (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await mockApi(page, ['efetivo:allocation-review']);
    await page.route(`**/api/efetivo/conferencia-alocacao/semanas/${WEEK}`, route => route.fulfill({ json: withLocationStates() }));
    await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
    await page.getByRole('button', { name: 'GPS diverge' }).click();
    await expect(page).toHaveURL(/mostrar=gps/);
    await page.reload();
    await expect(page.getByRole('button', { name: 'GPS diverge' })).toHaveAttribute('aria-pressed', 'true');
    const cells = viewport.width < 640 ? page.locator('.allocation-review-card') : page.locator('.allocation-review-table tbody tr');
    await expect(cells.filter({ hasText: 'Bruno Cavalcanti' })).toHaveCount(1);
    await expect(cells.filter({ hasText: 'Ana Teixeira' })).toHaveCount(0);
    await expect(page.locator('.allocation-review-dot--location.is-location-diverges').first()).toBeAttached();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `../output/playwright/allocation-review/043-gps-filter-${viewport.name}.png`, fullPage: true });

    const bruno = viewport.width < 640
      ? page.locator('.allocation-review-card').filter({ hasText: 'Bruno Cavalcanti' }).getByRole('button', { name: /28\/10/ })
      : page.getByRole('button', { name: /Bruno Cavalcanti, 28\/10/ }).first();
    await bruno.click();
    const dialog = page.getByRole('dialog', { name: 'Bruno Cavalcanti' });
    await expect(dialog.locator('.allocation-review-location').getByText('diverge', { exact: true })).toBeVisible();
    const option = dialog.locator('.allocation-review-option').filter({ hasText: '5484' }).first();
    await expect(option.getByText('GPS aqui')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `../output/playwright/allocation-review/043-gps-aqui-${viewport.name}.png` });
  });
}

// Feature 043, US4: conciliação entre o local do orçamento e o observado pelo GPS. Dados fictícios.
function workSitesWithReconciliation() {
  const response = workSitesResponse();
  response.projects[0].observations = [{
    id: 'obs-1', latitude: -23.2, longitude: -46.63331, spreadM: 1800, punchCount: 12, dayCount: 4,
    periodStart: '2026-11-25', periodEnd: '2026-11-29', nearestSiteId: 's1', nearestDistanceM: 39_000
  }] as never[];
  (response.projects[0] as Record<string, unknown>).openReconciliation = {
    id: 'rec-1', projectId: 'p5620', kind: 'FAR_FROM_SITE', status: 'OPEN', siteId: 's1', recommendedDecision: null,
    observedLatitude: -23.2, observedLongitude: -46.63331, observedSpreadM: 1800, punchCount: 12, dayCount: 4,
    distanceM: 39_000, decision: null, createdAt: '2026-11-30T09:00:00.000Z'
  };
  response.counts.reconciliationsOpen = 1;
  return response;
}

for (const viewport of [{ width: 360, height: 780, name: 'mobile' }, { width: 1366, height: 900, name: 'desktop' }]) {
  test(`043: conciliação de local com filtro de pendentes e decisões (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await mockApi(page, ['efetivo:allocation-review']);
    const resolutions: unknown[] = [];
    await page.route('**/api/efetivo/conferencia-alocacao/pendencias/contagem', route => route.fulfill({ json: { openWeeks: [], absenceAlertsOpen: 0, workSiteReconciliationsOpen: 1 } }));
    await page.route('**/api/efetivo/conferencia-alocacao/locais**', route => {
      if (route.request().url().includes('/conciliacoes/')) {
        resolutions.push(route.request().postDataJSON());
        return route.fulfill({ json: { reconciliation: { id: 'rec-1', status: 'RESOLVED' }, sites: [] } });
      }
      return route.fulfill({ json: workSitesWithReconciliation() });
    });

    await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
    const alert = page.getByText('Há 1 conciliação(ões) de local pendente(s)');
    await expect(alert).toBeVisible();
    await page.getByRole('button', { name: 'Ver conciliações' }).click();
    await expect(page).toHaveURL(/visao=locais/);
    await expect(page).toHaveURL(/locais=pendentes/);
    await page.reload();
    await expect(page.getByRole('switch', { name: 'Só pendentes' }).or(page.getByLabel('Só pendentes'))).toBeChecked();

    const project = page.locator('[data-work-site-project="5620"]');
    await expect(project.getByText('Conciliação pendente', { exact: true })).toBeVisible();
    await expect(project.getByText(/Observado pelo GPS a 39 km/)).toBeVisible();
    await project.getByRole('button', { name: /resolver 5620/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Local divergente · 5620' });
    await expect(dialog).toBeVisible();
    await dialog.getByText('Ajustar manualmente').click();
    await dialog.getByRole('button', { name: 'Confirmar decisão' }).click();
    // O raio já vem preenchido (2 km); coordenada e nome ficam em vermelho.
    await expect(dialog.locator('.field-invalid')).toHaveCount(2);
    expect(resolutions).toEqual([]);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `../output/playwright/allocation-review/043-reconciliation-${viewport.name}.png` });

    await dialog.getByText('Usar o local observado').click();
    await dialog.getByRole('button', { name: 'Confirmar decisão' }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog', { name: 'Usar o local observado?' })).getByRole('button', { name: 'Usar o observado' }).click();
    await expect.poll(() => resolutions.length).toBe(1);
    expect(resolutions[0]).toEqual({ decision: 'USE_OBSERVED' });
  });
}

// Feature 043: novidade + tutorial do GPS, no primeiro acesso dentro da janela de 10 dias.
for (const viewport of [{ width: 360, height: 780, name: 'mobile' }, { width: 1366, height: 900, name: 'desktop' }]) {
  test(`043: tutorial do GPS aparece uma vez, aponta os controles e não bloqueia (${viewport.name})`, async ({ page }) => {
    // Dentro da janela da novidade, com o relógio correndo (a animação do destaque usa Date.now).
    await page.clock.install({ time: new Date('2026-12-01T15:00:00.000Z') });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await mockApi(page, ['efetivo:allocation-review']);
    // Usuário que ainda não viu a novidade do GPS (o setup comum a marca como vista).
    await page.addInitScript(() => localStorage.removeItem('filtrovali:allocation-review-location-novelty:v1:u-review'));
    await page.route(`**/api/efetivo/conferencia-alocacao/semanas/${WEEK}`, route => route.fulfill({ json: withLocationStates() }));
    await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);

    const popover = page.locator('.driver-popover');
    await expect(popover.getByText('✨ GPS das batidas na conferência')).toBeVisible();
    await expect(popover.getByText('1 de 5')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('filtrovali:allocation-review-location-novelty:v1:u-review'))).toBe('1');
    await page.screenshot({ path: `../output/playwright/allocation-review/043-novelty-${viewport.name}.png` });
    for (const title of ['Fonte Localização', 'O 4º ponto', 'GPS diverge', 'Locais das obras']) {
      await popover.getByRole('button', { name: 'Próximo' }).click();
      await expect(popover.locator('.driver-popover-title')).toHaveText(title);
      if (title === 'O 4º ponto') {
        await expect(page.locator('.driver-active-element')).toBeInViewport();
        await expect(popover).toBeInViewport({ ratio: 1 });
        await page.waitForTimeout(600); // fim da transição do destaque, só para a captura
        await page.screenshot({ path: `../output/playwright/allocation-review/043-novelty-dot-${viewport.name}.png` });
      }
    }
    await popover.getByRole('button', { name: 'Entendi' }).click();
    await expect(popover).toHaveCount(0);
    await page.getByRole('button', { name: 'GPS diverge' }).click();
    await expect(page).toHaveURL(/mostrar=gps/);
    await expectNoHorizontalOverflow(page);
  });
}

test.describe('visita técnica', () => {
  const visit = (extra: Record<string, unknown>) => ({
    id: 'v1', name: 'Aciaria Modelo Joinville', firstDay: '2026-10-27', lastDay: '2026-10-28', dayCount: 2, collaboratorCount: 1,
    project: null, linkSource: null, linkedAt: null, suggestions: [], ...extra
  });

  test('exige o nome do lugar e envia a visita sem projeto', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    const { writes } = await mockApi(page, ['efetivo:allocation-review']);
    await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
    await page.getByRole('button', { name: /Caio Menezes, 29\/10: Sem informação/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Caio Menezes' });
    await dialog.getByRole('radio', { name: /Visita técnica/ }).check();
    await dialog.getByRole('button', { name: 'Confirmar escolha' }).click();
    await expect(dialog.getByText('Informe o nome do projeto ou lugar.')).toBeVisible();
    expect(writes).toEqual([]);
    await dialog.getByLabel(/Nome do projeto ou lugar/).fill('  Aciaria Modelo Joinville ');
    await page.screenshot({ path: '../output/playwright/allocation-review/visit-panel.png' });
    await dialog.getByRole('button', { name: 'Confirmar escolha' }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect((writes[0].body as { items: unknown[] }).items).toEqual([
      { collaboratorId: 'c-caio', date: '2026-10-29', kind: 'VISITA_TECNICA', projectIds: [], visitName: 'Aciaria Modelo Joinville', note: null }
    ]);
  });

  test('reabrir o dia mantém a mesma visita e mostra a missão vinculada', async ({ page }) => {
    const { writes } = await mockApi(page, ['efetivo:allocation-review']);
    const response = weekResponse();
    const day = response.rows[2].days[3] as unknown as Record<string, unknown>;
    Object.assign(day, { pending: false, pendingReason: null, saved: true, edited: true,
      value: { kind: 'VISITA_TECNICA', projectIds: ['p5812'], visitId: 'v1', visitName: 'Barra Mansa ETA', visitLinkSource: 'AUTO' } });
    await page.route(`**/api/efetivo/conferencia-alocacao/semanas/${WEEK}`, route => route.fulfill({ json: response }));
    await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
    await page.getByRole('button', { name: /Caio Menezes, 29\/10: Visita → 5812 Barra Mansa ETA/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Caio Menezes' });
    await expect(dialog.getByText(/Vinculada à missão 5812/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect((writes[0].body as { items: unknown[] }).items).toEqual([
      { collaboratorId: 'c-caio', date: '2026-10-29', kind: 'VISITA_TECNICA', projectIds: [], visitId: 'v1', note: null }
    ]);
  });

  for (const [name, width] of [['desktop', 1366], ['celular', 390]] as const) {
    test(`vincula a sugestão e desfaz o vínculo do app (${name})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const suggestion = { id: 'p5812', code: '5812', name: 'Barra Mansa ETA', clientName: 'Barra Mansa' };
      const { writes } = await mockApi(page, ['efetivo:allocation-review'], { visits: [
        visit({ suggestions: [suggestion] }),
        visit({ id: 'v2', name: 'Barra Mansa', project: suggestion, linkSource: 'AUTO', linkedAt: '2026-11-02T12:00:00.000Z' })
      ] });
      await page.goto(`/efetivo?section=conferencia&semana=${WEEK}`);
      const box = page.locator('[data-allocation-review-visits]');
      await expect(box.getByText('Visitas técnicas: 1 sem missão, 1 vinculada há pouco')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: `../output/playwright/allocation-review/visits-${name}.png`, fullPage: true });
      await box.getByRole('button', { name: 'Vincular à 5812 · Barra Mansa' }).click();
      await page.getByRole('button', { name: 'Vincular', exact: true }).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]).toMatchObject({ method: 'POST', path: '/api/efetivo/conferencia-alocacao/visitas/v1/vincular', body: { projectId: 'p5812' } });
      await box.getByRole('button', { name: 'Desfazer vínculo' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Desfazer vínculo' }).click();
      await expect.poll(() => writes.length).toBe(2);
      expect(writes[1].path).toBe('/api/efetivo/conferencia-alocacao/visitas/v2/desvincular');
    });
  }
});
