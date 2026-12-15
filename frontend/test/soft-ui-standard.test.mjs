import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Visual suave aprovado em 15/12/2026: regra 18 de docs/filtrovali-ds/05-consistency-rules.md.
const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const read = file => readFileSync(path.join(src, file), 'utf8');
const rule = (css, selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `regra ausente: ${selector}`);
  return css.slice(start, css.indexOf('}', start));
};

// O manual impresso e as telas de desenvolvimento têm tipografia própria.
const stylesheets = readdirSync(src, { recursive: true })
  .map(file => file.split(path.sep).join('/'))
  .filter(file => file.endsWith('.css') && !file.startsWith('dev/') && !file.endsWith('manual/manual.css'));

test('nenhuma folha de estilo volta a usar peso acima de 600', () => {
  for (const file of stylesheets) {
    assert.doesNotMatch(read(file), /font-weight:\s*(?:6[5-9]\d|[789]\d\d|bold|var\(--font-bold\))/, file);
  }
});

test('campos se desenham só com os tokens de campo', () => {
  for (const file of stylesheets) {
    assert.doesNotMatch(
      read(file),
      /[^{}]*\b(?:input|select|textarea|control-shell)\b[^{}]*\{[^}]*border(?:-color)?:[^;}]*var\(--control-border\)/,
      file
    );
  }
  const shell = rule(read('components/ui/ds/styles.css'), '.fv-control-shell');
  assert.match(shell, /border:[^;]*var\(--field-line\)/);
  assert.match(shell, /background:\s*var\(--field-bg\)/);
  assert.doesNotMatch(shell, /box-shadow/);
});

test('cartão não tem sombra e etiqueta não tem contorno', () => {
  const css = read('components/ui/ds/styles.css');
  assert.doesNotMatch(rule(css, '.fv-card'), /box-shadow/);
  assert.match(rule(css, '.fv-badge'), /border:[^;]*transparent/);
});
