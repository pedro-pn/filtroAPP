/*
 * Contingência do preenchimento inicial da localização das batidas (feature 043, FR-006).
 *
 * O preenchimento normal é automático, na manutenção diária do job do Ponto Mais. Este script
 * só é usado quando ele falhar de forma persistente. É idempotente, não cria PontoImport e
 * respeita o corte de 90 dias. Sem --apply, roda em dry-run: só conta batidas por origem.
 *
 * Uso (rode no servidor, dentro do container do backend):
 *   node scripts/pontomais-punch-locations-backfill.mjs --from 2026-11-25            # dry-run
 *   node scripts/pontomais-punch-locations-backfill.mjs --from 2026-11-25 --apply    # grava
 */
import prisma from '../src/lib/prisma.js';
import { createPontoMaisClient, pontomaisConfigured } from '../src/lib/pontomais/client.js';
import { backfillPunchLocations, saoPauloDateKey } from '../src/lib/pontomais/punch-locations.js';
import { LOCATION_COLLECTION_START } from '../src/lib/work-sites/thresholds.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseBackfillArguments(argv, now = new Date()) {
  const options = { from: LOCATION_COLLECTION_START, to: saoPauloDateKey(now), apply: false };
  const errors = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--apply') options.apply = true;
    else if (argument === '--dry-run') options.apply = false;
    else if (argument === '--from' || argument === '--to') {
      const value = argv[index + 1];
      if (!DATE.test(value || '')) errors.push(`${argument} exige data AAAA-MM-DD.`);
      else options[argument.slice(2)] = value;
      index += 1;
    } else errors.push(`Argumento desconhecido: ${argument}`);
  }
  if (!errors.length && options.from > options.to) errors.push('--from não pode ser depois de --to.');
  return { options, errors };
}

export async function runPunchLocationBackfill({ from, to, apply, db = prisma, client = createPontoMaisClient(), now = new Date() }) {
  const result = await backfillPunchLocations({ db, client, from, to, apply, now });
  return { mode: apply ? 'apply' : 'dry-run', from, to, ...result };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { options, errors } = parseBackfillArguments(process.argv.slice(2));
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 2;
  } else if (!pontomaisConfigured()) {
    console.error('PONTOMAIS_API_TOKEN ausente: a integração com o Ponto Mais não está configurada.');
    process.exitCode = 1;
  } else {
    runPunchLocationBackfill(options)
      .then(result => console.log(JSON.stringify(result, null, 2)))
      .catch(error => {
        console.error(error.message);
        process.exitCode = 1;
      })
      .finally(() => prisma.$disconnect());
  }
}
