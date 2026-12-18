import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';

const app = createApp();
const server = createServer(app);

try {
  await connectDatabase();
  server.listen(env.PORT, '0.0.0.0', () => {
    console.log(`Lokal admin API listening on ${env.PORT}`);
  });
} catch (error) {
  console.error('Unable to start admin API:', { name: error.name, code: error.code });
  process.exitCode = 1;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  });
}
