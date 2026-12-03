import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import env from '../src/config/env.js';
import { containerPidsUsage, convertDocxToPdf, pdfNotCreatedError } from '../src/lib/report-pdf-from-docx.js';

const FIRST_LINE = 'Conversão DOCX -> PDF não gerou o arquivo esperado.';

async function tempDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'filtrovali-pdf-from-docx-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('containerPidsUsage reads the container cgroup and ignores a missing or unlimited one', async t => {
  const dir = await tempDir(t);
  assert.equal(await containerPidsUsage(dir), null);

  await fs.writeFile(path.join(dir, 'pids.current'), '195\n');
  await fs.writeFile(path.join(dir, 'pids.max'), 'max\n');
  assert.equal(await containerPidsUsage(dir), null);

  await fs.writeFile(path.join(dir, 'pids.max'), '200\n');
  assert.deepEqual(await containerPidsUsage(dir), { used: 195, limit: 200 });
});

test('pdfNotCreatedError keeps the first line fixed and adds the PIDs and the converter output', async t => {
  const dir = await tempDir(t);
  await fs.writeFile(path.join(dir, 'pids.current'), '195\n');
  await fs.writeFile(path.join(dir, 'pids.max'), '200\n');

  const error = await pdfNotCreatedError({
    engine: 'LibreOffice',
    output: { stdout: '', stderr: 'Error: source file could not be loaded\n' },
    cgroupDir: dir
  });
  const lines = error.message.split('\n');
  assert.equal(error.statusCode, 500);
  // A primeira linha agrupa os alertas por e-mail: não pode variar.
  assert.equal(lines[0], FIRST_LINE);
  assert.equal(lines[1], 'PIDs do container: 195/200 (perto do limite: confira processos zumbis)');
  assert.equal(lines[2], 'Saída do LibreOffice: Error: source file could not be loaded');

  await fs.writeFile(path.join(dir, 'pids.current'), '40\n');
  const healthy = await pdfNotCreatedError({ engine: 'LibreOffice', output: { stdout: '', stderr: '' }, cgroupDir: dir });
  assert.equal(healthy.message, `${FIRST_LINE}\nPIDs do container: 40/200`);
});

test('convertDocxToPdf reports the LibreOffice output when it exits 0 without writing the PDF', {
  skip: process.platform === 'win32' ? 'no Windows a conversão usa o Word' : false
}, async t => {
  const dir = await tempDir(t);
  const fakeSoffice = path.join(dir, 'fake-soffice.sh');
  await fs.writeFile(fakeSoffice, '#!/bin/sh\necho "Error: source file could not be loaded" >&2\nexit 0\n', { mode: 0o755 });
  const docxPath = path.join(dir, 'Missão 1 - RDO 2.docx');
  await fs.writeFile(docxPath, 'docx');
  const pdfPath = path.join(dir, 'Missão 1 - RDO 2.pdf');

  const original = env.libreOfficeBinary;
  env.libreOfficeBinary = fakeSoffice;
  t.after(() => { env.libreOfficeBinary = original; });

  await assert.rejects(convertDocxToPdf(docxPath, pdfPath), error => {
    assert.equal(error.statusCode, 500);
    assert.equal(error.message.split('\n')[0], FIRST_LINE);
    assert.match(error.message, /Saída do LibreOffice: Error: source file could not be loaded/);
    return true;
  });
  await assert.rejects(fs.access(pdfPath));
});
