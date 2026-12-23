import { AiLimitError, AiModelsError, aiLimitMessage, explainAiError } from '../services/aiEngine';
import { chromium, Browser, BrowserContext } from 'playwright';
import {
  researchLead,
  generateAndQaEmail,
  serializeResearch,
  deserializeResearch,
} from '../services/outreachEngine';
import { SERVICE_LABELS } from '../services/serviceKnowledge';
import { getSheetLeads, updateSheetRowColumns } from '../services/googleSheetsService';
import { io } from '../index';
import { logger } from '../utils/logger';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';
import { displayName } from '../services/scraperExtraction';

interface JobControl {
  isPaused: boolean;
  isStopped: boolean;
}

const activeJobs = new Map<string, JobControl>();

/** Campaigns whose emails are written as soon as the AI analysis running now finishes. */
const writeAfterAnalysis = new Set<string>();

const hasEmail = (l: any) => l.email && l.email !== 'N/A';
const isContacted = (l: any) => ['Sent', 'Sending', 'Bounced', 'Check Manually'].includes(l.email_status);
/** Leads that still need an email written. */
export const needsWriting = (l: any) => hasEmail(l) && !isContacted(l) && ['', 'Pending', 'Generating', 'Failed'].includes(l.email_generation_status || '');
/** Leads that must be analysed before their email can be written. Failed analyses only when retrying. */
export const needsAnalysis = (l: any, retryFailed: boolean) =>
  hasEmail(l) && ['', 'Pending', 'Analyzing', ...(retryFailed ? ['Failed'] : [])].includes(l.ai_analysis_status || '');

/** After an analysis that was started for writing, write the emails. */
function writeIfAsked(campaignId: string, userId: string) {
  if (!writeAfterAnalysis.delete(campaignId)) return;
  // Automatic campaigns already go on to writing by themselves.
  if (pipelineOrchestrator.getCampaignMode(campaignId, userId) === 'automatic') return;
  setTimeout(() => void runEmailGenerationForCampaign(campaignId, userId), 1000);
}

/** Limits a step to the rows a user picked. The campaign's next step is then not started. */
export interface StageSelection {
  rows: Set<number>;
  onLead?: () => void;
}

export function isAIStageActive(campaignId: string): boolean {
  return activeJobs.has(`${campaignId}-analysis`) || activeJobs.has(`${campaignId}-generation`);
}

function getErrorMessage(error: unknown): string {
  return explainAiError(error);
}

export function stopAIStage(campaignId: string, pauseOnly = false) {
  for (const suffix of ['analysis', 'generation']) {
    const control = activeJobs.get(`${campaignId}-${suffix}`);
    if (!control) continue;
    if (pauseOnly) {
      control.isPaused = true;
    } else {
      control.isStopped = true;
      control.isPaused = false;
    }
  }
}

/**
 * A campaign that stopped because the AI limit was used up carries on by
 * itself once the limit resets (while the server keeps running).
 */
const resumeTimers = new Map<string, NodeJS.Timeout>();
function resumeAfterLimit(key: string, resetAt: number, run: () => void) {
  clearTimeout(resumeTimers.get(key));
  const timer = setTimeout(() => {
    resumeTimers.delete(key);
    run();
  }, Math.max(60_000, resetAt - Date.now() + 60_000));
  timer.unref?.();
  resumeTimers.set(key, timer);
}

export class AIWorker {
  private static isRunning = false;

  public static async startWorker() {
    if (this.isRunning) return;
    this.isRunning = true;
    logger.info('[AIWorker] Background worker initialized.');
  }
}

/**
 * Runs AI Website Analysis for all pending leads in the selected campaign sheet
 */
