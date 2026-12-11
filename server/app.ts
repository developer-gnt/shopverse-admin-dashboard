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

function resolveNestApiBase(): string {
  const raw = (process.env.NEST_API_URL || 'http://localhost:4000/api').trim().replace(/\/+$/, '');
  return raw.endsWith('/api') ? raw : `${raw}/api`;
}

function readRawRequestBody(req: express.Request): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function isSelfProxyTarget(targetUrl: URL, req: express.Request): boolean {
  const reqHost = req.headers.host;
  if (!reqHost) return false;
  return targetUrl.host.toLowerCase() === reqHost.toLowerCase();
}

export interface CreateAppOptions {
  proxyToNest?: boolean;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.set('trust proxy', 1);

  const proxyToNest =
    options.proxyToNest ??
    (process.env.USE_LEGACY_EXPRESS_BFF === 'true'
      ? false
      : process.env.NODE_ENV === 'production' || process.argv.includes('--prod'));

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

  // Serve uploaded product images safely
  app.use('/uploads', express.static(path.resolve(process.cwd(), 'public', 'uploads')));

  if (proxyToNest) {
    const nestBase = resolveNestApiBase();
    const nestOrigin = new URL(nestBase).origin;
    app.use('/uploads', async (req, res) => {
      try {
        const upstream = await fetch(`${nestOrigin}/uploads${req.url}`);
        res.status(upstream.status);
        const ct = upstream.headers.get('content-type');
        if (ct) res.setHeader('content-type', ct);
        res.send(Buffer.from(await upstream.arrayBuffer()));
      } catch {
        res.status(502).end();
      }
    });
    app.use('/api', async (req, res) => {
      const target = new URL(`${nestBase}${req.url}`);
      if (isSelfProxyTarget(target, req)) {
        res.status(502).json({
          ok: false,
          error: 'Bad Gateway: Express proxy target cannot point to itself.',
        });
        return;
      }

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (!value) continue;
        const lower = key.toLowerCase();
        if (lower === 'host' || lower === 'connection' || lower === 'content-length') continue;
        headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      if (req.headers.host && !headers.has('x-forwarded-host')) {
        headers.set('x-forwarded-host', req.headers.host);
      }
      if (!headers.has('x-forwarded-proto')) {
        headers.set('x-forwarded-proto', req.protocol);
      }

      const method = req.method.toUpperCase();
      let body: BodyInit | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        const rawBody = await readRawRequestBody(req);
        if (rawBody.length > 0) {
          body = new Uint8Array(rawBody);
        }
      }

      try {
        const upstream = await fetch(target, {
          method,
          headers,
          body,
          redirect: 'manual',
        });

        res.status(upstream.status);
        upstream.headers.forEach((value, key) => {
          const lower = key.toLowerCase();
          if (
            lower === 'set-cookie' ||
            lower === 'transfer-encoding' ||
            lower === 'connection' ||
            lower === 'content-encoding' ||
            lower === 'content-length'
          ) {
            return;
          }
          res.setHeader(key, value);
        });

        const setCookies = upstream.headers.getSetCookie?.() ?? [];
        if (setCookies.length > 0) {
          res.setHeader('set-cookie', setCookies);
        }

        const payload = Buffer.from(await upstream.arrayBuffer());
        res.send(payload);
      } catch (err) {
        logger.error({ err, target: target.toString() }, 'NestJS proxy request failed');
        res.status(502).json({
          ok: false,
          error: 'Bad Gateway: NestJS backend unavailable.',
        });
      }
    });

    return app;
  }

  app.use(express.json({ limit: '8mb' }));
  app.use(verifyMutationOrigin);

  app.use((req, _res, next) => {
    if (req.path.startsWith('/api')) {
      logger.debug({ method: req.method, path: req.path }, 'API request');
    }
    next();
  });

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
