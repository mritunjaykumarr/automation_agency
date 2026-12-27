import { notify } from './pushService';
import { io } from '../index';
import { logger } from '../utils/logger';
import { runAIAnalysisForCampaign, runEmailGenerationForCampaign, stopAIStage } from '../workers/aiWorker';
import { deliveryQueue } from './deliveryQueue';
import { getSheetLeads, invalidateSheetCache } from './googleSheetsService';
import { accountSendingTracker } from './accountSendingTracker';
import { loadUserSettings, saveUserSettings } from './userSettingsStore';

import { ServiceKey } from './serviceKnowledge';

export type AutomationMode = 'automatic' | 'manual';

export interface CampaignOutreachSettings {
  selectedServices: ServiceKey[];
  autoRecommend: boolean;
  researchDepth: 'standard' | 'deep';
}

export interface StageState {
  campaignId: string;
  stage: string;
  status: 'idle' | 'running' | 'paused' | 'stopped' | 'completed' | 'failed' | 'blocked_limit';
  total: number;
  completed: number;
  failed: number;
  blocked: number;
  reason?: string | undefined;
  updatedAt: string;
}

class PipelineOrchestrator {
  // Global user mode preference (default: 'automatic')
  private userModes = new Map<string, AutomationMode>();
  // Campaign-specific mode override
  private campaignModes = new Map<string, AutomationMode>();
  // Active stage states
  private stageStates = new Map<string, StageState>();
  // Per-campaign outreach settings (selected services, auto-recommend, depth)
  private campaignOutreach = new Map<string, CampaignOutreachSettings>();
  // Per-user default outreach settings, captured at "Start Workflow" time before
  // the campaign sheet (and its id) exists.
  private userOutreachDefaults = new Map<string, CampaignOutreachSettings>();

  // Users whose saved automation mode has been read from the database
  private loadedUsers = new Set<string>();

  /**
   * Reads the saved automation modes once per server start. When they cannot be
   * read, 'manual' is used: a restart must never turn on sending for someone
   * who had switched it off.
   */
  public async ensureLoaded(userId: string) {
    if (this.loadedUsers.has(userId)) return;
    const saved = await loadUserSettings(userId);
    if (this.loadedUsers.has(userId)) return;
    if (saved === null) {
      if (!this.userModes.has(userId)) this.userModes.set(userId, 'manual');
      return;
    }
    this.loadedUsers.add(userId);
    if (saved.automationMode) this.userModes.set(userId, saved.automationMode);
    for (const [id, mode] of Object.entries(saved.campaignModes || {})) {
      if (!this.campaignModes.has(id)) this.campaignModes.set(id, mode as AutomationMode);
    }
  }

  /** Stores the user's chosen service directions from the Start Workflow modal. */
  public setUserOutreachDefaults(userId: string, settings: CampaignOutreachSettings) {
    this.userOutreachDefaults.set(userId, settings);
    logger.info(
      `[PipelineOrchestrator] User ${userId} outreach defaults: services=[${settings.selectedServices.join(
        ', '
      )}] auto=${settings.autoRecommend} depth=${settings.researchDepth}`
    );
  }

  /** Stores the service-selection settings chosen when starting a workflow. */
  public setCampaignOutreachSettings(campaignId: string, settings: CampaignOutreachSettings) {
    this.campaignOutreach.set(campaignId, settings);
    logger.info(
      `[PipelineOrchestrator] Campaign ${campaignId} outreach settings: services=[${settings.selectedServices.join(
        ', '
      )}] auto=${settings.autoRecommend} depth=${settings.researchDepth}`
    );
  }

  /**
   * Returns outreach settings for a campaign. Precedence: explicit per-campaign
   * setting → the user's Start-Workflow default → auto-recommend everything.
   */
  public getCampaignOutreachSettings(campaignId: string, userId?: string): CampaignOutreachSettings {
    return (
      this.campaignOutreach.get(campaignId) ||
      (userId ? this.userOutreachDefaults.get(userId) : undefined) || {
        selectedServices: [],
        autoRecommend: true,
        researchDepth: 'standard',
      }
    );
  }

