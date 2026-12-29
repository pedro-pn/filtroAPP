import { runTrackedJob } from '../../jobs/runner.js';
import { autoLinkVisits } from './visits.js';

const JOB_INTERVAL_MS = 15 * 60 * 1000;

export function startAllocationReviewVisitLinkJob() {
  const run = () => {
    runTrackedJob('allocation-review-visit-link', () => autoLinkVisits(), {
      lockTtlMs: JOB_INTERVAL_MS * 2,
      metadata: { intervalMs: JOB_INTERVAL_MS }
    }).catch(error => {
      console.error('Falha ao vincular visitas técnicas às missões.', error);
    });
  };
  run();
  const timer = setInterval(run, JOB_INTERVAL_MS);
  timer.unref?.();
  return timer;
}
