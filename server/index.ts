// Starts DemoPay, the API and the page in one process.

import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import type { RequestHandler } from 'express';
import type { EvalSummary } from '../shared/types.ts';
import { createModelSource } from './agent/models/index.ts';
import { builtWebApp, createApp } from './app.ts';
import { createDemoClock } from './clock.ts';
import { readConfig } from './config.ts';
import { startGateway } from './gateway/index.ts';
import { Limits } from './limits.ts';
import { Sandboxes } from './sandbox.ts';
import { createShop } from './shop.ts';

const ROOT = join(import.meta.dirname, '..');
const SHUTDOWN_MS = 3000;

const config = readConfig(process.env);
const isDev = process.argv.includes('--dev');
if (isDev && config.production) throw new Error('--dev does not work with NODE_ENV=production');

const onError = (error: unknown) => console.error(error);
const models = createModelSource(config, join(ROOT, 'recordings'));
const evals = readEvals(join(ROOT, 'evals/results/summary.json'));

const gateway = await startGateway();
const sandboxes = new Sandboxes({ gateway, createShop, createClock: createDemoClock, onError });
const server = createServer();
const web = isDev ? await viteWebApp(server) : { handler: findBuild(), close: async () => {} };

server.on(
  'request',
  createApp({
    config,
    sandboxes,
    models,
    evals,
    onError,
    limits: new Limits(models.source === 'live' ? config.liveRunsPerDay : null),
    createClock: createDemoClock,
    web: web.handler,
    contentSecurityPolicy: !isDev, // Vite puts inline scripts into the page
  }),
);
server.listen(config.port, config.host, () => {
  console.log(
    `Stuck Payments on http://${config.host}:${config.port}, model: ${models.name} (${models.source})`,
  );
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, shutDown);

/** Runs are cancelled first: that ends the open event streams, and then the server can close. */
async function shutDown(): Promise<void> {
  const closed = new Promise((resolve) => server.close(resolve));
  sandboxes.closeAll();
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), SHUTDOWN_MS).unref();
  await closed;
  await Promise.all([gateway.close(), web.close()]);
}

function findBuild(): RequestHandler {
  const dir = join(ROOT, 'dist/web');
  if (!existsSync(join(dir, 'index.html'))) {
    throw new Error('There is no built page in dist/web. Run "npm run build" first, or "npm run dev".');
  }
  return builtWebApp(dir);
}

async function viteWebApp(hmrServer: Server): Promise<{ handler: RequestHandler; close(): Promise<void> }> {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    configFile: join(ROOT, 'vite.config.ts'),
    root: join(ROOT, 'web'),
    server: { middlewareMode: true, hmr: { server: hmrServer } },
  });
  return { handler: vite.middlewares, close: () => vite.close() };
}

function readEvals(file: string): EvalSummary[] {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as EvalSummary[]) : [];
}
