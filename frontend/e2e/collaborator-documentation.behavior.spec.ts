import { expect, test } from '@playwright/test';

// Harness isolado com API simulada e dados fictícios (test/browser/collaborator-documentation.tsx).
for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`documentação exigida: cadastro no fluxo e filtro opcional da equipe (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/test/browser/collaborator-documentation.html');

    const table = page.locator('[data-fixture="table"]');
    // Linha da tabela no desktop, item da lista do DS no celular: os dois carregam data-row-id.
    const documents = table.locator('.conecta-rh-docs [data-row-id]');
    await expect(documents.filter({ hasText: 'NR-33 Espaço confinado' })).toContainText('Não possui');
    await expect(documents.filter({ hasText: 'NR-35 Trabalho em altura' })).toContainText('Exigido pela obra');
    await expect(documents).toHaveCount(4);
    if (viewport.width >= 1280) {
      // Tabela compacta do DS na largura toda da linha expandida (o colSpan não pode virar bloco na 1ª coluna).
      const docsTable = table.getByRole('table', { name: 'Documentos do colaborador' });
      await expect(docsTable.getByRole('columnheader')).toHaveText([/Documento/, /Tipo/, /Situação/, /Emissão/, /Validade/, 'Comprovante']);
      const [outer, inner] = await Promise.all([table.locator('table.efetivo-table').boundingBox(), docsTable.boundingBox()]);
      expect(inner!.width).toBeGreaterThan(outer!.width * 0.9);
      await expect(docsTable.getByRole('row').filter({ hasText: 'NR-10 Eletricidade' })).toContainText('Vencido');
    }
    await expect(page.locator('[data-fixture="chips"]').getByRole('listitem')).toHaveText([/ASO/, /NR-10/, /NR-35/]);

    const workflow = page.locator('[data-fixture="workflow"]');
    await expect(workflow).toContainText('Não informado');
    await workflow.getByRole('checkbox', { name: /NR-35/ }).check();
    await expect(page.locator('[data-test-writes]')).toContainText('"action":"collaborator_documents"');
    await expect(page.locator('[data-test-writes]')).toContainText('"typeCode":"NR-35"');
    await workflow.getByRole('button', { name: 'Remover NR-35 da documentação exigida' }).click();
    await expect(page.locator('[data-test-writes]')).toContainText('"items":[]');

    await page.locator('[data-fixture="team"]').getByRole('button', { name: 'Ver colaboradores' }).click();
    const available = page.locator('[data-availability-status="AVAILABLE"]');
    const documentationFilter = page.getByRole('checkbox', { name: /Somente com a documentação do projeto em dia/ });
    await expect(documentationFilter).not.toBeChecked();
    await expect(available.locator('[data-collaborator-id]')).toHaveCount(3);
    await expect(available.locator('[data-collaborator-id="c2"]')).toContainText('Documentação da obra: ');
    await documentationFilter.click();
    await expect(available.locator('[data-collaborator-id]')).toHaveCount(1);
    await expect(available.locator('[data-collaborator-id="c1"]')).toContainText('Documentação da obra em dia');
    await expect(page.getByText(/Ele não impede selecionar outras pessoas/)).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();

    await page.getByRole('button', { name: 'Colaboradores aptos' }).click();
    const dialog = page.getByRole('dialog', { name: 'Colaboradores aptos · 9001' });
    await expect(dialog).toContainText('1 de 3 colaboradores');
    await expect(dialog).toContainText('Ana');
  });
}
