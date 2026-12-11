import { expect, test, type Page } from '@playwright/test';

const fixture = '/test/browser/project-stage-notifications.html';

type Write = { method: string; url: string; body: unknown };
const writes = (page: Page) => page.evaluate(() => (window as unknown as { stageNotificationsFixture: { writes: Write[] } }).stageNotificationsFixture.writes);

test('lista quem recebe os avisos com as etapas e quem desativou pelo e-mail', async ({ page }) => {
  await page.goto(fixture);
  const dialog = page.getByRole('dialog', { name: 'Notificações por e-mail' });
  await expect(dialog.getByRole('heading', { name: 'Destinatários (2)' })).toBeVisible();
  const user = dialog.locator('[data-stage-subscription="sub-user"]');
  await expect(user).toContainText('Conta do sistema');
  await expect(user).toContainText('Mobilização · Em execução');
  const external = dialog.locator('[data-stage-subscription="sub-email"]');
  await expect(external).toContainText('Desativado pelo destinatário');
  await expect(external).toContainText('Desativou pelo link do e-mail em 10/12/2026');
  await expect(external.getByRole('checkbox', { name: 'Receber avisos: Contato Externo' })).not.toBeChecked();
});

test('cadastra conta e e-mail avulso escolhendo as etapas', async ({ page }) => {
  await page.goto(`${fixture}?empty=1`);
  const dialog = page.getByRole('dialog', { name: 'Notificações por e-mail' });
  await expect(dialog.getByText('Ninguém cadastrado ainda.')).toBeVisible();
  const add = dialog.getByRole('button', { name: 'Adicionar', exact: true });

  await expect(dialog.getByRole('combobox', { name: 'Conta' })).toHaveAttribute('required', '');
  await add.click();
  expect(await writes(page)).toEqual([]);
  await dialog.getByRole('combobox', { name: 'Conta' }).selectOption('user-2');
  await dialog.getByRole('button', { name: 'Limpar' }).click();
  await expect(add).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Mobilização', exact: true }).check();
  await dialog.getByRole('checkbox', { name: 'Encerrado' }).check();
  await add.click();
  await expect(dialog.getByRole('heading', { name: 'Destinatários (1)' })).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Conta' }).locator('option', { hasText: 'Compras Fictícia' })).toHaveCount(0);

  await dialog.getByRole('radio', { name: 'E-mail avulso' }).check();
  await dialog.getByRole('textbox', { name: 'E-mail' }).fill('compras@example.com');
  await add.click();
  await expect(dialog.getByText('Cadastre pela conta do sistema.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'E-mail' }).fill('  Externo@Example.com ');
  await dialog.getByRole('textbox', { name: 'Nome' }).fill('Contato Externo');
  await add.click();
  await expect(dialog.getByRole('heading', { name: 'Destinatários (2)' })).toBeVisible();

  const posts = (await writes(page)).filter(write => write.method === 'post');
  expect(posts.map(write => write.body)).toEqual([
    { userId: 'user-2', stages: ['MOBILIZATION', 'FINISHED'] },
    { email: 'compras@example.com', name: null, stages: expect.any(Array) },
    { email: 'externo@example.com', name: 'Contato Externo', stages: expect.arrayContaining(['INITIAL_ANALYSIS', 'FINISHED']) }
  ]);
  expect((posts[2].body as { stages: string[] }).stages).not.toContain('HANDOVER');
});

test('altera etapas, pausa, reativa e remove um destinatário', async ({ page }) => {
  await page.goto(fixture);
  const dialog = page.getByRole('dialog', { name: 'Notificações por e-mail' });
  const user = dialog.locator('[data-stage-subscription="sub-user"]');

  await user.getByRole('button', { name: 'Etapas' }).click();
  await user.getByRole('checkbox', { name: 'Mobilização', exact: true }).uncheck();
  await user.getByRole('checkbox', { name: 'Em execução' }).uncheck();
  await expect(user.getByRole('alert')).toHaveText('Escolha ao menos uma etapa.');
  await expect(user.getByRole('button', { name: 'Salvar etapas' })).toBeDisabled();
  await user.getByRole('checkbox', { name: 'Documentação / medição' }).check();
  await user.getByRole('button', { name: 'Salvar etapas' }).click();
  await expect(user).toContainText('Documentação / medição');

  await user.locator('label.fv-switch').click();
  await expect(user).toContainText('Pausado');
  const external = dialog.locator('[data-stage-subscription="sub-email"]');
  await external.locator('label.fv-switch').click();
  await expect(external).toContainText('Ativo');

  await external.getByRole('button', { name: 'Remover Contato Externo' }).click();
  await external.getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Destinatários (1)' })).toBeVisible();

  expect((await writes(page)).map(({ method, url, body }) => [method, url.split('/').at(-1), body])).toEqual([
    ['patch', 'sub-user', { stages: ['FINAL_MEASUREMENT'] }],
    ['patch', 'sub-user', { active: false }],
    ['patch', 'sub-email', { active: true }],
    ['delete', 'sub-email', null]
  ]);
});

test('diálogo cabe no celular sem rolagem lateral', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(fixture);
  const dialog = page.getByRole('dialog', { name: 'Notificações por e-mail' });
  await expect(dialog.getByRole('heading', { name: 'Destinatários (2)' })).toBeVisible();
  await dialog.locator('[data-stage-subscription="sub-user"]').getByRole('button', { name: 'Etapas' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const overflow = await dialog.evaluate(element => [...element.querySelectorAll<HTMLElement>('*')]
    .filter(node => !node.closest('.fv-sr-only') && node.getBoundingClientRect().right > innerWidth + 1)
    .map(node => `${node.tagName} "${node.textContent?.slice(0, 30)}"`));
  expect(overflow).toEqual([]);
});

test('link do e-mail só desativa depois do clique e permite reativar', async ({ page }) => {
  await page.goto(`${fixture}?public=active`);
  await expect(page.getByText('Mobilização, Encerrado')).toBeVisible();
  expect(await writes(page)).toEqual([]);
  await page.getByRole('button', { name: 'Desativar estas notificações' }).click();
  await expect(page.getByText('Pronto: você não receberá mais esses avisos.')).toBeVisible();
  await page.getByRole('button', { name: 'Reativar notificações' }).click();
  await expect(page.getByText('Avisos reativados.')).toBeVisible();
  expect((await writes(page)).map(write => write.url.split('/').at(-1))).toEqual(['desativar', 'reativar']);
});

test('link já desativado ou inválido', async ({ page }) => {
  await page.goto(`${fixture}?public=disabled`);
  await expect(page.getByText('Os avisos já estão desativados para este e-mail.')).toBeVisible();
  await page.goto(`${fixture}?public=invalid`);
  await expect(page.getByText(/Link inválido ou cadastro removido/)).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
});
