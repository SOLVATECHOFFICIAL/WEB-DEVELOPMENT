import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import {
  GITHUB_REPO_PUBLIC_CONFIG,
  resolveEnvThenRepoConfig,
} from './shared/repoConfig.ts';

function resolveBuildSiteUrl(): string {
  const raw = resolveEnvThenRepoConfig(
    [process.env.VITE_SITE_URL, process.env.URL, process.env.DEPLOY_PRIME_URL],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_SITE_URL
  ).replace(/\/+$/, '');
  if (!raw) return '';
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function siteSeoPlugin(): Plugin {
  const siteUrl = resolveBuildSiteUrl();
  let outDir = 'dist';

  return {
    name: 'webdev-site-seo',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml(html) {
      let updated = html;
      if (siteUrl) {
        updated = updated
          .replace(/__WEBDEV_SITE_URL__/g, siteUrl)
          .replace(
            'content="/og-image.png"',
            `content="${siteUrl}/og-image.png"`
          );
      } else {
        updated = updated
          .replace(/<link rel="canonical"[^>]*>\n?/i, '')
          .replace(/<meta property="og:url"[^>]*>\n?/i, '')
          .replace(/"url": "__WEBDEV_SITE_URL__\/",\n?\s*/g, '')
          .replace(/__WEBDEV_SITE_URL__/g, '');
      }

      const token = resolveEnvThenRepoConfig(
        [process.env.VITE_GOOGLE_SITE_VERIFICATION],
        GITHUB_REPO_PUBLIC_CONFIG.VITE_GOOGLE_SITE_VERIFICATION
      );
      if (!token) return updated;
      const safeToken = token.replace(/[^A-Za-z0-9_-]/g, '');
      if (!safeToken) return updated;
      return updated.replace(
        '</head>',
        `    <meta name="google-site-verification" content="${safeToken}" />\n  </head>`
      );
    },
    closeBundle() {
      for (const fileName of ['robots.txt', 'sitemap.xml']) {
        const targetPath = path.join(outDir, fileName);
        if (!fs.existsSync(targetPath)) continue;
        const content = fs.readFileSync(targetPath, 'utf-8');
        const nextContent = siteUrl
          ? content.replace(/__WEBDEV_SITE_URL__/g, siteUrl)
          : content.replace(/__WEBDEV_SITE_URL__/g, '');
        fs.writeFileSync(targetPath, nextContent, 'utf-8');
      }
    },
  };
}

function disableHmrWebSocketPlugin(): Plugin {
  let hmrDisabled = false;

  return {
    name: 'webdev-disable-hmr-ws',
    apply: 'serve',
    enforce: 'post',
    configResolved(config) {
      hmrDisabled = config.server.hmr === false || config.server.ws === false;
    },
    transform(code, id) {
      if (!hmrDisabled) return null;
      const normalized = id.replace(/\\/g, '/');
      if (!normalized.endsWith('/vite/dist/client/client.mjs')) return null;
      return code
        .replace('await wsTransport.connect(handlers);', 'return;')
        .replace('ws.send(JSON.stringify(data));', 'ws?.send(JSON.stringify(data));');
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    siteSeoPlugin(),
    disableHmrWebSocketPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      devOptions: {
        enabled: false,
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/firebase-messaging-sw\.js/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router-dom'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-router-dom',
      'lucide-react',
      'firebase/app',
      'firebase/auth',
      'firebase/database',
      'firebase/firestore',
      'firebase/messaging',
      'leaflet',
      'jspdf',
      'jspdf-autotable',
      'write-excel-file/browser',
    ],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (
            id.includes('/react-dom/') ||
            id.includes('/react-router-dom/') ||
            id.includes('/react-router/') ||
            /\/node_modules\/react\//.test(id)
          ) {
            return 'react-vendor';
          }
          if (id.includes('/firebase/') || id.includes('/@firebase/')) {
            return 'firebase-vendor';
          }
          if (
            id.includes('/jspdf') ||
            id.includes('/write-excel-file')
          ) {
            return 'export-vendor';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: false,
    ws: false,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
  },
});
