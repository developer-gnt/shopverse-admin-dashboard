import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { verifyMutationOrigin } from './auth.ts';
import { logger } from './logger.ts';
import { adminRouter } from './routes/admin.ts';
import { authRouter } from './routes/auth.ts';
import { cartsRouter } from './routes/carts.ts';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Disabled so AI Studio preview iframe embeds cleanly; CSP left flexible for Vite dev/preview
      frameguard: false,
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow same-origin / server-to-server requests with no origin header, or explicit configured origin
        if (!origin) return callback(null, true);
        const appUrl = process.env.APP_URL;
        if (
          origin.startsWith('http://localhost:') ||
          origin.startsWith('http://127.0.0.1:') ||
          (appUrl && origin === appUrl) ||
          origin.endsWith('.run.app')
        ) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '8mb' }));
  app.use(verifyMutationOrigin);

  app.use((req, _res, next) => {
    if (req.path.startsWith('/api')) {
      logger.debug({ method: req.method, path: req.path }, 'API request');
    }
    next();
  });

  // Serve uploaded product images safely
  app.use('/uploads', express.static(path.resolve(process.cwd(), 'public', 'uploads')));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'shopverse-admin' });
  });

  app.get('/api/nest-health', async (_req, res) => {
    const nestBase = process.env.NEST_API_URL || 'http://localhost:4000/api';
    try {
      const resp = await fetch(`${nestBase}/health`);
      const data = await resp.json();
      res.json({ ok: resp.ok, nestBackend: data });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'NestJS backend unreachable',
      });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/carts', cartsRouter);
  app.use('/api/admin', adminRouter);

  return app;
}
