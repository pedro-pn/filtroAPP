import assert from 'node:assert/strict';
import test from 'node:test';
import { createLazyDriver } from '../src/utils/driverTour.ts';

function installDocument(t, initial = []) {
  const classes = new Set(initial);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { body: { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } } }
  });
  t.after(() => original ? Object.defineProperty(globalThis, 'document', original) : delete globalThis.document);
  return classes;
}

// driver.js de mentira: o drive() real põe driver-active no body e o destroy() tira.
function fakeDriverModule(classes) {
  const calls = [];
  const create = config => {
    let active = false;
    calls.push({ config });
    return {
      drive(step) { active = true; classes.add('driver-active'); calls.push({ drive: step }); },
      moveNext() { calls.push({ moveNext: true }); },
      destroy() { active = false; classes.delete('driver-active'); calls.push({ destroy: true }); },
      isActive: () => active
    };
  };
  return { create, calls };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

test('drive() reserva driver-active na hora e abre o tour quando o driver.js chega', async t => {
  const classes = installDocument(t);
  const fake = fakeDriverModule(classes);
  const load = deferred();
  const config = { steps: [{ popover: { title: 'Novidade' } }] };
  const tour = createLazyDriver(() => load.promise, config);

  tour.drive(2);
  assert.ok(classes.has('driver-active'), 'outro tour precisa ver a vaga ocupada enquanto o driver.js carrega');
  assert.equal(tour.isActive(), true);
  assert.equal(fake.calls.length, 0);

  load.resolve(fake.create);
  await tick();
  assert.deepEqual(fake.calls, [{ config }, { drive: 2 }]);
  assert.ok(classes.has('driver-active'));

  tour.moveNext();
  tour.destroy();
  assert.deepEqual(fake.calls.slice(2), [{ moveNext: true }, { destroy: true }]);
  assert.equal(classes.has('driver-active'), false);
  assert.equal(tour.isActive(), false);
});

test('destroy() antes do carregamento cancela o tour e libera a vaga', async t => {
  const classes = installDocument(t);
  const fake = fakeDriverModule(classes);
  const load = deferred();
  const tour = createLazyDriver(() => load.promise, {});

  tour.drive();
  tour.destroy();
  assert.equal(classes.has('driver-active'), false);
  assert.equal(tour.isActive(), false);

  load.resolve(fake.create);
  await tick();
  assert.deepEqual(fake.calls, [], 'tour cancelado não pode abrir depois');
});

test('não mexe no driver-active de outro tour que já está aberto', async t => {
  const classes = installDocument(t, ['driver-active']);
  const tour = createLazyDriver(() => new Promise(() => {}), {});

  tour.drive();
  tour.destroy();
  assert.ok(classes.has('driver-active'), 'a classe é do tour que já estava aberto');
});

test('falha ao baixar o driver.js libera a vaga sem abrir o tour', async t => {
  const classes = installDocument(t);
  t.mock.method(console, 'error', () => {});
  const tour = createLazyDriver(() => Promise.reject(new Error('offline')), {});

  tour.drive();
  assert.ok(classes.has('driver-active'));
  await tick();
  assert.equal(classes.has('driver-active'), false);
  assert.equal(tour.isActive(), false);
  assert.equal(console.error.mock.callCount(), 1);
});
