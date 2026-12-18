import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoSanitize from 'express-mongo-sanitize';
import { rateLimit } from 'express-rate-limit';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { env } from './config/env.js';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const VERCEL_PREVIEW_HOST_PATTERN = /^localmaketplace-[a-z0-9-]+-local-marketplace1\.vercel\.app$/;

export function isAllowedOrigin(requestOrigin, normalizedAllowedOrigin) {
  if (!requestOrigin) return false;
  if (requestOrigin === normalizedAllowedOrigin) return true;
  try {
    const parsed = new URL(requestOrigin);
    return (
      parsed.protocol === 'https:'
      && parsed.port === ''
      && parsed.origin === requestOrigin
      && VERCEL_PREVIEW_HOST_PATTERN.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function buildCorsOptions(allowedOrigin = env.ADMIN_APP_ORIGIN) {
  const normalizedOrigin = new URL(allowedOrigin).origin;
  return {
    origin(requestOrigin, callback) {
      return callback(null, isAllowedOrigin(requestOrigin, normalizedOrigin));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    credentials: true,
    optionsSuccessStatus: 204,
  };
}

export function createApp(options = {}) {
  const app = express();
  const corsOptions = buildCorsOptions(options.allowedOrigin || env.ADMIN_APP_ORIGIN);
  app.disable('x-powered-by');
  app.set('trust proxy', env.NODE_ENV === 'production' ? 1 : false);
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set('X-Request-ID', req.requestId);
    next();
  });
  app.use(helmet());
  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(mongoSanitize());
  app.get('/api/health', (req, res) => {
    const healthy = mongoose.connection.readyState === 1;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'unavailable',
      database: healthy ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  });
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });
  app.use('/api/auth/login', loginLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  }), adminRoutes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
