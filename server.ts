import fs from 'fs';
import express, { type Request } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/createApiApp.js';
import { runBackgroundClassMaintenance } from './server/reminderService.js';
import {
  GITHUB_REPO_PUBLIC_CONFIG,
  resolveEnvThenRepoConfig,
} from './shared/repoConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveRequestOrigin(req: Request, port: number): string {
  const configured = resolveEnvThenRepoConfig(
    [
      process.env.VITE_SITE_URL,
      process.env.URL,
      process.env.DEPLOY_PRIME_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
      process.env.VERCEL_URL,
    ],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_SITE_URL
  ).replace(/\/+$/, '');

  if (configured) {
    return /^https?:\/\//i.test(configured)
      ? configured
      : `https://${configured}`;
  }

  const forwardedHost = (req.get('x-forwarded-host') || '')
    .split(',')[0]
    ?.trim();
  const hostHeader = (forwardedHost || req.get('host') || '').trim();
  if (hostHeader) {
    const isLocalHost = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(
      hostHeader
    );
    const forwardedProto = (req.get('x-forwarded-proto') || '')
      .split(',')[0]
      ?.trim()
      .toLowerCase();
    const protocol = isLocalHost
      ? forwardedProto === 'https'
        ? 'https'
        : 'http'
      : 'https';
    return `${protocol}://${hostHeader}`.replace(/\/+$/, '');
  }

  return `http://localhost:${port}`;
}

function injectSiteUrl(content: string, siteUrl: string): string {
  return content
    .replace(/__WEBDEV_SITE_URL__/g, siteUrl)
    .replace('content="/og-image.png"', `content="${siteUrl}/og-image.png"`);
}

function isSpaHtmlRoute(req: Request): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (req.path.startsWith('/api/')) return false;
  if (
    req.path.startsWith('/@') ||
    req.path.startsWith('/src/') ||
    req.path.startsWith('/node_modules/')
  ) {
    return false;
  }
  return path.posix.extname(req.path) === '';
}

async function startServer() {
  const app = createApiApp();
  app.set('trust proxy', true);

  const PORT = Number(process.env.PORT) || 3000;
  const HOST = '0.0.0.0';
  const isProd = process.env.NODE_ENV === 'production';
  const publicDir = path.join(__dirname, 'public');
  const distPath = path.join(__dirname, 'dist');

  app.get('/robots.txt', (req, res) => {
    const filePath = isProd
      ? path.join(distPath, 'robots.txt')
      : path.join(publicDir, 'robots.txt');
    if (!fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const origin = resolveRequestOrigin(req, PORT);
    res
      .status(200)
      .type('text/plain; charset=utf-8')
      .send(injectSiteUrl(raw, origin));
  });

  app.get('/sitemap.xml', (req, res) => {
    const filePath = isProd
      ? path.join(distPath, 'sitemap.xml')
      : path.join(publicDir, 'sitemap.xml');
    if (!fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const origin = resolveRequestOrigin(req, PORT);
    res
      .status(200)
      .type('application/xml; charset=utf-8')
      .send(injectSiteUrl(raw, origin));
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'custom',
    });

    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (!isSpaHtmlRoute(req)) {
        next();
        return;
      }
      try {
        const indexPath = path.join(__dirname, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(
          req.originalUrl,
          template
        );
        const origin = resolveRequestOrigin(req, PORT);
        res
          .status(200)
          .type('text/html; charset=utf-8')
          .send(injectSiteUrl(transformed, origin));
      } catch (err) {
        if (err instanceof Error) {
          vite.ssrFixStacktrace(err);
        }
        next(err);
      }
    });
  } else {
    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.join(distPath, 'index.html');
      if (!fs.existsSync(indexPath)) {
        res.status(404).end();
        return;
      }
      const template = fs.readFileSync(indexPath, 'utf-8');
      const origin = resolveRequestOrigin(req, PORT);
      res
        .status(200)
        .type('text/html; charset=utf-8')
        .send(injectSiteUrl(template, origin));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`WEBDEV server listening on http://${HOST}:${PORT}`);
  });

  // Background processor for timed class reminders (30m/15m/5m), attendance window alerts, and auto-absent finalization
  void runBackgroundClassMaintenance(true).catch(() => undefined);
  setInterval(() => {
    void runBackgroundClassMaintenance(true).catch(() => undefined);
  }, 30_000);
}

startServer();
