import assert from 'node:assert/strict';
import test from 'node:test';
import { projectSearchPriority, sortBySearchedProject } from '../../shared/modules/project-search-priority.js';

test('prioridade do projeto na busca: código igual, depois código que começa pelo termo, depois o resto', () => {
  assert.equal(projectSearchPriority('5000', '5000'), 0);
  assert.equal(projectSearchPriority('5000', ' rdo 5000 '), 0, 'vale qualquer termo da busca');
  assert.equal(projectSearchPriority('P-5000', 'p5000'), 0, 'ignora pontuação e caixa');
  assert.equal(projectSearchPriority('5001', '500'), 1);
  assert.equal(projectSearchPriority('4100', '5000'), 2);
  assert.equal(projectSearchPriority('15000', '5000'), 2, 'conter o termo no meio não é prioridade');
  assert.equal(projectSearchPriority('', '5000'), 2);
  assert.equal(projectSearchPriority('5000', ''), 2);
});

test('ordenação estável: só sobe o projeto buscado, o resto mantém a ordem recebida', () => {
  const items = ['4100', '5000', '6200', '5001', '5000'].map((code, index) => ({ id: index, project: { code } }));
  assert.deepEqual(sortBySearchedProject(items, '5000').map(item => item.id), [1, 4, 0, 2, 3]);
  assert.deepEqual(sortBySearchedProject(items, '500').map(item => item.id), [1, 3, 4, 0, 2]);
  assert.equal(sortBySearchedProject(items, '  '), items, 'sem busca devolve a mesma lista');
});
