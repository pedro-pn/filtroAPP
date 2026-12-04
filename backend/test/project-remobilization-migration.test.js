import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('migração mantém os dados legados no ciclo 1, protege os arquivos e invalida leituras derivadas', async () => {
  const database = new PGlite();
  try {
    await database.exec(`
      CREATE TABLE "ProjectWorkflow" ("projectId" TEXT PRIMARY KEY, "stage" TEXT);
      CREATE TABLE "EfetivoMissionCycle" ("id" TEXT PRIMARY KEY, "mobilizationDate" DATE, "demobilizationDate" DATE);
      CREATE TABLE "EfetivoMissionAllocation" ("id" TEXT PRIMARY KEY);
      CREATE TABLE "EfetivoAllocationCycle" ("id" TEXT PRIMARY KEY, "mobilizationDate" DATE);
      INSERT INTO "ProjectWorkflow" VALUES ('5800', 'POST_JOB');
      INSERT INTO "EfetivoMissionCycle" VALUES ('first', '2026-10-01', '2026-10-10');
      INSERT INTO "EfetivoMissionAllocation" VALUES ('person');
      INSERT INTO "EfetivoAllocationCycle" VALUES ('individual', '2026-10-02');
    `);
    const revisionMigration = await readFile(new URL('../prisma/migrations/20261110230000_performance_read_revision/migration.sql', import.meta.url), 'utf8');
    await database.exec(revisionMigration.split('-- Future application tables')[0]);
    await database.exec(await readFile(new URL('../prisma/migrations/20261204120000_project_remobilization_cycles/migration.sql', import.meta.url), 'utf8'));
    assert.deepEqual((await database.query('SELECT "stage", "cycleNumber", "cycleStartedAt" FROM "ProjectWorkflow"')).rows,
      [{ stage: 'POST_JOB', cycleNumber: 1, cycleStartedAt: null }]);
    assert.deepEqual((await database.query('SELECT "mobilizationDate"::text AS "start", "demobilizationDate"::text AS "end", "workflowCycleNumber" FROM "EfetivoMissionCycle"')).rows,
      [{ start: '2026-10-01', end: '2026-10-10', workflowCycleNumber: 1 }]);
    assert.equal((await database.query('SELECT "inheritedFromCycleNumber" FROM "EfetivoMissionAllocation"')).rows[0].inheritedFromCycleNumber, 1);
    assert.equal((await database.query('SELECT "workflowCycleNumber" FROM "EfetivoAllocationCycle"')).rows[0].workflowCycleNumber, 1);
    await database.exec(`INSERT INTO "ProjectWorkflowCycle" ("id", "projectId", "number", "reason", "snapshot") VALUES ('archive', '5800', 1, 'Remobilização', '{"postJob":"Preservado"}');`);
    assert.equal(Number((await database.query('SELECT SUM("revision") AS revision FROM "PerformanceReadRevision"')).rows[0].revision), 1);
    await assert.rejects(database.exec(`INSERT INTO "ProjectWorkflowCycle" ("id", "projectId", "number", "reason", "snapshot") VALUES ('duplicate', '5800', 1, 'Duplicado', '{}');`), /duplicate key/);
    await assert.rejects(database.exec(`DELETE FROM "ProjectWorkflow" WHERE "projectId" = '5800'`), /foreign key/);
    assert.deepEqual((await database.query('SELECT "snapshot" FROM "ProjectWorkflowCycle"')).rows[0].snapshot, { postJob: 'Preservado' });
  } finally {
    await database.close();
  }
});
