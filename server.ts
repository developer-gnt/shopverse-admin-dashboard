import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app.ts';
import { startAbandonedCartSweepJob } from './server/abandonedCarts.ts';
import { logger } from './server/logger.ts';

dotenv.config();

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
  const useLegacyBff = process.env.USE_LEGACY_EXPRESS_BFF === 'true';
  const proxyToNest = isProd && !useLegacyBff;
  const app = createApp({ proxyToNest });
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    logger.info(
      { port, env: isProd ? 'production' : 'development', proxyToNest },
      'ShopVerse server listening'
    );
    if (!proxyToNest) {
      startAbandonedCartSweepJob();
    }
  });
}

startServer().catch((err) => {
  logger.error({ err }, 'Failed to start ShopVerse server');
  process.exit(1);
});
