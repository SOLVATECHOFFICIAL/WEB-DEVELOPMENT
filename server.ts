import fs from 'fs';
import express, { type Request } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/createApiApp.js';
import { runBackgroundClassMaintenance } from './server/reminderService.js';
import { CANONICAL_SITE_URL } from './shared/repoConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveRequestOrigin(): string {
  return CANONICAL_SITE_URL;
}

function injectSiteUrl(content: string, siteUrl: string): string {
  return content
    .replace(/__WEBDEV_SITE_URL__/g, siteUrl)
    .replace('content="/og-image.png"', `content="${siteUrl}/og-image.png"`);
}

function isPrivateSeoPath(reqPath: string): boolean {
  return (
    reqPath === '/student' ||
    reqPath.startsWith('/student/') ||
    reqPath === '/teacher' ||
    reqPath.startsWith('/teacher/') ||
    reqPath === '/account-status' ||
    reqPath === '/register'
  );
}

function injectHtmlSeo(
  content: string,
  siteUrl: string,
  reqPath: string
): string {
  let html = injectSiteUrl(content, siteUrl);
  const cleanPath =
    reqPath && reqPath !== '/' ? reqPath.replace(/\/+$/, '') : '/';

  if (isPrivateSeoPath(cleanPath)) {
    html = html
      .replace(
        '<meta name="robots" content="index, follow" />',
        '<meta name="robots" content="noindex, nofollow, noarchive" />'
      )
      .replace(/\s*<link rel="canonical"[^>]*\/?>/i, '');
    return html;
  }

  if (cleanPath === '/about' || cleanPath === '/login') {
    const routeUrl = `${siteUrl}${cleanPath}`;
    html = html
      .replace(
        /<link rel="canonical" href="[^"]*"\s*\/?>/i,
        `<link rel="canonical" href="${routeUrl}" />`
      )
      .replace(
        /<meta property="og:url" content="[^"]*"\s*\/?>/i,
        `<meta property="og:url" content="${routeUrl}" />`
      );
  }

  return html;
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

  app.get('/robots.txt', (_req, res) => {
    const filePath = isProd
      ? path.join(distPath, 'robots.txt')
      : path.join(publicDir, 'robots.txt');
    if (!fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const origin = resolveRequestOrigin();
    res
      .status(200)
      .setHeader('Cache-Control', 'public, max-age=3600')
      .type('text/plain; charset=utf-8')
      .send(injectSiteUrl(raw, origin));
  });

  app.get('/sitemap.xml', (_req, res) => {
    const filePath = isProd
      ? path.join(distPath, 'sitemap.xml')
      : path.join(publicDir, 'sitemap.xml');
    if (!fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const origin = resolveRequestOrigin();
    res
      .status(200)
      .setHeader('Cache-Control', 'public, max-age=3600')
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
        const origin = resolveRequestOrigin();
        res
          .status(200)
          .setHeader('Cache-Control', 'no-cache')
          .type('text/html; charset=utf-8')
          .send(injectHtmlSeo(transformed, origin, req.path));
      } catch (err) {
        if (err instanceof Error) {
          vite.ssrFixStacktrace(err);
        }
        next(err);
      }
    });
  } else {
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders(res, filePath) {
          const normalized = filePath.replace(/\\/g, '/');
          if (
            normalized.endsWith('/sw.js') ||
            normalized.endsWith('/firebase-messaging-sw.js')
          ) {
            res.setHeader('Service-Worker-Allowed', '/');
            res.setHeader(
              'Cache-Control',
              'no-cache, no-store, must-revalidate'
            );
          } else if (normalized.endsWith('/manifest.webmanifest')) {
            res.setHeader(
              'Content-Type',
              'application/manifest+json; charset=utf-8'
            );
            res.setHeader('Cache-Control', 'public, max-age=3600');
          } else if (normalized.endsWith('/og-image.png')) {
            res.setHeader(
              'Cache-Control',
              'public, max-age=86400, stale-while-revalidate=604800'
            );
          } else if (normalized.includes('/assets/')) {
            res.setHeader(
              'Cache-Control',
              'public, max-age=31536000, immutable'
            );
          }
        },
      })
    );

    app.get('*', (req, res, next) => {
      if (!isSpaHtmlRoute(req)) {
        next();
        return;
      }
      const indexPath = path.join(distPath, 'index.html');
      if (!fs.existsSync(indexPath)) {
        res.status(404).end();
        return;
      }
      const template = fs.readFileSync(indexPath, 'utf-8');
      const origin = resolveRequestOrigin();
      res
        .status(200)
        .setHeader('Cache-Control', 'no-cache')
        .type('text/html; charset=utf-8')
        .send(injectHtmlSeo(template, origin, req.path));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`WEBDEV server listening on http://${HOST}:${PORT}`);
  });

  // Defer initial background maintenance slightly so Render cold-start user requests get full CPU/Firestore bandwidth first
  setTimeout(() => {
    void runBackgroundClassMaintenance(false).catch(() => undefined);
  }, 8_000);
  setInterval(() => {
    void runBackgroundClassMaintenance(false).catch(() => undefined);
  }, 25_000);
}

startServer();