export async function runAIAnalysisForCampaign(campaignId: string, userId: string, selection?: StageSelection) {
  const controlKey = `${campaignId}-analysis`;
  if (activeJobs.has(controlKey)) {
    logger.warn(`[AIWorker] AI Analysis is already active for campaign ${campaignId}`);
    return;
  }
  const control: JobControl = { isPaused: false, isStopped: false };
  activeJobs.set(controlKey, control);

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let totalLeads = 0;
  let completedCount = 0;
  let failedCount = 0;
  let limit: AiLimitError | null = null;

  try {
    const allLeads = (await getSheetLeads(userId, campaignId)).filter((l) => !selection || selection.rows.has(l.sheet_row_index));
    // Only leads with an email are analysed, so only they count towards this step's progress.
    totalLeads = allLeads.filter(hasEmail).length;
    // ONLY process pending or previously failed leads
    // 'Analyzing' is included: no other job is active here, so such a row was
    // left behind by a restart and would otherwise stay stuck forever.
    const unfinished = allLeads.filter((l) => ['', 'Pending', 'Failed', 'Analyzing'].includes(l.ai_analysis_status || ''));
    // Analysis exists to write an email, so leads without one do not use AI credits.
    const pendingLeads = unfinished.filter((l) => l.email && l.email !== 'N/A');
    for (const lead of unfinished) {
      if (pendingLeads.includes(lead)) continue;
      await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [{ range: 'K', values: [['Skipped']] }]);
    }

    if (!pendingLeads || pendingLeads.length === 0) {
      logger.info(`[AIWorker] No pending leads for AI Analysis in campaign ${campaignId}`);
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'AI Analysis',
        status: 'Completed',
        total: totalLeads,
        completed: totalLeads,
      });
      // Notify orchestrator for potential auto-chaining
      if (!selection) {
        await pipelineOrchestrator.onAIAnalysisCompleted(userId, campaignId);
        writeIfAsked(campaignId, userId);
      }
      return;
    }

    logger.info(`[AIWorker] Starting AI Analysis for ${pendingLeads.length} leads in campaign ${campaignId} (${allLeads.length - totalLeads} without an email skipped)`);
    completedCount = totalLeads - pendingLeads.length;
    pipelineOrchestrator.updateStageState(
      userId,
      campaignId,
      'AI Analysis',
      'running',
      totalLeads,
      completedCount
    );

    // Browser rendering improves the analysis, but it must not be a hard
    // dependency. Some deployment environments do not include Chromium.
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      });
      context = await browser.newContext({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      });
    } catch (browserError: unknown) {
      logger.warn(
        `[AIWorker] Chromium unavailable for campaign ${campaignId}; continuing with previously collected lead text. Error: ${getErrorMessage(browserError)}`
      );
      if (browser) await browser.close().catch(() => undefined);
      browser = null;
      context = null;
    }

    for (const lead of pendingLeads) {
      if (control.isStopped) {
        logger.info(`[AIWorker] AI Analysis stopped by user for campaign ${campaignId}`);
        break;
      }
      if (control.isPaused) {
        logger.info(`[AIWorker] AI Analysis paused by user for campaign ${campaignId}`);
        break;
      }

      // Column AL may contain text captured during lead collection. Use it if
      // live rendering is unavailable or the target site cannot be reached.
      let scrapedText = lead.ai_analysis || '';
      try {
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'K', values: [['Analyzing']] },
        ]);

        if (context && lead.website && lead.website !== 'N/A') {
          const page = await context.newPage();
          try {
            const url = lead.website.startsWith('http') ? lead.website : `https://${lead.website}`;
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
            const renderedText = await page.evaluate(() => document.body?.innerText || '');
            if (renderedText.trim()) scrapedText = renderedText;
          } catch (pageError: unknown) {
            // A slow or blocked website must not fail the whole lead.
            logger.warn(`[AIWorker] Could not open ${lead.website}: ${getErrorMessage(pageError)}`);
          } finally {
            await page.close().catch(() => undefined);
          }
        }

        const bName = displayName(lead.business_name || lead.company_name, lead.website) || 'Business';
        if (!scrapedText.trim()) scrapedText = `Business name: ${bName}. Website: ${lead.website || 'Unavailable'}.`;

        const outreach = pipelineOrchestrator.getCampaignOutreachSettings(campaignId, userId);
        const research = await researchLead(bName, lead.website, scrapedText, {
          userId,
          country: lead.country,
          selectedServices: outreach.selectedServices,
          autoRecommend: outreach.autoRecommend,
          researchDepth: outreach.researchDepth,
        });
        const now = new Date().toISOString();

        // Store the full serialized research profile in Column AL so the Email
        // Generation stage can reuse it without re-researching (idempotency).
        const recLabel =
          research.recommendedService !== 'none' ? SERVICE_LABELS[research.recommendedService] : 'No strong opportunity';
        const summaryLine = `[Opportunity: ${recLabel}] ${research.opportunity || research.serviceReason}`;

        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'K', values: [['Completed']] },
          { range: 'AL', values: [[serializeResearch(research)]] },
          { range: 'AH', values: [[summaryLine]] },
          { range: 'AI', values: [[now]] },
        ]);

        completedCount++;
      } catch (leadError: unknown) {
        // No model can be used at all: stop the step with the reason, the lead is tried again next time.
        if (leadError instanceof AiModelsError) throw leadError;
        if (leadError instanceof AiLimitError) {
          // Not this lead's fault: it goes back to waiting and the step stops here.
          limit = leadError;
          await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [{ range: 'K', values: [['Pending']] }]).catch(() => undefined);
          break;
        }
        failedCount++;
        const message = getErrorMessage(leadError);
        logger.error(`[AIWorker] AI Analysis failed for lead row ${lead.sheet_row_index}: ${message}`);
        try {
          await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
            { range: 'K', values: [['Failed']] },
            { range: 'AH', values: [[`AI Error: ${message}`]] },
          ]);
        } catch (statusError: unknown) {
          logger.error(
            `[AIWorker] Could not record failure for lead row ${lead.sheet_row_index}: ${getErrorMessage(statusError)}`
          );
        }
      }

      selection?.onLead?.();
      pipelineOrchestrator.updateStageState(
        userId,
        campaignId,
        'AI Analysis',
        'running',
        totalLeads,
        completedCount,
        failedCount
      );
    }

    if (limit) {
      const reason = aiLimitMessage(limit.resetAt);
      pipelineOrchestrator.updateStageState(userId, campaignId, 'AI Analysis', 'paused', totalLeads, completedCount, failedCount, 0, selection ? reason : `${reason} This campaign carries on by itself then.`);
      if (!selection) resumeAfterLimit(`${campaignId}-analysis`, limit.resetAt, () => void runAIAnalysisForCampaign(campaignId, userId));
      return;
    }

    if (!control.isStopped && !control.isPaused && completedCount === 0 && failedCount > 0) {
      throw new Error(`AI analysis failed for all ${failedCount} leads. Check GROQ_API_KEY and the error column in the sheet.`);
    }

    if (!control.isStopped && !control.isPaused) {
      logger.info(`[AIWorker] AI Analysis completed successfully for campaign ${campaignId}`);
      pipelineOrchestrator.updateStageState(
        userId,
        campaignId,
        'AI Analysis',
        'completed',
        totalLeads,
        completedCount,
        failedCount
      );

      // Notify orchestrator
      if (!selection) {
        await pipelineOrchestrator.onAIAnalysisCompleted(userId, campaignId);
        writeIfAsked(campaignId, userId);
      }
    }
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    logger.error(`[AIWorker] Error during AI Analysis for campaign ${campaignId}: ${message}`);
    pipelineOrchestrator.updateStageState(
      userId,
      campaignId,
      'AI Analysis',
      'failed',
      totalLeads,
      completedCount,
      Math.max(failedCount, 1),
      0,
      message
    );
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    activeJobs.delete(controlKey);
  }
}

