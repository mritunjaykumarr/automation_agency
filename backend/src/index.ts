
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
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { logger } from './utils/logger';

dotenv.config();

// Validate environment variables on startup
import { validateEnv } from './utils/envValidator';
validateEnv();

const app = express();
const server = http.createServer(app);

// Start Background Workers
if (process.env.NODE_ENV !== 'test') {
  GmailMonitor.startMonitoring();
  AIWorker.startWorker();
}

const isProduction = process.env.NODE_ENV === 'production';

const isOriginAllowed = (origin?: string): boolean => {
  if (!origin) return true;

  // Always allow configured origins
  if (process.env.FRONTEND_URL) {
    const configuredOrigins = process.env.FRONTEND_URL.split(',').map((o) => o.trim());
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

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  // Allow user to join a room associated with their user ID
  socket.on('join-room', (userId) => {
    if (userId) {
      socket.join(userId);
      console.log(`Socket ${socket.id} joined room: ${userId}`);
    }
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// Basic Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date() });
});

// Routes
import campaignRoutes from './routes/campaigns';
import qaRoutes from './routes/qa';
import testModeRoutes from './routes/testMode';

app.use('/api/auth', authRoutes);
app.use('/api/scraper', scraperRoutes);
app.use('/api/track', trackingRoutes);
app.use('/api/campaigns', campaignRoutes);
app.use('/api/qa', qaRoutes);
app.use('/api/test-mode', testModeRoutes);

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


