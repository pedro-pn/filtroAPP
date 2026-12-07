import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const root = new URL('..', import.meta.url).pathname;

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx?|css)$/.test(entry.name) ? [full] : [];
  });
}

// O padrão do app para alternância sim/não é o Switch do design system (standby, turno noturno...).
// A alternância antiga (.tog / .tog-sl / .tog-row) saiu do app e não deve voltar.
test('nenhuma tela usa a alternância antiga (.tog)', () => {
  const offenders = sourceFiles(path.join(root, 'src')).flatMap(file => {
    const text = fs.readFileSync(file, 'utf8');
    return /className="tog\b|\btog-(sl|row|lbl)\b|\.tog\b/.test(text) ? [path.relative(root, file)] : [];
  });
  assert.deepEqual(offenders, []);
});

test('edição do RDO e upload manual usam o Switch nas condições especiais, como o formulário novo', () => {
  const fields = fs.readFileSync(path.join(root, 'src/components/reports/ManualReportOperationalFields.tsx'), 'utf8');
  for (const label of ['Houve standby?', 'Houve pausa por nossa conta?', 'Houve turno noturno?']) {
    assert.match(fields, new RegExp(`<div className="rdo-condition-switch">\\s*<Switch\\s+label="${label.replace('?', '\\?')}"`), label);
  }
  assert.match(fields, /<div className="rdo-condition-switch">\s*<Switch\s+label=\{shift === 'day' \? 'Houve DDS\?' : 'Houve DDS no turno noturno\?'\}/);
  const css = fs.readFileSync(path.join(root, 'src/styles/base.css'), 'utf8');
  assert.match(css, /\.manual-operational-section \.rdo-condition-switch \{[^}]*border-block-end/);
});

test('Switch com rótulo oculto mostra só a alternância e mantém o nome acessível', async t => {
  const server = await createServer({ configFile: false, root, server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  t.after(() => server.close());
  const { Switch } = await server.ssrLoadModule('/src/components/ui/ds/Switch.tsx');
  const hidden = renderToStaticMarkup(createElement(Switch, { id: 's1', hideLabel: true, label: 'Assinante: ana@example.com', checked: true, onChange() {} }));
  assert.match(hidden, /^<label class="fv-switch fv-switch--label-hidden" for="s1">/);
  assert.match(hidden, /<span class="fv-switch__copy fv-sr-only"><span class="fv-switch__label">Assinante: ana@example.com<\/span><\/span>/);
  const visible = renderToStaticMarkup(createElement(Switch, { id: 's2', label: 'Houve standby?', checked: false, onChange() {} }));
  assert.match(visible, /^<label class="fv-switch" for="s2"><span class="fv-switch__copy">/);
});
