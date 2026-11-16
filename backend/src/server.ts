import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './lib/db.js';
import { startOutboxWorker } from './modules/notifications/outbox-worker.js';
import { startWhatsAppWorker } from './modules/notifications/whatsapp-worker.js';
import { whatsappConfigFrom } from './modules/notifications/whatsapp.js';

const config = loadConfig();
const pool = createPool(config);
const app = await buildApp({ config, pool });

const controller = new AbortController();
const whatsapp = whatsappConfigFrom(config);

if (config.WORKERS_ENABLED) {
  void startOutboxWorker(pool, { whatsapp, signal: controller.signal }).catch((error) => {
    app.log.error({ err: error }, 'El worker de outbox se detuvo');
  });
  void startWhatsAppWorker(pool, whatsapp, { signal: controller.signal }).catch((error) => {
    app.log.error({ err: error }, 'El worker de WhatsApp se detuvo');
  });
}

try {
  await app.listen({ port: config.PORT, host: config.HOST });
  app.log.info(
    {
      workers: config.WORKERS_ENABLED,
      whatsappDryRun: config.WHATSAPP_DRY_RUN,
    },
    'AlohaWin API lista',
  );
} catch (error) {
  app.log.error({ err: error }, 'No se pudo iniciar la API');
  process.exitCode = 1;
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'Cerrando API…');
  controller.abort();
  await app.close().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
