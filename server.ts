import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  handleExternalSearchRequest,
  handleExternalSyncRequest,
  handleExternalTestRequest,
  handleGoogleSheetsFetchRequest,
  handleHealthRequest,
} from './server/backendCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (
        err &&
        typeof err === 'object' &&
        'type' in err &&
        (err as { type?: string }).type === 'entity.parse.failed'
      ) {
        res.status(400).json({
          ok: false,
          statusCode: 'format_error',
          message: 'Некорректный JSON в теле запроса к серверу.',
        });
        return;
      }
      next(err);
    }
  );

  app.get('/api/health', (_req, res) => {
    const out = handleHealthRequest();
    res.status(out.status).json(out.payload);
  });

  app.post('/api/external/test', async (req, res) => {
    const out = await handleExternalTestRequest(req.body);
    res.status(out.status).json(out.payload);
  });

  app.post('/api/external/sync', async (req, res) => {
    const out = await handleExternalSyncRequest(req.body);
    res.status(out.status).json(out.payload);
  });

  app.post('/api/external/search', async (req, res) => {
    const out = await handleExternalSearchRequest(req.body);
    res.status(out.status).json(out.payload);
  });

  app.post('/api/google-sheets/fetch', async (req, res) => {
    const out = await handleGoogleSheetsFetchRequest(req.body);
    res.status(out.status).json(out.payload);
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      ok: false,
      statusCode: 'format_error',
      message: 'API-маршрут не найден.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ВкусЛаб server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
