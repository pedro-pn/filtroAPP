import http from 'node:http';

import app from './app.js';
import env from './config/env.js';
import { captureOperationalError } from './lib/operations/error-tracking.js';
import prisma from './lib/prisma.js';
import { startWorkforceVisibilityRefresh } from './lib/collaborators/workforce-visibility.js';
import { recordRateLimitHit, startAbuseMonitor } from './lib/abuse/monitor.js';
import { setRateLimitObserver } from './lib/rate-limit.js';

const server = http.createServer(app);

function reportProcessError(error, source) {
  captureOperationalError(error, {
    source,
    context: { process: 'backend' }
  }).catch(captureError => {
    console.warn('Falha ao reportar erro operacional do processo.', captureError);
  });
}

process.on('unhandledRejection', reason => {
  reportProcessError(reason instanceof Error ? reason : new Error(String(reason)), 'backend.unhandledRejection');
});

// Com o monitor, o processo caía antes de o alerta sair. Agora o erro é
// reportado (prazo de 5 s) e só então o processo
// encerra com código 1, como antes; o Docker reinicia o container.
const UNCAUGHT_REPORT_TIMEOUT_MS = 5000;
process.on('uncaughtException', error => {
  console.error('[backend] exceção não tratada; encerrando.', error);
  const deadline = new Promise(resolve => setTimeout(resolve, UNCAUGHT_REPORT_TIMEOUT_MS));
  const report = captureOperationalError(error, {
    source: 'backend.uncaughtException',
    context: { process: 'backend' }
  }).catch(() => null);
  Promise.race([report, deadline]).finally(() => process.exit(1));
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `Porta ${env.port} já está em uso. Pare o outro processo Node ou troque o PORT no arquivo backend/.env.`
    );
    process.exit(1);
  }

  console.error(error);
  process.exit(1);
});

// No container, o tini é o PID 1 (backend/Dockerfile) e repassa o SIGTERM do
// `docker stop` ao Node. Sem este tratamento, o processo cairia na hora e cortaria
// as requisições em andamento. Aqui ele para de aceitar conexões, espera as atuais
// até 8 s (o Docker manda SIGKILL aos 10 s) e encerra.
const SHUTDOWN_GRACE_MS = 8000;
function shutdown(signal) {
  console.log(`[backend] encerrando por ${signal}`);
  setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS);
  server.close(() => {
    prisma.$disconnect()
      .catch(error => console.error('[backend] falha ao desconectar do banco', error))
      .finally(() => process.exit(0));
  });
}
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));

const stopWorkforceVisibilityRefresh = await startWorkforceVisibilityRefresh(prisma);
server.once('close', stopWorkforceVisibilityRefresh);
// Detecção de abuso (pilar 10.3): bloqueios 429 e falhas de login vão para um
// buffer que é gravado no banco em lote e comparado com os limites de alerta.
setRateLimitObserver(recordRateLimitHit);
const stopAbuseMonitor = startAbuseMonitor();
server.once('close', stopAbuseMonitor);
server.listen(env.port, () => {
  console.log(`API running on http://localhost:${env.port}`);
  if (!env.surveyTokenSecret) {
    console.warn('[AVISO] SURVEY_TOKEN_SECRET não definido. Os tokens de pesquisa estão usando um fallback inseguro. Defina essa variável em produção.');
  }
  if (env.nodeEnv === 'production') {
    Promise.all([import('./lib/prisma.js'), import('./lib/operations/database-role.js')])
      .then(([{ default: prisma }, { warnIfPrivilegedDatabaseRole }]) => warnIfPrivilegedDatabaseRole(prisma, { processName: 'backend' }))
      .catch(error => console.warn('Falha ao conferir o papel do banco.', error));
  }
  if (env.backgroundJobsInApi) {
    import('./jobs/background-jobs.js')
      .then(({ startBackgroundJobs }) => startBackgroundJobs())
      .catch(error => reportProcessError(error, 'backend.backgroundJobs'));
  }
});
