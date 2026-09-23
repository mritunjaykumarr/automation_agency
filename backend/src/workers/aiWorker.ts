import { chromium, Browser } from 'playwright';
import { analyzeWebsite, generateEmailFromAnalysis } from '../services/aiEngine';
import { getSheetLeads, updateSheetRowColumns } from '../services/googleSheetsService';
import { io } from '../index';
import { logger } from '../utils/logger';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';

interface JobControl {
  isPaused: boolean;
  isStopped: boolean;
}

const activeJobs = new Map<string, JobControl>();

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
export async function runAIAnalysisForCampaign(campaignId: string, userId: string) {
  const controlKey = `${campaignId}-analysis`;
  if (activeJobs.has(controlKey)) {
    logger.warn(`[AIWorker] AI Analysis is already active for campaign ${campaignId}`);
    return;
  }
  const control: JobControl = { isPaused: false, isStopped: false };
  activeJobs.set(controlKey, control);

  let browser: Browser | null = null;

  try {
    const allLeads = await getSheetLeads(userId, campaignId);
    // ONLY process pending or previously failed leads
    const pendingLeads = allLeads.filter(
      (l) => l.ai_analysis_status === 'Pending' || l.ai_analysis_status === 'Failed' || !l.ai_analysis_status
    );

    if (!pendingLeads || pendingLeads.length === 0) {
      logger.info(`[AIWorker] No pending leads for AI Analysis in campaign ${campaignId}`);
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'AI Analysis',
        status: 'Completed',
        total: allLeads.length,
        completed: allLeads.length,
      });
      // Notify orchestrator for potential auto-chaining
      await pipelineOrchestrator.onAIAnalysisCompleted(userId, campaignId);
      return;
    }

    logger.info(`[AIWorker] Starting AI Analysis for ${pendingLeads.length} leads in campaign ${campaignId}`);
    io.to(userId).emit('campaign:progress', {
      campaignId,
      stage: 'AI Analysis',
      status: 'Running',
      total: allLeads.length,
      completed: allLeads.length - pendingLeads.length,
    });

    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    });

    let completedCount = allLeads.length - pendingLeads.length;

    for (const lead of pendingLeads) {
      if (control.isStopped) {
        logger.info(`[AIWorker] AI Analysis stopped by user for campaign ${campaignId}`);
        break;
      }
      if (control.isPaused) {
        logger.info(`[AIWorker] AI Analysis paused by user for campaign ${campaignId}`);
        break;
      }

      // Mark status as Analyzing (Column K)
      await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
        { range: 'K', values: [['Analyzing']] },
      ]);

      let scrapedText = '';
      try {
        if (lead.website && lead.website !== 'N/A') {
          const page = await context.newPage();
          const url = lead.website.startsWith('http') ? lead.website : `https://${lead.website}`;
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 12000 });
          scrapedText = await page.evaluate(() => document.body?.innerText || '');
          await page.close().catch(() => {});
        }
      } catch (crawlErr: any) {
        scrapedText = `Fallback info for ${lead.company_name || lead.business_name}`;
      }

      try {
        const bName = lead.business_name || lead.company_name || 'Business';
        const analysis = await analyzeWebsite(bName, lead.website, scrapedText);
        const now = new Date().toISOString();

        // Update AI Analysis Status (K) to Completed, store analysis in Column AL, and update timestamp (AI)
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'K', values: [['Completed']] },
          { range: 'AL', values: [[analysis]] },
          { range: 'AI', values: [[now]] },
        ]);

        completedCount++;
        io.to(userId).emit('campaign:progress', {
          campaignId,
          stage: 'AI Analysis',
          status: 'Running',
          total: allLeads.length,
          completed: completedCount,
        });
      } catch (aiErr: any) {
        logger.error(`[AIWorker] AI Analysis failed for lead row ${lead.sheet_row_index}: ${aiErr.message}`);
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'K', values: [['Failed']] },
          { range: 'AH', values: [[`AI Error: ${aiErr.message}`]] },
        ]);
      }
    }

    if (!control.isStopped && !control.isPaused) {
      logger.info(`[AIWorker] AI Analysis completed successfully for campaign ${campaignId}`);
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'AI Analysis',
        status: 'Completed',
        total: allLeads.length,
        completed: completedCount,
      });

      // Notify orchestrator
      await pipelineOrchestrator.onAIAnalysisCompleted(userId, campaignId);
    }
  } catch (err: any) {
    logger.error(`[AIWorker] Error during AI Analysis for campaign ${campaignId}:`, err.message);
  } finally {
    if (browser) await browser.close().catch(() => {});
    activeJobs.delete(controlKey);
  }
}

/**
 * Runs Personalized Email Generation for all pending leads in the selected campaign sheet
 */
export async function runEmailGenerationForCampaign(campaignId: string, userId: string) {
  const controlKey = `${campaignId}-generation`;
  if (activeJobs.has(controlKey)) {
    logger.warn(`[AIWorker] Email Generation is already active for campaign ${campaignId}`);
    return;
  }
  const control: JobControl = { isPaused: false, isStopped: false };
  activeJobs.set(controlKey, control);

  try {
    const allLeads = await getSheetLeads(userId, campaignId);
    // ONLY process leads whose email generation is Pending or Failed, with valid email
    const pendingLeads = allLeads.filter(
      (l) =>
        l.email &&
        l.email !== 'N/A' &&
        (l.email_generation_status === 'Pending' ||
          l.email_generation_status === 'Failed' ||
          !l.generated_email_subject ||
          !l.generated_email_body)
    );

    if (!pendingLeads || pendingLeads.length === 0) {
      logger.info(`[AIWorker] No pending leads for Email Generation in campaign ${campaignId}`);
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'Email Generation',
        status: 'Completed',
        total: allLeads.length,
        completed: allLeads.length,
      });
      // Notify orchestrator for potential auto-chaining
      await pipelineOrchestrator.onEmailGenerationCompleted(userId, campaignId);
      return;
    }

    const totalValid = allLeads.filter((l) => l.email && l.email !== 'N/A').length;
    let completedCount = totalValid - pendingLeads.length;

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
        const bName = lead.business_name || lead.company_name || 'Business';
        const analysis = lead.ai_analysis || '';
        const emailContent = await generateEmailFromAnalysis(bName, lead.website, analysis, lead.id);
        const now = new Date().toISOString();

        // Update Email Generation Status (L) to Ready, write Subject (AJ) and Body (AK)
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'L', values: [['Ready']] },
          { range: 'AJ', values: [[emailContent.subject]] },
          { range: 'AK', values: [[emailContent.body]] },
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
        logger.error(`[AIWorker] Email Generation failed for lead row ${lead.sheet_row_index}: ${err.message}`);
        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'L', values: [['Failed']] },
          { range: 'AH', values: [[`Generation Error: ${err.message}`]] },
        ]);
      }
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
      await pipelineOrchestrator.onEmailGenerationCompleted(userId, campaignId);
    }
  } catch (err: any) {
    logger.error(`[AIWorker] Error during Email Generation for campaign ${campaignId}:`, err.message);
  } finally {
    activeJobs.delete(controlKey);
  }
}