  /**
   * Sets automation mode for a user
   */
  public setUserMode(userId: string, mode: AutomationMode) {
    this.userModes.set(userId, mode);
    void saveUserSettings(userId, { automationMode: mode });
    logger.info(`[PipelineOrchestrator] User ${userId} automation mode set to: ${mode}`);
    io.to(userId).emit('automation:mode_updated', { userId, mode });
  }

  /**
   * Gets automation mode for a user (default: 'automatic')
   */
  public getUserMode(userId: string): AutomationMode {
    return this.userModes.get(userId) || 'automatic';
  }

  /**
   * Sets automation mode for a specific campaign
   */
  public setCampaignMode(campaignId: string, mode: AutomationMode, userId?: string) {
    this.campaignModes.set(campaignId, mode);
    logger.info(`[PipelineOrchestrator] Campaign ${campaignId} automation mode set to: ${mode}`);
    if (userId) {
      void this.saveCampaignMode(userId, campaignId, mode);
      io.to(userId).emit('campaign:mode_updated', { campaignId, mode });
    }
  }

  private async saveCampaignMode(userId: string, campaignId: string, mode: AutomationMode) {
    const saved = await loadUserSettings(userId);
    if (saved) await saveUserSettings(userId, { campaignModes: { ...(saved.campaignModes || {}), [campaignId]: mode } });
  }

  /**
   * Gets automation mode for a specific campaign (falls back to user mode or 'automatic')
   */
  public getCampaignMode(campaignId: string, userId?: string): AutomationMode {
    if (this.campaignModes.has(campaignId)) {
      return this.campaignModes.get(campaignId)!;
    }
    if (userId && this.userModes.has(userId)) {
      return this.userModes.get(userId)!;
    }
    return 'automatic';
  }

  /**
   * Get current stage state for a campaign
   */
  public getStageState(campaignId: string): StageState | undefined {
    return this.stageStates.get(campaignId);
  }

  /**
   * Updates and broadcasts a stage progress update
   */
  public updateStageState(
    userId: string,
    campaignId: string,
    stage: string,
    status: StageState['status'],
    total: number,
    completed: number,
    failed = 0,
    blocked = 0,
    reason?: string
  ) {
    // "Finished" and "paused" updates carry no counts: keep the ones already known.
    const previous = this.stageStates.get(campaignId);
    if (total === 0 && completed === 0 && previous?.stage === stage) {
      ({ total, completed } = previous);
      failed = failed || previous.failed;
    }
    const state: StageState = {
      campaignId,
      stage,
      status,
      total,
      completed,
      failed,
      blocked,
      reason,
      updatedAt: new Date().toISOString(),
    };
    this.stageStates.set(campaignId, state);
    io.to(userId).emit('campaign:progress', state);

    // A phone notification when a step needs the person or has finished writing.
    if (previous?.status !== status || previous?.stage !== stage) {
      if (status === 'completed' && stage === 'Email Generation') {
        notify(userId, { title: 'Emails written', body: `${completed} ${completed === 1 ? 'email is' : 'emails are'} written. Some may need your review before they go out.`, tag: `written-${campaignId}` });
      } else if (status === 'paused' && reason && /limit/i.test(reason)) {
        notify(userId, { title: 'AI paused', body: reason.slice(0, 160), tag: 'ai-limit' });
      } else if (status === 'failed' && reason) {
        notify(userId, { title: `${stage} stopped`, body: reason.slice(0, 160), tag: `failed-${campaignId}` });
      }
    }
  }

  // ==========================================
  // STAGE COMPLETION HANDLERS & AUTO-CHAINING
  // ==========================================

  /**
   * Called when scraping finishes for a campaign
   */
  public async onScrapingCompleted(userId: string, campaignId: string, spreadsheetId?: string) {
    const targetCampaignId = spreadsheetId || campaignId;
    logger.info(`[PipelineOrchestrator] Scraping completed for campaign ${targetCampaignId}.`);

    if (this.stageStates.get(targetCampaignId)?.status === 'stopped') return;

    await this.ensureLoaded(userId);
    const mode = this.getCampaignMode(targetCampaignId, userId);
    this.updateStageState(userId, targetCampaignId, 'Scraping', 'completed', 0, 0);

    if (mode === 'automatic') {
      logger.info(`[PipelineOrchestrator] Automatic mode: triggering AI Analysis for ${targetCampaignId}`);
      setTimeout(() => {
        runAIAnalysisForCampaign(targetCampaignId, userId);
      }, 1000);
    } else {
      logger.info(`[PipelineOrchestrator] Manual mode: Scraping completed. Awaiting user action for AI Analysis.`);
      io.to(userId).emit('campaign:manual_prompt', {
        campaignId: targetCampaignId,
        currentStage: 'Scraping',
        nextStage: 'AI Analysis',
        message: 'Scraping Completed. Click [Run AI Analysis] to proceed.',
      });
    }
  }

