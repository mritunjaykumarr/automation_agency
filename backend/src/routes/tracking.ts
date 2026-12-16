import express from 'express';
import rateLimit from 'express-rate-limit';
import { getSheetLeads, updateSheetRowColumns } from '../services/googleSheetsService';
import { io } from '../index';
import { logger } from '../utils/logger';
import { verifyTrackingId, verifyClickUrl } from '../utils/trackingTokens';

const router = express.Router();

// Rate limit tracking endpoints: 60 requests per minute per IP
router.use(
  rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: 'Too many tracking requests' }),
);

// Transparent 1x1 GIF pixel
const trackingPixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/**
 * Only links signed by this server are accepted. Unsigned IDs let anyone edit
 * another user's campaign numbers, and unsigned URLs made this an open redirect.
 */
async function record(token: string, kind: 'open' | 'click') {
  const verified = verifyTrackingId(token);
  if (!verified) return;
  const { campaignId, userId, rowIndex } = verified;
  try {
    const now = new Date().toISOString();
    const lead = (await getSheetLeads(userId, campaignId)).find((item) => item.sheet_row_index === rowIndex);
    if (!lead || lead.email_status !== 'Sent') return; // A preview before sending is not an open.
    await updateSheetRowColumns(
      userId,
      campaignId,
      rowIndex,
      kind === 'open'
        ? [
            { range: 'R', values: [['Opened']] },
            { range: 'S', values: [[(lead.open_count || 0) + 1]] },
            { range: 'T', values: [[lead.first_open_time || now]] },
            { range: 'U', values: [[now]] },
            { range: 'AI', values: [[now]] },
          ]
        : [
            { range: 'V', values: [['Clicked']] },
            { range: 'W', values: [[(lead.click_count || 0) + 1]] },
            { range: 'AI', values: [[now]] },
          ],
    );
    io.to(userId).emit(kind === 'open' ? 'lead:opened' : 'lead:clicked', { campaignId, rowIndex });
  } catch (err: any) {
    logger.warn(`Error tracking ${kind}: ${err.message}`);
  }
}

router.get('/open/:token', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': trackingPixel.length,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  });
  res.end(trackingPixel);
  void record(req.params.token, 'open');
});

router.get('/click/:token', (req, res) => {
  const token = req.params.token;
  const url = typeof req.query.url === 'string' ? req.query.url : '';
  const signature = typeof req.query.s === 'string' ? req.query.s : '';
  if (!/^https?:\/\//i.test(url) || !verifyClickUrl(token, url, signature)) {
    res.status(400).send('This link is not valid.');
    return;
  }
  res.redirect(302, url);
  void record(token, 'click');
});

export default router;
