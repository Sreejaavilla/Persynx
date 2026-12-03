import { env } from './config/env.js';
import { disconnectPrisma } from './config/prisma.js';
import { app } from './app.js';

const server = app.listen(env.PORT, () => {
  console.log(`Persynx backend listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  console.log(`Upload directory: ${env.UPLOAD_DIR}`);
});

let isShuttingDown = false;

function closeHttpServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`Received ${signal}. Shutting down HTTP server...`);

  let hasError = false;

  try {
    await closeHttpServer();
  } catch (err) {
    hasError = true;
    console.error('Error while closing HTTP server:', err);
  }

  try {
    await disconnectPrisma();
  } catch (err) {
    hasError = true;
    console.error('Error while disconnecting Prisma:', err);
  }

  process.exit(hasError ? 1 : 0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
