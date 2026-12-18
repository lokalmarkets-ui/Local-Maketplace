import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-at-least-32-characters-long';
process.env.ADMIN_APP_ORIGIN = process.env.ADMIN_APP_ORIGIN || 'https://lokalmarketplace.vercel.app';

const { createApp } = await import('../src/app.js');
const { envSchema } = await import('../src/config/env.js');

const PRODUCTION_ORIGIN = 'https://lokalmarketplace.vercel.app';

test('envSchema normalizes trailing slash on ADMIN_APP_ORIGIN and requires HTTPS in production', () => {
  const parsed = envSchema.safeParse({
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/lokal',
    JWT_ACCESS_SECRET: 'test-access-secret-at-least-32-characters-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-at-least-32-characters-long',
    ADMIN_APP_ORIGIN: `${PRODUCTION_ORIGIN}/`,
  });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.ADMIN_APP_ORIGIN, PRODUCTION_ORIGIN);
});

test('OPTIONS preflight and GET requests from exact production origin receive matching CORS headers with credentials', async () => {
  const app = createApp({ allowedOrigin: `${PRODUCTION_ORIGIN}/` });

  const preflight = await request(app)
    .options('/api/auth/login')
    .set('Origin', PRODUCTION_ORIGIN)
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'Content-Type, Authorization');

  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], PRODUCTION_ORIGIN);
  assert.equal(preflight.headers['access-control-allow-credentials'], 'true');
  assert.match(preflight.headers['access-control-allow-methods'], /GET/);
  assert.match(preflight.headers['access-control-allow-methods'], /POST/);
  assert.match(preflight.headers['access-control-allow-methods'], /PUT/);
  assert.match(preflight.headers['access-control-allow-methods'], /PATCH/);
  assert.match(preflight.headers['access-control-allow-methods'], /DELETE/);
  assert.match(preflight.headers['access-control-allow-methods'], /OPTIONS/);
  assert.match(preflight.headers['access-control-allow-headers'], /Content-Type/i);
  assert.match(preflight.headers['access-control-allow-headers'], /Authorization/i);

  const health = await request(app)
    .get('/api/health')
    .set('Origin', PRODUCTION_ORIGIN);

  assert.equal(health.headers['access-control-allow-origin'], PRODUCTION_ORIGIN);
  assert.equal(health.headers['access-control-allow-credentials'], 'true');
  assert.notEqual(health.headers['access-control-allow-origin'], '*');
});

test('unknown origins are rejected without Access-Control-Allow-Origin', async () => {
  const app = createApp({ allowedOrigin: PRODUCTION_ORIGIN });

  const preflight = await request(app)
    .options('/api/auth/login')
    .set('Origin', 'https://evil.example.com')
    .set('Access-Control-Request-Method', 'POST');

  assert.equal(preflight.headers['access-control-allow-origin'], undefined);

  const health = await request(app)
    .get('/api/health')
    .set('Origin', 'https://evil.example.com');

  assert.equal(health.headers['access-control-allow-origin'], undefined);
});
