import { expect, test } from '@playwright/test';

// Obra em campo com a previsão de término vencida e a Carla admitida depois dela (dados fictícios).
function isoDay(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`previsão vencida não esconde quem foi admitido depois e pede a nova previsão ao alocar (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/test/browser/planning-signatures.html?forecast=expired&lateAdmission=1');
    await expect(page.getByText('Previsão de término vencida', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Adicionar colaborador à equipe', exact: true }).click();

    const card = page.locator('[data-collaborator-id="c3"]');
    await expect(card).toBeVisible();
    await card.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Adicionar à equipe', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Atualizar previsão de término' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/Carla foi contratado em \d{2}\/\d{2}\/\d{4}, depois do término previsto do projeto \(\d{2}\/\d{2}\/\d{4}\)\./);
    await expect(page.locator('[data-test-writes]')).toHaveText('[]');
    const confirm = dialog.getByRole('button', { name: 'Atualizar e alocar', exact: true });
    await expect(confirm).toBeDisabled();

    // Nada é gravado ao cancelar.
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-test-writes]')).toHaveText('[]');

    await page.getByRole('button', { name: 'Adicionar colaborador à equipe', exact: true }).click();
    await page.locator('[data-collaborator-id="c3"]').getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Adicionar à equipe', exact: true }).click();
    const nextEnd = isoDay(60);
    await dialog.getByLabel('Nova previsão de término').fill(nextEnd);
    await confirm.click();
    await expect(dialog).toBeHidden();

    const writes = page.locator('[data-test-writes]');
    await expect(writes).toContainText(`"executionEndDate":"${nextEnd}"`);
    await expect(writes).toContainText('"version":"1"');
    await expect(writes).toContainText(`"collaboratorId":"c3"`);
    await expect(writes).toContainText(`"mobilizationDate":"${isoDay(0)}"`);
    // A previsão é estendida antes da alocação.
    const order = JSON.parse(await writes.textContent() || '[]').map((write: { url: string }) => write.url.split('/').at(-1));
    expect(order).toEqual(['forecast-end', 'allocations']);
  });
}
