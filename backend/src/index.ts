import warmupRoutes from './routes/warmup';
import { startWarmupWorker } from './workers/warmupWorker';
import { startDeliveryResumer } from './workers/deliveryResumer';
import senderRoutes from './routes/sender';
import pushRoutes from './routes/push';
import replyRoutes from './routes/replies';
import { startReplySender } from './services/replyDrafts';
import accessRoutes from './routes/access';
import { isAllowed } from './services/accessList';

import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './routes/auth';
import scraperRoutes from './routes/scraper';
import trackingRoutes from './routes/tracking';
import { GmailMonitor } from './workers/gmailMonitor';
import { AIWorker } from './workers/aiWorker';
import { loadSavedAiKeysFromDb } from './services/aiEngine';
import { loadSavedSerperKeys } from './services/serperKeys';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { logger } from './utils/logger';
import { supabase } from './services/supabase';

dotenv.config();

// Validate environment variables on startup
import { validateEnv } from './utils/envValidator';
validateEnv();

const app = express();
// Hosted behind a proxy (Render, Railway, Nginx...): use the visitor's real IP.
app.set('trust proxy', 1);
const server = http.createServer(app);

// Start Background Workers
if (process.env.NODE_ENV !== 'test') {
  loadSavedAiKeysFromDb();
  loadSavedSerperKeys();
  GmailMonitor.startMonitoring();
  AIWorker.startWorker();
  startWarmupWorker();
  startDeliveryResumer();
  void startReplySender();
}

const isProduction = process.env.NODE_ENV === 'production';

// "https://site.com/" and "HTTPS://Site.com" are the same origin as "https://site.com".
const normalizeOrigin = (o: string) => o.trim().replace(/\/+$/, '').toLowerCase();
const refusedOrigins = new Set<string>();

const isOriginAllowed = (origin?: string): boolean => {
  if (!origin) return true;
  const allowed = checkOrigin(normalizeOrigin(origin));
  if (!allowed && !refusedOrigins.has(origin)) {
    refusedOrigins.add(origin);
    logger.warn(`[CORS] Refused requests from ${origin}. Add it to FRONTEND_URL (comma-separated) if this is your dashboard.`);
  }
  return allowed;
};

const checkOrigin = (origin: string): boolean => {
  // Always allow configured origins
  if (process.env.FRONTEND_URL) {
    const configuredOrigins = process.env.FRONTEND_URL.split(',').map(normalizeOrigin).filter(Boolean);
    if (configuredOrigins.includes(origin)) return true;
  }

  // In production, ONLY allow explicitly configured origins
  if (isProduction) {
    return false;
  }

  // In development, also allow common local dev origins
  const defaultOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    'http://localhost:5000',
    'http://127.0.0.1:5000',
  ];

  if (defaultOrigins.includes(origin)) return true;

  // Allow any localhost or 127.0.0.1 port for local development only
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
};

// Configure CORS
const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    callback(null, isOriginAllowed(origin));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
};

app.use(cors(corsOptions));

app.use(express.json());

// Request logging
app.use(morgan('tiny', {
  stream: { write: (message) => logger.info(message.trim()) }
}));

// Rate limiting: Configured high for development/testing so polling and rapid actions never get 429 blocked
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'production' ? 2000 : 10000,
  skip: (req) => {
    const ip = req.ip || req.connection?.remoteAddress || '';
    return ip === '127.0.0.1' || ip === '::1' || ip.includes('127.0.0.1');
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many requests from this IP, please try again after 15 minutes'
});

// Apply rate limiting to all /api routes
app.use('/api/', apiLimiter);

// Socket.IO Setup
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      callback(null, isOriginAllowed(origin));
    },
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

// Live updates contain lead and email data, so the connection must prove who it
// is. Before this, anyone could join any user's room just by sending an ID.
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('unauthorized'));
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return next(new Error('unauthorized'));
    if (!(await isAllowed(data.user.email))) return next(new Error('no_access'));
    socket.data.userId = data.user.id;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  socket.join(socket.data.userId);

});

// Basic Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date() });
});

// Routes
import campaignRoutes from './routes/campaigns';
import qaRoutes from './routes/qa';
import testModeRoutes from './routes/testMode';
import leadRoutes from './routes/leads';

app.use('/api/auth', authRoutes);
app.use('/api/scraper', scraperRoutes);
app.use('/api/track', trackingRoutes);
app.use('/api/campaigns', campaignRoutes);
app.use('/api/qa', qaRoutes);
app.use('/api/test-mode', testModeRoutes);
app.use('/api/leads', leadRoutes);
app.use('/api/access', accessRoutes);
app.use('/api/sender', senderRoutes);
app.use('/api/warmup', warmupRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/replies', replyRoutes);

const PORT = process.env.PORT || 5000;
if (process.env.NODE_ENV !== 'test' && !process.env.SKIP_SERVER_LISTEN) {
  server
    .listen(PORT, () => {
      console.log(`Backend server running on port ${PORT}`);
    })
    .on('error', (err: any) => {
      if (err.code === 'EADDRINUSE') {
        console.warn(`[Backend] Port ${PORT} is already in use; running in existing instance.`);
      } else {
        console.error('[Backend] Server listen error:', err);
      }
    });
}

export { io };