/**
 * Runs Personalized Email Generation for all pending leads in the selected campaign sheet
 */
/**
 * Writes the emails. With `prepare` (a person pressed the button), leads that
 * are not analysed yet are analysed first (failed ones are tried again), and
 * the writing follows by itself. Returns what was started.
 */
export async function runEmailGenerationForCampaign(
  campaignId: string,
  userId: string,
  selection?: StageSelection,
  options: { prepare?: boolean } = {},
): Promise<{ analysingFirst: number; waitingForAnalysis: boolean } | void> {
  const controlKey = `${campaignId}-generation`;
  if (activeJobs.has(controlKey)) {
    logger.warn(`[AIWorker] Email Generation is already active for campaign ${campaignId}`);
    return;
  }

  if (options.prepare && !selection) {
    // Analysis running already: write when it finishes.
    if (activeJobs.has(`${campaignId}-analysis`)) {
      writeAfterAnalysis.add(campaignId);
      return { analysingFirst: 0, waitingForAnalysis: true };
    }
    const leads = await getSheetLeads(userId, campaignId);
    const toAnalyse = leads.filter((l) => needsWriting(l) && needsAnalysis(l, true));
    if (toAnalyse.length) {
      writeAfterAnalysis.add(campaignId);
      // Failed analyses are tried again: put them back to pending first.
      for (const lead of toAnalyse.filter((l) => l.ai_analysis_status === 'Failed')) {
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [{ range: 'K', values: [['Pending']] }]);
      }
      void runAIAnalysisForCampaign(campaignId, userId);
      return { analysingFirst: toAnalyse.length, waitingForAnalysis: false };
    }
  }
  const control: JobControl = { isPaused: false, isStopped: false };
  activeJobs.set(controlKey, control);

  try {
    const allLeads = (await getSheetLeads(userId, campaignId)).filter((l) => !selection || selection.rows.has(l.sheet_row_index));
    // ONLY process leads whose email generation is Pending or Failed, with valid email
    // Only analysed leads are written; the others wait for their analysis (nothing is marked failed).
    const pendingLeads = allLeads.filter(
      (l) =>
        l.ai_analysis_status === 'Completed' &&
        l.email &&
        l.email !== 'N/A' &&
        // Terminal states are skipped for idempotency. 'Manual Review' means the
        // pipeline deliberately produced no send-ready email (no opportunity or
        // failed QA) — do not regenerate unless explicitly reset to Pending.
        l.email_generation_status !== 'Ready' &&
        l.email_generation_status !== 'Manual Review' &&
        // 'Generating' rows were left behind by a restart.
        (['Pending', 'Generating'].includes(l.email_generation_status) ||
          l.email_generation_status === 'Failed' ||
          !l.email_generation_status)
    );

    if (!pendingLeads || pendingLeads.length === 0) {
      logger.info(`[AIWorker] No pending leads for Email Generation in campaign ${campaignId}`);
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'Email Generation',
        status: 'Completed',
        total: allLeads.filter(hasEmail).length,
        completed: allLeads.filter(hasEmail).length,
      });
      // Notify orchestrator for potential auto-chaining
      if (!selection) await pipelineOrchestrator.onEmailGenerationCompleted(userId, campaignId);
      return;
    }

    const totalValid = allLeads.filter((l) => l.email && l.email !== 'N/A').length;
    let completedCount = totalValid - pendingLeads.length;
    let limit: AiLimitError | null = null;

    logger.info(`[AIWorker] Starting Email Generation for ${pendingLeads.length} leads in campaign ${campaignId}`);
    io.to(userId).emit('campaign:progress', {
      campaignId,
      stage: 'Email Generation',
      status: 'Running',
      total: totalValid,
      completed: completedCount,
    });

    for (const lead of pendingLeads) {
      if (control.isStopped) {
        logger.info(`[AIWorker] Email Generation stopped by user for campaign ${campaignId}`);
        break;
      }
      if (control.isPaused) {
        logger.info(`[AIWorker] Email Generation paused by user for campaign ${campaignId}`);
        break;
      }

      // Set status to Generating (Column L)
      await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
        { range: 'L', values: [['Generating']] },
      ]);

      try {
        const research = deserializeResearch(lead.ai_analysis || '');

        // No research profile => AI Analysis hasn't run for this lead. Skip
        // rather than fabricate an email from nothing.
        if (!research) {
          await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
            { range: 'L', values: [['Failed']] },
            { range: 'AH', values: [['Generation skipped: run AI Analysis first (no research profile).']] },
          ]);
          continue;
        }

        const emailContent = await generateAndQaEmail(research, {
          userId,
          campaignId,
          rowIndex: lead.sheet_row_index,
          contactName: lead.contact_name,
        });
        const now = new Date().toISOString();

        // Emails that found no strong opportunity, or failed QA, are held for
        // manual review instead of being marked send-ready.
        if (!emailContent.body || emailContent.qualityStatus === 'MANUAL_REVIEW') {
          await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
            { range: 'L', values: [['Manual Review']] },
            { range: 'AJ', values: [[emailContent.subject]] },
            { range: 'AK', values: [[emailContent.body]] },
            { range: 'AH', values: [[`QA: ${emailContent.qualityStatus} — ${emailContent.qualityReason}`]] },
            { range: 'AI', values: [[now]] },
          ]);
          completedCount++;
          continue;
        }

        // Update Email Generation Status (L) to Ready, write Subject (AJ) and Body (AK)
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'L', values: [['Ready']] },
          { range: 'AJ', values: [[emailContent.subject]] },
          { range: 'AK', values: [[emailContent.body]] },
          { range: 'AH', values: [[`QA: ${emailContent.qualityStatus} — ${emailContent.qualityReason}`]] },
          { range: 'AI', values: [[now]] },
        ]);

        completedCount++;
        io.to(userId).emit('campaign:progress', {
          campaignId,
          stage: 'Email Generation',
          status: 'Running',
          total: totalValid,
          completed: completedCount,
        });
      } catch (err: any) {
        if (err instanceof AiModelsError) throw err;
        if (err instanceof AiLimitError) {
          limit = err;
          await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [{ range: 'L', values: [['Pending']] }]).catch(() => undefined);
          break;
        }
        const message = getErrorMessage(err);
        logger.error(`[AIWorker] Email Generation failed for lead row ${lead.sheet_row_index}: ${message}`);
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'L', values: [['Failed']] },
          { range: 'AH', values: [[`Writing failed: ${message}`]] },
        ]);
      } finally {
        selection?.onLead?.();
      }
    }

    if (limit) {
      const reason = aiLimitMessage(limit.resetAt);
      pipelineOrchestrator.updateStageState(userId, campaignId, 'Email Generation', 'paused', totalValid, completedCount, 0, 0, selection ? reason : `${reason} This campaign carries on by itself then.`);
      if (!selection) resumeAfterLimit(`${campaignId}-generation`, limit.resetAt, () => void runEmailGenerationForCampaign(campaignId, userId));
      return;
    }

    if (!control.isStopped && !control.isPaused) {
      logger.info(`[AIWorker] Email Generation completed successfully for campaign ${campaignId}`);
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'Email Generation',
        status: 'Completed',
        total: totalValid,
        completed: completedCount,
      });

      // Notify orchestrator
      if (!selection) await pipelineOrchestrator.onEmailGenerationCompleted(userId, campaignId);
    }
  } catch (err: any) {
    const message = getErrorMessage(err);
    logger.error(`[AIWorker] Error during Email Generation for campaign ${campaignId}: ${message}`);
    pipelineOrchestrator.updateStageState(userId, campaignId, 'Email Generation', 'failed', 0, 0, 1, 0, message);
  } finally {
    activeJobs.delete(controlKey);
  }
}