  /**
   * Called when AI Analysis completes for a campaign
   */
  public async onAIAnalysisCompleted(userId: string, campaignId: string) {
    logger.info(`[PipelineOrchestrator] AI Analysis completed for campaign ${campaignId}.`);

    if (this.stageStates.get(campaignId)?.status === 'stopped') return;

    await this.ensureLoaded(userId);
    const mode = this.getCampaignMode(campaignId, userId);
    this.updateStageState(userId, campaignId, 'AI Analysis', 'completed', 0, 0);

    if (mode === 'automatic') {
      logger.info(`[PipelineOrchestrator] Automatic mode: triggering Email Generation for ${campaignId}`);
      setTimeout(() => {
        runEmailGenerationForCampaign(campaignId, userId);
      }, 1000);
    } else {
      logger.info(`[PipelineOrchestrator] Manual mode: AI Analysis completed. Awaiting user action for Email Generation.`);
      io.to(userId).emit('campaign:manual_prompt', {
        campaignId,
        currentStage: 'AI Analysis',
        nextStage: 'Email Generation',
        message: 'AI Analysis Completed. Click [Generate Emails] to proceed.',
      });
    }
  }

  /**
   * Called when Email Generation completes for a campaign
   */
  public async onEmailGenerationCompleted(userId: string, campaignId: string) {
    logger.info(`[PipelineOrchestrator] Email Generation completed for campaign ${campaignId}.`);

    if (this.stageStates.get(campaignId)?.status === 'stopped') return;

    await this.ensureLoaded(userId);
    const mode = this.getCampaignMode(campaignId, userId);
    this.updateStageState(userId, campaignId, 'Email Generation', 'completed', 0, 0);

    if (mode === 'automatic') {
      logger.info(`[PipelineOrchestrator] Automatic mode: triggering Email Campaign for ${campaignId}`);
      setTimeout(() => {
        deliveryQueue.startCampaignDelivery(campaignId, userId);
      }, 1000);
    } else {
      logger.info(`[PipelineOrchestrator] Manual mode: Emails Ready. Awaiting user action for Email Campaign.`);
      io.to(userId).emit('campaign:manual_prompt', {
        campaignId,
        currentStage: 'Email Generation',
        nextStage: 'Email Campaign',
        message: 'Emails Ready. Click [Run Email Campaign] to start sending.',
      });
    }
  }

  /**
   * Called when Email Campaign is paused or hit Gmail sending limits
   */
  public onEmailSendingLimitHit(userId: string, campaignId: string, reason: string, sent: number, remaining: number) {
    logger.warn(`[PipelineOrchestrator] Email sending paused for ${campaignId}: ${reason}`);
    this.updateStageState(userId, campaignId, 'Email Campaign', 'blocked_limit', sent + remaining, sent, 0, remaining, reason);
    notify(userId, { title: 'Daily sending limit reached', body: remaining ? `${remaining} more ${remaining === 1 ? 'email waits' : 'emails wait'} for tomorrow.` : 'Sending is paused until tomorrow.', tag: 'limit' });
    io.to(userId).emit('email:limit_reached', {
      campaignId,
      status: 'Paused',
      reason,
      sent,
      remaining,
      message: 'Gmail sending limit reached. Sending paused to protect your account.',
    });

    // In automatic mode the rest goes out by itself when the 24 hours are over.
    if (remaining > 0 && this.getCampaignMode(campaignId, userId) === 'automatic') {
      accountSendingTracker.scheduleAutoResume(campaignId, userId, () => {
        void deliveryQueue.startCampaignDelivery(campaignId, userId);
      });
    }
  }

