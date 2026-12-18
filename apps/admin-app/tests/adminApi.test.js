import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApiUrl, createAdminApi, resolveApiBase } from '../src/services/adminApi.js';

const RENDER_API_URL = 'https://lokal-marketplace-backend.onrender.com/api';

test('resolveApiBase normalizes Render URL with or without trailing slash or /api', () => {
  assert.deepEqual(resolveApiBase(RENDER_API_URL, true), {
    apiBase: RENDER_API_URL,
    error: null,
  });
  assert.deepEqual(resolveApiBase(`${RENDER_API_URL}/`, true), {
    apiBase: RENDER_API_URL,
    error: null,
  });
  assert.deepEqual(resolveApiBase('https://lokal-marketplace-backend.onrender.com', true), {
    apiBase: RENDER_API_URL,
    error: null,
  });
  assert.deepEqual(resolveApiBase('https://lokal-marketplace-backend.onrender.com/', true), {
    apiBase: RENDER_API_URL,
    error: null,
  });
});

test('resolveApiBase fails closed in production when VITE_ADMIN_API_URL is missing and falls back to /api in dev', () => {
  const prodMissing = resolveApiBase('', true);
  assert.equal(prodMissing.apiBase, null);
  assert.match(prodMissing.error, /VITE_ADMIN_API_URL/);

  const prodInvalid = resolveApiBase('/api', true);
  assert.equal(prodInvalid.apiBase, null);
  assert.match(prodInvalid.error, /valid absolute http\(s\) URL/i);

  const devMissing = resolveApiBase('', false);
  assert.deepEqual(devMissing, { apiBase: '/api', error: null });
});

test('buildApiUrl avoids duplicate /api segments', () => {
  assert.equal(buildApiUrl(RENDER_API_URL, '/auth/login'), `${RENDER_API_URL}/auth/login`);
  assert.equal(buildApiUrl(RENDER_API_URL, '/api/auth/login'), `${RENDER_API_URL}/auth/login`);
  assert.equal(buildApiUrl(RENDER_API_URL, 'admin/dashboard'), `${RENDER_API_URL}/admin/dashboard`);
});

test('login, restoreSession, admin API requests, 401 refresh, and logout all target the Render API URL with credentials: include', async () => {
  const calls = [];
  let meAttempts = 0;

  const mockFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', credentials: init.credentials, headers: Object.fromEntries(new Headers(init.headers || {}).entries()) });

    if (url === `${RENDER_API_URL}/auth/login`) {
      return new Response(JSON.stringify({
        data: {
          accessToken: 'access-token-1',
          admin: { id: '1', email: 'admin@gmail.com', role: 'Super Admin', permissions: ['*'] },
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url === `${RENDER_API_URL}/auth/refresh`) {
      return new Response(JSON.stringify({
        data: { accessToken: 'access-token-2' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url === `${RENDER_API_URL}/auth/me`) {
      meAttempts += 1;
      return new Response(JSON.stringify({
        data: { id: '1', email: 'admin@gmail.com', role: 'Super Admin', permissions: ['*'] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url === `${RENDER_API_URL}/admin/dashboard`) {
      const auth = new Headers(init.headers || {}).get('Authorization');
      if (auth === 'Bearer access-token-1') {
        return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 });
      }
      return new Response(JSON.stringify({ data: { customers: 10 } }), { status: 200 });
    }

    if (url === `${RENDER_API_URL}/auth/logout`) {
      return new Response(null, { status: 204 });
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  const client = createAdminApi({
    rawApiUrl: RENDER_API_URL,
    isProd: true,
    fetchImpl: mockFetch,
  });

  const admin = await client.login({ email: 'admin@gmail.com', password: 'secret-placeholder' });
  assert.equal(admin.email, 'admin@gmail.com');

  const dashboard = await client.apiRequest('/admin/dashboard');
  assert.deepEqual(dashboard, { data: { customers: 10 } });

  const restored = await client.restoreSession();
  assert.equal(restored.email, 'admin@gmail.com');
  assert.equal(meAttempts, 1);

  await client.logout();

  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url}`),
    [
      `POST ${RENDER_API_URL}/auth/login`,
      `GET ${RENDER_API_URL}/admin/dashboard`,
      `POST ${RENDER_API_URL}/auth/refresh`,
      `GET ${RENDER_API_URL}/admin/dashboard`,
      `POST ${RENDER_API_URL}/auth/refresh`,
      `GET ${RENDER_API_URL}/auth/me`,
      `POST ${RENDER_API_URL}/auth/logout`,
    ],
  );
  assert.ok(calls.every((c) => c.credentials === 'include'));
  assert.equal(calls[3].headers.authorization, 'Bearer access-token-2');
});

test('production client throws configuration error instead of calling relative /api when VITE_ADMIN_API_URL is missing', async () => {
  let fetchCalled = false;
  const client = createAdminApi({
    rawApiUrl: '',
    isProd: true,
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response(null, { status: 404 });
    },
  });

  assert.match(client.getApiConfigError(), /VITE_ADMIN_API_URL/);
  await assert.rejects(
    () => client.login({ email: 'admin@gmail.com', password: 'secret-placeholder' }),
    (error) => error.code === 'API_CONFIG_ERROR' && /VITE_ADMIN_API_URL/.test(error.message),
  );
  assert.equal(fetchCalled, false);
});
