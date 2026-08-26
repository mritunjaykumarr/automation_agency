import express from 'express';
import { supabase } from '../services/supabase';
import { updateSheetRowColumns } from '../services/googleSheetsService';
import { io } from '../index';
import { logger } from '../utils/logger';

const router = express.Router();

// Transparent 1x1 GIF pixel
const trackingPixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/**
 * Handle email opens via an invisible pixel
 */
router.get('/open/:leadId', async (req, res) => {
  const leadId = (req.params.leadId || '') as string;

  // Return pixel immediately to not block the email client
  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': trackingPixel.length,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  });
  res.end(trackingPixel);

  try {
    const now = new Date().toISOString();

    // Check if leadId is in composite format (campaignId__userId__rowIndex)
    if (leadId.includes('__')) {
      const parts = leadId.split('__');
      if (parts.length >= 3 && parts[0] && parts[1] && parts[2]) {
        const campaignId = parts[0];
        const userId = parts[1];
        const rowIndex = parseInt(parts[2], 10);

        if (!isNaN(rowIndex)) {
          await updateSheetRowColumns(userId, campaignId, rowIndex, [
            { range: 'R', values: [['Opened']] }, // Open Status
            { range: 'S', values: [[1]] },         // Open Count
            { range: 'T', values: [[now]] },       // First Open Time
            { range: 'U', values: [[now]] },       // Last Open Time
            { range: 'AI', values: [[now]] },      // Last Updated
          ]);

          io.to(userId).emit('lead:opened', { campaignId, rowIndex });
          return;
        }
      }
    }

    // Fallback: check Supabase leads table if present
    const { data: lead } = await supabase.from('leads').select('*').eq('id', leadId).single();
    if (lead && lead.user_id) {
      const updates: any = {
        open_status: 'Opened',
        open_count: (lead.open_count || 0) + 1,
        last_open_time: now,
        last_updated: now,
      };

      if (!lead.first_open_time) {
        updates.first_open_time = now;
      }

      await supabase.from('leads').update(updates).eq('id', leadId);
      io.to(lead.user_id).emit('lead:opened', { leadId });
    }
  } catch (err: any) {
    logger.warn(`Error tracking open for ${leadId}: ${err.message}`);
  }
});

/**
 * Handle email link clicks and redirect
 */
router.get('/click/:leadId', async (req, res) => {
  const leadId = (req.params.leadId || '') as string;
  const targetUrl = req.query.url as string;

  if (!targetUrl) {
    return res.status(400).send('Missing target URL');
  }

  // Redirect user immediately
  res.redirect(302, targetUrl);

  try {
    const now = new Date().toISOString();

    if (leadId.includes('__')) {
      const parts = leadId.split('__');
      if (parts.length >= 3 && parts[0] && parts[1] && parts[2]) {
        const campaignId = parts[0];
        const userId = parts[1];
        const rowIndex = parseInt(parts[2], 10);

        if (!isNaN(rowIndex)) {
          await updateSheetRowColumns(userId, campaignId, rowIndex, [
            { range: 'V', values: [['Clicked']] }, // Click Status
            { range: 'W', values: [[1]] },          // Click Count
            { range: 'AI', values: [[now]] },       // Last Updated
          ]);

          io.to(userId).emit('lead:clicked', { campaignId, rowIndex });
          return;
        }
      }
    }

    const { data: lead } = await supabase.from('leads').select('*').eq('id', leadId).single();
    if (lead && lead.user_id) {
      await supabase
        .from('leads')
        .update({
          click_status: 'Clicked',
          click_count: (lead.click_count || 0) + 1,
          click_time: now,
          last_updated: now,
        })
        .eq('id', leadId);

      io.to(lead.user_id).emit('lead:clicked', { leadId });
    }
  } catch (err: any) {
    logger.warn(`Error tracking click for ${leadId}: ${err.message}`);
  }
});

export default router;
