import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { finalizeClosedClassAbsences } from './server/attendanceHandlers.js';
import { createApiApp } from './server/createApiApp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = createApiApp();
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = '0.0.0.0';

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`WEBDEV server listening on http://${HOST}:${PORT}`);
  });

  // Trusted background processor for automatic Absent generation & live session state
  void finalizeClosedClassAbsences().catch(() => undefined);
  setInterval(() => {
    void finalizeClosedClassAbsences().catch(() => undefined);
  }, 30_000);
}

startServer();
