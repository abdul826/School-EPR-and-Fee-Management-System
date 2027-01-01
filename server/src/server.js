import { createServer } from 'node:http';
import { loadConfig } from './config/env.js';
import { createContext } from './context.js';
import { createApp } from './app.js';
import { startReconciler } from './modules/payments/reconcile.service.js';

const config = loadConfig();
const ctx = await createContext(config);
const app = createApp(ctx);
const server = createServer(app);

const stopReconciler = startReconciler(ctx);

server.listen(config.port, () => {
  ctx.logger.info({ port: config.port, env: config.env }, 'API server listening');
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  ctx.logger.info({ signal }, 'shutting down');
  stopReconciler();
  server.close(async () => {
    await ctx.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => ctx.logger.error({ err }, 'unhandled rejection'));
