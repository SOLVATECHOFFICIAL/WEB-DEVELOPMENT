import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function googleSiteVerificationPlugin(): Plugin {
  return {
    name: 'webdev-google-site-verification',
    transformIndexHtml(html) {
      const token = process.env.VITE_GOOGLE_SITE_VERIFICATION?.trim();
      if (!token) return html;
      const safeToken = token.replace(/[^A-Za-z0-9_-]/g, '');
      if (!safeToken) return html;
      return html.replace(
        '</head>',
        `    <meta name="google-site-verification" content="${safeToken}" />\n  </head>`
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), googleSiteVerificationPlugin()],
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
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
  },
});
