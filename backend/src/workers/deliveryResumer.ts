import { deliveryQueue } from '../services/deliveryQueue';
import { allUserSettings } from '../services/userSettingsStore';
import { logger } from '../utils/logger';

/**
 * Emails can wait hours for the lead's morning. After a restart (a deploy, or
 * Render waking up) the waiting campaigns are picked up again from the
 * saved list. Rows already sent are skipped, as always.
 */
export async function resumeDeliveries() {
  const users = await allUserSettings();
  let count = 0;
  for (const { user_id: userId, settings } of users) {
    const deliveries = (settings?.deliveries || {}) as Record<string, { rows: number[] | null }>;
    for (const [campaignId, entry] of Object.entries(deliveries)) {
      count++;
      const only = Array.isArray(entry?.rows) ? new Set(entry.rows.map(Number)) : undefined;
      try {
        await deliveryQueue.startCampaignDelivery(campaignId, userId, only);
      } catch (err: any) {
        logger.error(`[Delivery] Could not resume campaign ${campaignId}: ${err.message}`);
      }
    }
  }
  if (count) logger.info(`[Delivery] Picked up ${count} campaign(s) with emails waiting to be sent.`);
}

export function startDeliveryResumer() {
  setTimeout(() => void resumeDeliveries().catch((err) => logger.error(`[Delivery] Resume failed: ${err.message}`)), 30_000);
}
