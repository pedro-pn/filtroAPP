// Conclui (gerando o PDF) as manutenções que ficaram PENDENTES no fluxo antigo de
// aprovação. Devolvidas ficam de fora: são concluídas quando o autor salvar a correção.
//
//   node scripts/conclude-pending-maintenance.js            # só lista
//   node scripts/conclude-pending-maintenance.js --apply    # conclui
import 'dotenv/config';

import { maintenanceRecordInclude, operationalReportInclude } from '../src/lib/operational-reports/domain.js';
import { dateKey, tryConcludeMaintenance } from '../src/lib/operational-reports/maintenance-conclusion.js';
import prisma from '../src/lib/prisma.js';

const apply = process.argv.includes('--apply');
const actor = { id: null, name: 'Conclusão em lote (fim da aprovação)' };

async function main() {
  const [reports, standalone] = await Promise.all([
    prisma.report.findMany({
      where: { reportType: 'RDO_MAINTENANCE', status: 'PENDING', deletedAt: null },
      include: operationalReportInclude,
      orderBy: { reportDate: 'asc' }
    }),
    prisma.maintenanceRecord.findMany({
      where: { reportId: null, status: 'PENDING' },
      include: maintenanceRecordInclude,
      orderBy: { maintenanceDate: 'asc' }
    })
  ]);
  const items = [
    ...reports.map(report => ({
      label: `RDO de manutenção nº ${report.sequenceNumber} · ${dateKey(report.reportDate)}`,
      input: { records: report.maintenanceRecords, reportId: report.id, actor }
    })),
    ...standalone.map(record => ({
      label: `Manutenção avulsa ${record.equipment.code} · ${dateKey(record.maintenanceDate)}`,
      input: { records: [record], actor }
    }))
  ];
  let failures = 0;
  for (const { label, input } of items) {
    const done = apply ? await tryConcludeMaintenance(input) : null;
    if (done === false) failures += 1;
    console.log(`${done === null ? 'pendente' : done ? 'concluído' : 'FALHOU'} | ${label}`);
  }
  console.log(`${items.length} registro(s), ${failures} falha(s).${apply ? '' : ' Nada foi alterado; use --apply para concluir.'}`);
  if (failures) process.exitCode = 1;
}

main()
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
