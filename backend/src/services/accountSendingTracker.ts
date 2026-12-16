import { loadUserSettings, saveUserSettings } from './userSettingsStore';
import { logger } from '../utils/logger';
import { io } from '../index';

export interface AccountSendingConfig {
  userId: string;
  gmailEmail?: string | undefined;
  dailyLimit: number;          // Default: 5
  sendDelaySeconds: number;    // Default: 30
  cooldownHours: number;       // Default: 24
  emailsSentToday: number;
  windowStartTime?: string | undefined; // first email of the current 24 hours
  lastSentTime?: string | undefined;
  cooldownStartTime?: string | undefined;
  nextAvailableTime?: string | undefined;
  isCooldownActive: boolean;
  currentSendingStatus: 'idle' | 'sending' | 'cooldown_active' | 'daily_limit_reached' | 'paused' | 'stopped' | 'blocked_api_limit';
}

class AccountSendingTracker {
  // In-memory store per user ID
  private trackerMap = new Map<string, AccountSendingConfig>();

  private defaultConfig(userId: string): AccountSendingConfig {
    const number = (value: string | undefined, fallback: number) => {
      const parsed = parseInt(value || '', 10);
      return parsed > 0 ? parsed : fallback;
    };
    return {
      userId,
      dailyLimit: number(process.env.DEFAULT_DAILY_LIMIT || process.env.DAILY_EMAIL_LIMIT, 5),
      sendDelaySeconds: number(process.env.EMAIL_SEND_DELAY_SECONDS, 30),
      cooldownHours: 24,
      emailsSentToday: 0,
      isCooldownActive: false,
      currentSendingStatus: 'idle',
    };
  }

  private persist(config: AccountSendingConfig) {
    const { dailyLimit, sendDelaySeconds, cooldownHours, emailsSentToday, windowStartTime, lastSentTime, cooldownStartTime, nextAvailableTime, isCooldownActive } = config;
    void saveUserSettings(config.userId, {
      sending: { dailyLimit, sendDelaySeconds, cooldownHours, emailsSentToday, windowStartTime, lastSentTime, cooldownStartTime, nextAvailableTime, isCooldownActive },
    });
  }

  /**
   * Initializes or fetches tracker for a user
   */
  public async getAccountConfig(userId: string): Promise<AccountSendingConfig> {
    let config = this.trackerMap.get(userId);

    if (!config) {
      // Default configuration
      config = this.defaultConfig(userId);

      // Load what was saved before the last restart. Without this, every restart
      // set "sent today" back to 0 and the daily limit could be exceeded.
      const saved = (await loadUserSettings(userId))?.sending;
      const alreadyLoaded = this.trackerMap.get(userId);
      if (alreadyLoaded) return alreadyLoaded;
      if (saved) Object.assign(config, saved, { userId });

      this.trackerMap.set(userId, config);
    }

    // Evaluate cooldown expiry if active
    this.evaluateCooldown(config);
    return config;
  }

  /**
   * Updates configurable settings (delay, daily limit) for a user
   */
  public updateSettings(
    userId: string,
    updates: { dailyLimit?: number | undefined; sendDelaySeconds?: number | undefined; cooldownHours?: number | undefined }
  ): AccountSendingConfig {
    const config = this.trackerMap.get(userId) || this.defaultConfig(userId);

    if (typeof updates.dailyLimit === 'number' && updates.dailyLimit > 0) {
      config.dailyLimit = updates.dailyLimit;
      if (config.dailyLimit > config.emailsSentToday) {
        config.isCooldownActive = false;
        config.cooldownStartTime = undefined;
        config.nextAvailableTime = undefined;
        config.currentSendingStatus = 'idle';
      }
    }
    if (typeof updates.sendDelaySeconds === 'number' && updates.sendDelaySeconds >= 1) {
      config.sendDelaySeconds = updates.sendDelaySeconds;
    }
    if (typeof updates.cooldownHours === 'number' && updates.cooldownHours > 0) {
      config.cooldownHours = updates.cooldownHours;
    }

    this.evaluateCooldown(config);
    this.trackerMap.set(userId, config);
    this.broadcastUpdate(userId, config);
    return config;
  }

  /**
   * Resets active cooldown and emails sent counter immediately (for manual user override or testing)
   */
  public resetCooldown(userId: string): AccountSendingConfig {
    const config = this.trackerMap.get(userId) || this.defaultConfig(userId);

    config.emailsSentToday = 0;
    config.windowStartTime = undefined;
    config.isCooldownActive = false;
    config.cooldownStartTime = undefined;
    config.nextAvailableTime = undefined;
    config.currentSendingStatus = 'idle';

    this.trackerMap.set(userId, config);
    this.broadcastUpdate(userId, config);
    logger.info(`[AccountTracker] Manual reset of sending limits and cooldown for user ${userId}`);
    return config;
  }

  // Active scheduled resume timers per campaign
  private resumeTimers = new Map<string, NodeJS.Timeout>();

