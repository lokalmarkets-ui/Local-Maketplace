import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const vercelConfig = JSON.parse(
  readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'),
);

// Convert Vercel path pattern "/((?!api/|assets/|stitch-admin/).*)" to JS RegExp
function compileRewriteSource(source) {
  return new RegExp(`^${source}$`);
}

test('vercel.json defines a single non-conflicting SPA fallback rewrite to /index.html', () => {
  assert.equal(Array.isArray(vercelConfig.rewrites), true);
  assert.equal(vercelConfig.rewrites.length, 1);
  assert.equal(vercelConfig.rewrites[0].destination, '/index.html');
});

test('SPA rewrite matches frontend routes and excludes static assets and /api paths', () => {
  const matcher = compileRewriteSource(vercelConfig.rewrites[0].source);

  const spaRoutes = [
    '/',
    '/login',
    '/admin',
    '/admin/dashboard',
    '/admin/customers',
    '/admin/workers',
    '/admin/freelancers',
    '/admin/categories',
    '/admin/documents/507f1f77bcf86cd799439011',
  ];
  for (const route of spaRoutes) {
    assert.equal(matcher.test(route), true, `Expected SPA rewrite to match ${route}`);
  }

  const excludedPaths = [
    '/assets/index-1234.js',
    '/assets/index-1234.css',
    '/stitch-admin/stitch-tailwind.css',
    '/stitch-admin/frame-navigation.js',
    '/stitch-admin/adm_02_customer_management/code.html',
    '/api/auth/login',
    '/api/health',
  ];
  for (const assetPath of excludedPaths) {
    assert.equal(matcher.test(assetPath), false, `Expected SPA rewrite to exclude ${assetPath}`);
  }
});

test('React Router configuration includes /login, /admin, /admin/customers, /admin/categories, and /admin/* fallback', () => {
  const appSource = readFileSync(new URL('../src/app/App.jsx', import.meta.url), 'utf8');
  const screensSource = readFileSync(new URL('../src/app/adminScreens.js', import.meta.url), 'utf8');

  assert.match(appSource, /path:\s*'\/login'/);
  assert.match(appSource, /path:\s*'\/admin'/);
  assert.match(appSource, /path:\s*'\*'/);
  assert.match(screensSource, /route:\s*'customers'/);
  assert.match(screensSource, /route:\s*'freelancers'/);
  assert.match(screensSource, /route:\s*'categories'/);
});
