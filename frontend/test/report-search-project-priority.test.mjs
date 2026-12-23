import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const group = (projectCode, projectName = 'Projeto') => ({ projectId: `p-${projectCode}`, projectCode, projectName, reports: [] });

test('busca pelo código põe o projeto buscado no topo dos grupos, nas duas ordens', async () => {
  const { sortProjectGroups } = await import(new URL('../src/utils/projectSort.ts', import.meta.url));
  const groups = [group('6200'), group('4100'), group('5001'), group('5000')];
  assert.deepEqual(sortProjectGroups(groups, 'asc', '5000').map(item => item.projectCode), ['5000', '4100', '5001', '6200']);
  assert.deepEqual(sortProjectGroups(groups, 'desc', '5000').map(item => item.projectCode), ['5000', '6200', '5001', '4100']);
  assert.deepEqual(sortProjectGroups(groups, 'asc', '50').map(item => item.projectCode), ['5000', '5001', '4100', '6200']);
  assert.deepEqual(sortProjectGroups(groups, 'asc').map(item => item.projectCode), ['4100', '5000', '5001', '6200']);
});

test('as listas agrupadas com busca repassam o termo', () => {
  const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  assert.match(read('components/reports/GroupedReportList.tsx'), /sortProjectGroups\(groupByProject\(reports\), sortDirection, searchTerm\)/);
  assert.match(read('pages/gestor/GestorPage.tsx'), /searchTerm=\{debouncedGestorSearch\}/);
  assert.match(read('pages/coordinator/CoordinatorPage.tsx'), /searchTerm=\{search\}/);
  assert.match(read('pages/collaborator/MyReportsPage.tsx'), /searchTerm=\{search\}/);
  assert.match(read('pages/collaborator/MyArchivedReportsPage.tsx'), /searchTerm=\{search\}/);
});
