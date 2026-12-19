import { warmupEngine } from '../services/warmup/live';
import { logger } from '../utils/logger';

/** Runs a warm-up round every 5 minutes. Rounds never overlap. */
export function startWarmupWorker() {
  if (/^(false|off|0|no)$/i.test(String(process.env.WARMUP_WORKER || '').trim())) {
    logger.info('[Warmup] Worker switched off (WARMUP_WORKER=false).');
    return;
  }
  const loop = async () => {
    try {
      await warmupEngine.round();
    } catch (err: any) {
      logger.error(`[Warmup] Round failed: ${err.message}`);
    }
    setTimeout(loop, 5 * 60_000);
  };
  setTimeout(loop, 60_000);
  logger.info('[Warmup] Worker started (every 5 minutes).');
}
