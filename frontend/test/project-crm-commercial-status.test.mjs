import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = relativePath => readFile(new URL(`../${relativePath}`, import.meta.url), 'utf8');

test('detalhe do projeto mostra a situação da venda no Prisma, fora de grupos e apresentações', async () => {
  const detail = await readSource('src/components/projects/ProjectDetailDashboard.tsx');
  assert.match(detail, /!isGroup && projectId && !data\.presentation \? <ProjectCrmCommercialStatusAlert projectId=\{projectId\} canManage=\{canManage\} \/>/);
});

test('aviso do Prisma não arquiva sozinho: o gestor escolhe arquivar ou manter', async () => {
  const source = await readSource('src/components/projects/ProjectCrmCommercialStatusAlert.tsx');
  assert.match(source, /canManage \? \(/);
  assert.match(source, />Arquivar projeto</);
  assert.match(source, /'Manter projeto'/);
  // Arquivar passa pela confirmação e usa o mesmo arquivamento do quadro.
  assert.match(source, /<ConfirmDialog[\s\S]*onConfirm=\{\(\) => \{ if \(!archive\.isPending\) archive\.mutate\(\); \}\}/);
  assert.match(source, /setProjectTrackingState\(projectId, \{ archived: true \}\)/);
  assert.match(source, /acknowledgeProjectCrmCommercialStatus\(projectId, status\)/);
  // Venda confirmada de novo não mostra nada.
  assert.match(source, /if \(!status \|\| status\.status === 'WON'\) return null;/);
  // O link do Prisma abre em outra aba sem expor a janela de origem.
  assert.match(source, /target="_blank" rel="noreferrer"/);
});

test('API do frontend separa leitura da situação e registro de ciência', async () => {
  const source = await readSource('src/api/acompanhamentoComercial.ts');
  assert.match(source, /apiClient\.get<ProjectCrmCommercialStatusState>\(`[^`]*\/situacao-crm`\)/);
  assert.match(source, /apiClient\.post<[\s\S]{0,260}?\/situacao-crm\/ciencia`, \{ status \}\)/);
});