  /**
   * Schedules campaign resumption automatically when the 24h cooldown expires
   */
  public scheduleAutoResume(campaignId: string, userId: string, callback: () => void) {
    const config = this.trackerMap.get(userId);
    const msUntilExpiry = config?.nextAvailableTime
      ? Math.max(1000, new Date(config.nextAvailableTime).getTime() - Date.now())
      : 5000;

    if (this.resumeTimers.has(campaignId)) {
      clearTimeout(this.resumeTimers.get(campaignId)!);
    }

    logger.info(`[AccountTracker] Auto-resume scheduled for campaign ${campaignId} in ${Math.round(msUntilExpiry / 1000)} seconds.`);

    const timer = setTimeout(() => {
      this.resumeTimers.delete(campaignId);
      logger.info(`[AccountTracker] Cooldown ended: Auto-resuming campaign ${campaignId}.`);
      if (config) {
        config.isCooldownActive = false;
        config.emailsSentToday = 0;
        config.windowStartTime = undefined;
        config.cooldownStartTime = undefined;
        config.nextAvailableTime = undefined;
        config.currentSendingStatus = 'idle';
        this.broadcastUpdate(userId, config);
      }
      callback();
    }, Math.min(msUntilExpiry, 2147483647));

    this.resumeTimers.set(campaignId, timer);
  }

  public cancelScheduledResume(campaignId: string) {
    if (this.resumeTimers.has(campaignId)) {
      clearTimeout(this.resumeTimers.get(campaignId)!);
      this.resumeTimers.delete(campaignId);
    }
  }

  /**
   * Checks if an account is allowed to send an email right now
   */
  public canSend(config: AccountSendingConfig): { allowed: boolean; reason?: string } {
    this.evaluateCooldown(config);

    if (config.isCooldownActive) {
      return {
        allowed: false,
        reason: `Account is in a 24-hour safety cooldown. Next available sending time: ${config.nextAvailableTime || 'Tomorrow'}.`,
      };
    }

    if (config.emailsSentToday >= config.dailyLimit) {
      this.triggerCooldown(config);
      return {
        allowed: false,
        reason: `Account reached daily sending limit of ${config.dailyLimit} emails. 24-hour safety cooldown started.`,
      };
    }

    return { allowed: true };
  }

  /**
   * Records a successful email send for an account
   */
  public recordSend(config: AccountSendingConfig): { reachedLimit: boolean } {
    this.evaluateCooldown(config);
    config.emailsSentToday++;
    config.lastSentTime = new Date().toISOString();
    config.windowStartTime ??= config.lastSentTime;
    logger.info(`[AccountTracker] User ${config.userId} sent email (${config.emailsSentToday}/${config.dailyLimit})`);

    let reachedLimit = false;
    if (config.emailsSentToday >= config.dailyLimit) {
      this.triggerCooldown(config);
      reachedLimit = true;
    } else {
      config.currentSendingStatus = 'sending';
    }

    this.broadcastUpdate(config.userId, config);
    return { reachedLimit };
  }

  /**
   * Triggers the 24-hour cooldown
   */
  public triggerCooldown(config: AccountSendingConfig) {
    const now = new Date();
    const cooldownEnd = new Date(now.getTime() + config.cooldownHours * 60 * 60 * 1000);

    config.isCooldownActive = true;
    config.cooldownStartTime = now.toISOString();
    config.nextAvailableTime = cooldownEnd.toISOString();
    config.currentSendingStatus = 'daily_limit_reached';

    logger.warn(
      `[AccountTracker] 24-hour cooldown initiated for ${config.userId}. Next available: ${config.nextAvailableTime}`
    );

    this.broadcastUpdate(config.userId, config);
  }

  /**
   * Evaluates if active cooldown has expired
   */
  private evaluateCooldown(config: AccountSendingConfig) {
    // Below the limit the counter used to grow for days until it hit the limit.
    const windowAge = config.windowStartTime ? Date.now() - new Date(config.windowStartTime).getTime() : 0;
    if (!config.isCooldownActive && windowAge >= 24 * 60 * 60 * 1000) {
      config.emailsSentToday = 0;
      config.windowStartTime = undefined;
      this.broadcastUpdate(config.userId, config);
    }
    if (config.isCooldownActive && config.nextAvailableTime) {
      const now = Date.now();
      const expiry = new Date(config.nextAvailableTime).getTime();

      if (now >= expiry) {
        logger.info(`[AccountTracker] 24-hour cooldown expired for ${config.userId}. Resetting daily counter.`);
        config.isCooldownActive = false;
        config.emailsSentToday = 0;
        config.windowStartTime = undefined;
        config.cooldownStartTime = undefined;
        config.nextAvailableTime = undefined;
        config.currentSendingStatus = 'idle';
        this.broadcastUpdate(config.userId, config);
      }
    }
  }

  /**
   * Updates sending status
   */
  public setStatus(config: AccountSendingConfig, status: AccountSendingConfig['currentSendingStatus']) {
    config.currentSendingStatus = status;
    this.broadcastUpdate(config.userId, config);
  }

  /**
   * Broadcasts account sending status to user
   */
  private broadcastUpdate(userId: string, config: AccountSendingConfig) {
    this.persist(config);
    io.to(userId).emit('account:sending_config_updated', {
      gmailAccount: config.gmailEmail || 'Authenticated Gmail Account',
      emailsSentToday: config.emailsSentToday,
      dailyLimit: config.dailyLimit,
      remainingDailyLimit: Math.max(0, config.dailyLimit - config.emailsSentToday),
      sendDelaySeconds: config.sendDelaySeconds,
      cooldownStatus: config.isCooldownActive ? 'Active' : 'Inactive',
      cooldownStartTime: config.cooldownStartTime,
      nextAvailableTime: config.nextAvailableTime || 'Available Now',
      isCooldownActive: config.isCooldownActive,
      currentSendingStatus: config.currentSendingStatus,
    });
  }
}

export const accountSendingTracker = new AccountSendingTracker();
