import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import {
  CANONICAL_SITE_URL,
  GITHUB_REPO_PUBLIC_CONFIG,
  resolveEnvThenRepoConfig,
} from './shared/repoConfig.ts';

function resolveBuildSiteUrl(): string {
  return CANONICAL_SITE_URL;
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
      if (!siteUrl) return;
      for (const fileName of ['robots.txt', 'sitemap.xml']) {
        const targetPath = path.join(outDir, fileName);
        if (!fs.existsSync(targetPath)) continue;
        const content = fs.readFileSync(targetPath, 'utf-8');
        const nextContent = content.replace(/__WEBDEV_SITE_URL__/g, siteUrl);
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
        globPatterns: ['**/*.{js,css,html,ico,webp,woff2}'],
        globIgnores: [
          '**/export-vendor*.js',
          '**/html2canvas*.js',
          '**/InteractiveRadiusMap*.js',
          '**/hero_university_hall*',
        ],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/firebase-messaging-sw\.js/,
          /^\/robots\.txt$/,
          /^\/sitemap\.xml$/,
        ],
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
          {
            urlPattern: /\.(?:png|jpg|jpeg|svg|webp)$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'webdev-images-cache',
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^\/assets\/.*\.js$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'webdev-lazy-chunks-cache',
              expiration: {
                maxEntries: 80,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^\/api\/(?:maintenance\/status|registration\/status|time)$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'webdev-status-api-cache',
              networkTimeoutSeconds: 2,
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24,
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