  // ==========================================
  // STAGE PAUSE / STOP / RESUME CONTROLS
  // ==========================================

  /**
   * Pauses an actively running stage
   */
  public async pauseStage(campaignId: string, stage: string, userId: string): Promise<{ success: boolean; message: string }> {
    logger.info(`[PipelineOrchestrator] Pausing stage ${stage} for campaign ${campaignId}`);

    if (stage === 'AI Analysis' || stage === 'Email Generation') {
      stopAIStage(campaignId, true); // true = paused
      this.updateStageState(userId, campaignId, stage, 'paused', 0, 0);
      return { success: true, message: `${stage} paused successfully.` };
    }

    if (stage === 'Email Campaign') {
      accountSendingTracker.cancelScheduledResume(campaignId);
      deliveryQueue.pauseCampaign(campaignId, userId);
      this.updateStageState(userId, campaignId, stage, 'paused', 0, 0);
      return { success: true, message: 'Email Campaign paused successfully.' };
    }

    return { success: false, message: `Stage ${stage} does not support pause.` };
  }

  /**
   * Stops an actively running stage completely (PRESERVES completed records, NEVER triggers next stage)
   */
  public async stopStage(campaignId: string, stage: string, userId: string): Promise<{ success: boolean; message: string }> {
    logger.info(`[PipelineOrchestrator] Stopping stage ${stage} for campaign ${campaignId}`);

    if (stage === 'AI Analysis' || stage === 'Email Generation') {
      stopAIStage(campaignId, false); // false = stopped completely
      this.updateStageState(userId, campaignId, stage, 'stopped', 0, 0);
      return { success: true, message: `${stage} stopped successfully.` };
    }

    if (stage === 'Email Campaign') {
      accountSendingTracker.cancelScheduledResume(campaignId);
      deliveryQueue.stopCampaign(campaignId, userId);
      this.updateStageState(userId, campaignId, stage, 'stopped', 0, 0);
      return { success: true, message: 'Email Campaign stopped successfully.' };
    }

    return { success: false, message: `Stage ${stage} does not support stop.` };
  }

  /**
   * Resumes a paused/stopped stage, processing ONLY uncompleted/pending records
   */
  public async resumeStage(
    campaignId: string,
    stage: string,
    userId: string,
    options?: { force?: boolean; scheduleLater?: boolean }
  ): Promise<{ success: boolean; message: string }> {
    logger.info(`[PipelineOrchestrator] Resuming stage ${stage} for campaign ${campaignId}`);

    if (stage === 'AI Analysis') {
      runAIAnalysisForCampaign(campaignId, userId);
      return { success: true, message: 'AI Analysis resumed for pending leads.' };
    }

    if (stage === 'Email Generation') {
      runEmailGenerationForCampaign(campaignId, userId);
      return { success: true, message: 'Email Generation resumed for pending leads.' };
    }

    if (stage === 'Email Campaign') {
      if (options?.force) {
        accountSendingTracker.resetCooldown(userId);
        deliveryQueue.startCampaignDelivery(campaignId, userId);
        return { success: true, message: 'Cooldown reset and Email Campaign resumed immediately.' };
      }

      const config = await accountSendingTracker.getAccountConfig(userId);
      const check = accountSendingTracker.canSend(config);

      if (!check.allowed) {
        accountSendingTracker.scheduleAutoResume(campaignId, userId, () => {
          deliveryQueue.startCampaignDelivery(campaignId, userId);
        });
        const resumeTimeStr = config.nextAvailableTime ? new Date(config.nextAvailableTime).toLocaleTimeString() : 'cooldown end';
        this.updateStageState(
          userId,
          campaignId,
          'Email Campaign',
          'paused',
          0,
          0,
          0,
          0,
          `Auto-resume scheduled for ${resumeTimeStr}`
        );
        return {
          success: true,
          message: `Campaign scheduled to auto-resume at ${config.nextAvailableTime || 'tomorrow'}.`,
        };
      }

      deliveryQueue.startCampaignDelivery(campaignId, userId);
      return { success: true, message: 'Email Campaign resumed for pending leads.' };
    }

    return { success: false, message: `Unknown stage ${stage} to resume.` };
  }
}

export const pipelineOrchestrator = new PipelineOrchestrator();
