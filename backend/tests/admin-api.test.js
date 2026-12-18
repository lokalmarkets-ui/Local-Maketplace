import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.PORT = '4000';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
process.env.JWT_ACCESS_TTL = '15m';
process.env.JWT_REFRESH_TTL = '7d';
process.env.ADMIN_APP_ORIGIN = 'http://localhost:5173';
process.env.PLATFORM_MERCHANT_ACCOUNT_NAME = 'Test merchant';
process.env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE = 'merchant-test-reference';
process.env.RESEND_API_KEY = 're_test_api_key';
process.env.PASSWORD_RESET_FROM_EMAIL = 'admin@example.test';

const { createApp } = await import('../src/app.js');
const { env, envSchema } = await import('../src/config/env.js');
const {
  AdminUser, AuditLog, Booking, CommissionRule, Customer, FinancialLedger,
  Payment, PayoutRequest, Refund, Role, Service, ServiceCategory, Settlement,
  Worker, WorkerEarning,
  SubscriptionPlan, Promotion, CmsPage, OperationalAlert, ComplianceRecord,
} = await import('../src/models/index.js');

let mongo;
let app;
let superAdmin;
let accessToken;
let superRole;

async function login(email, password = 'correct-horse-battery-staple') {
  return request(app).post('/api/auth/login').send({ email, password });
}

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri(), { autoIndex: true });
  app = createApp();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((Model) => Model.syncIndexes()));
  superRole = await Role.create({ name: 'Super Admin', permissions: ['*'], isSystem: true });
  superAdmin = new AdminUser({ name: 'Test Admin', email: 'admin@example.test', role: superRole.id });
  await superAdmin.setPassword('correct-horse-battery-staple');
  await superAdmin.save();
  const result = await login(superAdmin.email);
  assert.equal(result.status, 200);
  accessToken = result.body.data.accessToken;
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('login rejects invalid credentials and returns a usable JWT for valid credentials', async () => {
  const invalid = await login(superAdmin.email, 'wrong-password');
  assert.equal(invalid.status, 401);
  const valid = await login(superAdmin.email);
  assert.equal(valid.status, 200);
  assert.ok(valid.body.data.accessToken);
  assert.equal(valid.body.data.refreshToken, undefined);
  assert.match(valid.headers['set-cookie'][0], /HttpOnly/i);
});

test('authentication and role permissions protect admin APIs', async () => {
  assert.equal((await request(app).get('/api/admin/customers')).status, 401);
  const supportRole = await Role.create({ name: 'Support Staff', permissions: ['support:read'] });
  const staff = new AdminUser({ name: 'Support', email: 'support@example.test', role: supportRole.id });
  await staff.setPassword('correct-horse-battery-staple');
  await staff.save();
  const staffToken = (await login(staff.email)).body.data.accessToken;
  assert.equal((await request(app).get('/api/admin/customers').set('Authorization', `Bearer ${staffToken}`)).status, 403);
  assert.equal((await request(app).get('/api/admin/support-tickets').set('Authorization', `Bearer ${staffToken}`)).status, 200);
  assert.equal((await request(app).get('/api/admin/customers').set('Authorization', 'Bearer invalid')).status, 401);
});

test('refresh restores the session and logout invalidates access tokens', async () => {
  const signedIn = await login(superAdmin.email);
  const oldToken = signedIn.body.data.accessToken;
  const cookie = signedIn.headers['set-cookie'][0].split(';')[0];
  const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', cookie).send({});
  assert.equal(refreshed.status, 200);
  const newToken = refreshed.body.data.accessToken;
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`)).status, 200);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${newToken}`)).status, 200);
  const loggedOut = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${newToken}`);
  assert.equal(loggedOut.status, 204);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${newToken}`)).status, 401);
});

test('password reset sends the raw token through Resend without returning it and stores only its hash', async () => {
  const originalFetch = globalThis.fetch;
  let resendRequest;
  globalThis.fetch = async (url, options) => {
    resendRequest = { url: String(url), options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ id: 'email-test-id' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const response = await request(app).post('/api/auth/forgot-password').send({ email: superAdmin.email });
    assert.equal(response.status, 202);
    assert.equal(response.headers['x-development-reset-token'], undefined);
    assert.equal(resendRequest.url, 'https://api.resend.com/emails');
    assert.equal(resendRequest.body.from, process.env.PASSWORD_RESET_FROM_EMAIL);
    assert.equal(Array.isArray(resendRequest.body.to) ? resendRequest.body.to[0] : resendRequest.body.to, superAdmin.email);
    assert.match(resendRequest.body.text, /expires in 15 minutes/i);
    const token = resendRequest.body.text.match(/[a-f0-9]{64}/)?.[0];
    assert.ok(token);
    assert.equal(JSON.stringify(response.body).includes(token), false);
    const storedAdmin = await AdminUser.findById(superAdmin.id).select('+passwordResetHash +passwordResetExpiresAt');
    assert.equal(storedAdmin.passwordResetHash, crypto.createHash('sha256').update(token).digest('hex'));
    assert.notEqual(storedAdmin.passwordResetHash, token);
    assert.ok(storedAdmin.passwordResetExpiresAt.getTime() > Date.now());
    assert.ok(storedAdmin.passwordResetExpiresAt.getTime() <= Date.now() + 15 * 60 * 1000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('production configuration allows missing Resend and merchant settings but requires HTTPS', () => {
  const productionEnv = {
    ...process.env,
    NODE_ENV: 'production',
    ADMIN_APP_ORIGIN: 'https://admin.example.test',
    PLATFORM_MERCHANT_ACCOUNT_NAME: undefined,
    PLATFORM_MERCHANT_ACCOUNT_REFERENCE: undefined,
    RESEND_API_KEY: undefined,
    PASSWORD_RESET_FROM_EMAIL: undefined,
  };
  assert.equal(envSchema.safeParse(productionEnv).success, true);
  assert.equal(envSchema.safeParse({
    ...productionEnv,
    RESEND_API_KEY: 're_test_api_key',
    PASSWORD_RESET_FROM_EMAIL: 'admin@example.test',
  }).success, true);
  assert.equal(envSchema.safeParse({
    ...productionEnv,
    RESEND_API_KEY: 're_test_api_key',
  }).success, false);
  assert.equal(envSchema.safeParse({
    ...productionEnv,
    ADMIN_APP_ORIGIN: 'http://admin.example.test',
  }).success, false);
});

test('password reset fails closed when Resend configuration is missing', async () => {
  const apiKey = env.RESEND_API_KEY;
  const fromEmail = env.PASSWORD_RESET_FROM_EMAIL;
  env.RESEND_API_KEY = undefined;
  env.PASSWORD_RESET_FROM_EMAIL = undefined;
  try {
    const response = await request(app).post('/api/auth/forgot-password').send({ email: superAdmin.email });
    assert.equal(response.status, 503);
    assert.equal(JSON.stringify(response.body).includes('token'), false);
    const storedAdmin = await AdminUser.findById(superAdmin.id).select('+passwordResetHash');
    assert.equal(storedAdmin.passwordResetHash, undefined);
  } finally {
    env.RESEND_API_KEY = apiKey;
    env.PASSWORD_RESET_FROM_EMAIL = fromEmail;
  }
});

test('online payment recording requires merchant configuration and capture requires gateway evidence', async () => {
  const category = await ServiceCategory.create({ name: 'Electrical', slug: 'electrical' });
  const service = await Service.create({ name: 'Wiring', category: category.id, pricingType: 'fixed', pricePaise: 2500 });
  const customer = await Customer.create({ name: 'Payment Customer', email: 'payment@example.test' });
  const booking = await Booking.create({
    customer: customer.id,
    service: service.id,
    scheduledAt: new Date(Date.now() + 86400000),
    amountPaise: 2500,
  });
  const merchantName = env.PLATFORM_MERCHANT_ACCOUNT_NAME;
  const merchantReference = env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE;
  env.PLATFORM_MERCHANT_ACCOUNT_NAME = undefined;
  env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE = undefined;
  try {
    const online = await request(app).post('/api/admin/payments')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bookingId: booking.id, method: 'online', amountPaise: 2500, gatewayReference: 'GW-UNVERIFIED' });
    assert.equal(online.status, 503);
    const cash = await request(app).post('/api/admin/payments')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bookingId: booking.id, method: 'cash', amountPaise: 2500 });
    assert.equal(cash.status, 201);

    env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE = merchantReference;
    const unverifiedPayment = await Payment.create({
      booking: booking.id,
      customer: customer.id,
      method: 'online',
      amountPaise: 2500,
    });
    const capture = await request(app).post(`/api/admin/payments/${unverifiedPayment.id}/capture`)
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(capture.status, 409);
    assert.equal((await Payment.findById(unverifiedPayment.id)).status, 'pending');
    assert.equal(await FinancialLedger.countDocuments({ payment: unverifiedPayment.id }), 0);
  } finally {
    env.PLATFORM_MERCHANT_ACCOUNT_NAME = merchantName;
    env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE = merchantReference;
  }
});

test('customer CRUD/status and worker verification decisions are persisted and audited', async () => {
  const customerResponse = await request(app).post('/api/admin/customers')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name: 'A Customer', email: 'customer@example.test' });
  assert.equal(customerResponse.status, 201);
  const customerId = customerResponse.body.data._id;
  const suspended = await request(app).patch(`/api/admin/customers/${customerId}/status`)
    .set('Authorization', `Bearer ${accessToken}`).send({ status: 'suspended' });
  assert.equal(suspended.body.data.status, 'suspended');
  const customerList = await request(app).get('/api/admin/customers?q=customer').set('Authorization', `Bearer ${accessToken}`);
  assert.equal(customerList.status, 200, JSON.stringify(customerList.body));
  assert.equal(customerList.body.pagination.total, 1);

  const worker = await Worker.create({ name: 'Pending Worker', phone: '+911234567890' });
  const approved = await request(app).patch(`/api/admin/workers/${worker.id}/verification`)
    .set('Authorization', `Bearer ${accessToken}`).send({ status: 'approved', note: 'Documents checked' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.status, 'active');
  const stored = await Worker.findById(worker.id);
  assert.equal(stored.verificationStatus, 'approved');
  assert.equal(await AuditLog.countDocuments({ actor: superAdmin.id }), 4);

  const rejectedWorker = await Worker.create({ name: 'Rejected Worker', phone: '+911234567891' });
  const rejected = await request(app).patch(`/api/admin/workers/${rejectedWorker.id}/verification`)
    .set('Authorization', `Bearer ${accessToken}`).send({ status: 'rejected', note: 'Unreadable document' });
  assert.equal(rejected.body.data.verificationStatus, 'rejected');
  assert.equal(rejected.body.data.status, 'rejected');
});

test('service creation and booking status transitions persist', async () => {
  const category = await ServiceCategory.create({ name: 'Cleaning', slug: 'cleaning' });
  const serviceResponse = await request(app).post('/api/admin/services')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name: 'Home cleaning', category: category.id, pricingType: 'fixed', pricePaise: 250000 });
  assert.equal(serviceResponse.status, 201);
  const customer = await Customer.create({ name: 'Booker', email: 'booker@example.test' });
  const worker = await Worker.create({ name: 'Verified Worker', status: 'active', verificationStatus: 'approved' });
  const booking = await Booking.create({
    customer: customer.id, service: serviceResponse.body.data._id, worker: worker.id,
    scheduledAt: new Date(Date.now() + 86400000), amountPaise: 250000,
  });
  const result = await request(app).patch(`/api/admin/bookings/${booking.id}/status`)
    .set('Authorization', `Bearer ${accessToken}`).send({ status: 'confirmed' });
  assert.equal(result.body.data.status, 'confirmed');
  const invalid = await request(app).patch(`/api/admin/bookings/${booking.id}/status`)
    .set('Authorization', `Bearer ${accessToken}`).send({ status: 'completed' });
  assert.equal(invalid.status, 409);
});

test('service image upload rejects content that does not match an allowed image type', async () => {
  const response = await request(app).post(`/api/admin/services/${new mongoose.Types.ObjectId()}/images`)
    .set('Authorization', `Bearer ${accessToken}`)
    .attach('image', Buffer.from('not an image'), { filename: 'service.png', contentType: 'image/png' });
  assert.equal(response.status, 400);
});

test('payment capture, commission, refund, and ledger reversal use integer paise', async () => {
  const category = await ServiceCategory.create({ name: 'Repair', slug: 'repair' });
  const service = await Service.create({ name: 'Repair', category: category.id, pricingType: 'fixed', pricePaise: 10000 });
  const customer = await Customer.create({ name: 'Payer', email: 'payer@example.test' });
  const worker = await Worker.create({ name: 'Earner', status: 'active', verificationStatus: 'approved' });
  const booking = await Booking.create({
    customer: customer.id, service: service.id, worker: worker.id,
    scheduledAt: new Date(Date.now() + 86400000), amountPaise: 10000,
  });
  await CommissionRule.create({ name: 'Ten percent', type: 'percentage', value: 1000 });
  const paymentResponse = await request(app).post('/api/admin/payments').set('Authorization', `Bearer ${accessToken}`)
    .send({ bookingId: booking.id, method: 'online', amountPaise: 10000, gatewayReference: 'GW-TEST-1' });
  assert.equal(paymentResponse.status, 201);
  assert.equal(paymentResponse.body.data.merchantAccountReference, 'merchant-test-reference');
  const paymentId = paymentResponse.body.data._id;
  const capture = await request(app).post(`/api/admin/payments/${paymentId}/capture`).set('Authorization', `Bearer ${accessToken}`);
  assert.equal(capture.status, 200);
  assert.equal(capture.body.data.collectedIntoPlatform, true);
  assert.equal(await FinancialLedger.countDocuments({ accountType: 'worker', amountPaise: 9000 }), 1);
  const refund = await request(app).post('/api/admin/refunds').set('Authorization', `Bearer ${accessToken}`)
    .send({ paymentId, amountPaise: 5000, reason: 'Partial resolution' });
  assert.equal(refund.status, 201);
  const processed = await request(app).post(`/api/admin/refunds/${refund.body.data._id}/process`)
    .set('Authorization', `Bearer ${accessToken}`).send({ gatewayReference: 'REFUND-TEST-1' });
  assert.equal(processed.status, 200);
  assert.equal((await Payment.findById(paymentId)).refundedPaise, 5000);
  assert.equal(await FinancialLedger.countDocuments({ entryType: 'refund' }), 2);
  assert.equal(await WorkerEarning.countDocuments({ worker: worker.id, earnedPaise: 9000 }), 1);
  const earnedEntry = await FinancialLedger.findOne({ entryKey: `earning:${paymentId}` });
  const reversal = await request(app).post(`/api/admin/ledger/${earnedEntry.id}/reverse`)
    .set('Authorization', `Bearer ${accessToken}`);
  assert.equal(reversal.status, 201);
  assert.equal(reversal.body.data.amountPaise, -9000);
  const duplicateReversal = await request(app).post(`/api/admin/ledger/${earnedEntry.id}/reverse`)
    .set('Authorization', `Bearer ${accessToken}`);
  assert.equal(duplicateReversal.status, 409);
  await assert.rejects(
    FinancialLedger.findOneAndUpdate({ entryKey: `earning:${paymentId}` }, { $set: { amountPaise: 1 } }),
    /Ledger records are immutable/,
  );
});

test('payout settlement supports partial transfers and rejects duplicate processing', async () => {
  const worker = await Worker.create({ name: 'Paid Worker', status: 'active', verificationStatus: 'approved' });
  await FinancialLedger.create({
    entryKey: 'test-earned-balance', accountType: 'worker', accountId: worker.id,
    entryType: 'earning', amountPaise: 5000, description: 'Test earned amount',
  });
  const payout = await PayoutRequest.create({ worker: worker.id, amountPaise: 4000 });
  const approved = await request(app).post(`/api/admin/payouts/${payout.id}/approve`).set('Authorization', `Bearer ${accessToken}`);
  assert.equal(approved.body.data.status, 'approved');
  const transfer = async (amountPaise, key, reference) => request(app).post(`/api/admin/payouts/${payout.id}/settlements`)
    .set('Authorization', `Bearer ${accessToken}`)
    .set('Idempotency-Key', key)
    .send({ amountPaise, method: 'bank', reference });
  const first = await transfer(2500, 'test-settlement-1', 'UTR-TEST-1');
  assert.equal(first.status, 201);
  assert.equal((await PayoutRequest.findById(payout.id)).status, 'partially_settled');
  const repeated = await transfer(2500, 'test-settlement-1', 'UTR-TEST-1');
  assert.equal(repeated.status, 201);
  assert.equal(await Settlement.countDocuments({ payoutRequest: payout.id }), 1);
  assert.equal((await transfer(2000, 'test-settlement-2', 'UTR-TEST-2')).status, 409);
  const second = await transfer(1500, 'test-settlement-3', 'UTR-TEST-3');
  assert.equal(second.status, 201);
  assert.equal((await PayoutRequest.findById(payout.id)).status, 'settled');
  assert.equal(await FinancialLedger.countDocuments({ accountType: 'worker', entryType: 'payout' }), 2);
});

test('failed settlement attempts are recorded without paying down the request', async () => {
  const worker = await Worker.create({ name: 'Settlement Worker' });
  const payout = await PayoutRequest.create({ worker: worker.id, amountPaise: 1000 });
  await request(app).post(`/api/admin/payouts/${payout.id}/approve`).set('Authorization', `Bearer ${accessToken}`);
  const result = await request(app).post(`/api/admin/payouts/${payout.id}/settlements/failed`)
    .set('Authorization', `Bearer ${accessToken}`)
    .set('Idempotency-Key', 'failed-attempt-1')
    .send({ amountPaise: 1000, method: 'upi', reference: 'UPI-FAIL-1' });
  assert.equal(result.status, 201);
  assert.equal(result.body.data.status, 'failed');
  assert.equal((await PayoutRequest.findById(payout.id)).settledPaise, 0);
  assert.equal(await FinancialLedger.countDocuments({ accountType: 'worker', entryType: 'payout' }), 0);
});

test('subscriptions promotions CMS alerts and compliance modules persist', async () => {
  const plan = await request(app).post('/api/admin/subscriptions').set('Authorization', `Bearer ${accessToken}`)
    .send({ name: 'Premium Test', monthlyPaise: 149900, annualPaise: 1439000, entitlements: ['Featured Listing'], status: 'active' });
  assert.equal(plan.status, 201);

  const promotion = await request(app).post('/api/admin/promotions').set('Authorization', `Bearer ${accessToken}`)
    .send({ name: 'Summer AC', partner: 'CoolCare', placement: 'Home Hero', zone: 'Ahmedabad', startsAt: '2026-04-01', endsAt: '2026-04-30', status: 'draft' });
  assert.equal(promotion.status, 201);

  const cms = await request(app).post('/api/admin/cms').set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'Refund Policy', slug: 'refund-policy', languages: ['EN'], content: '', status: 'draft' });
  assert.equal(cms.status, 201);

  const alert = await request(app).post('/api/admin/risk-alerts').set('Authorization', `Bearer ${accessToken}`)
    .send({ type: 'gateway', title: 'Timeout spike', description: 'Gateway timeout anomaly', severity: 'high' });
  assert.equal(alert.status, 201);
  const acknowledged = await request(app).patch(`/api/admin/risk-alerts/${alert.body.data._id}`)
    .set('Authorization', `Bearer ${accessToken}`).send({ status: 'acknowledged' });
  assert.equal(acknowledged.body.data.status, 'acknowledged');

  const compliance = await request(app).post('/api/admin/compliance').set('Authorization', `Bearer ${accessToken}`)
    .send({ obligation: 'DPDP review', owner: 'Security', dueDate: '2026-06-30', status: 'scheduled' });
  assert.equal(compliance.status, 201);
  const approved = await request(app).post(`/api/admin/compliance/${compliance.body.data._id}/approve`)
    .set('Authorization', `Bearer ${accessToken}`).send({ status: 'compliant' });
  assert.equal(approved.body.data.status, 'compliant');
  assert.equal(await SubscriptionPlan.countDocuments(), 1);
  assert.equal(await Promotion.countDocuments(), 1);
  assert.equal(await CmsPage.countDocuments(), 1);
  assert.equal(await OperationalAlert.countDocuments(), 1);
  assert.equal(await ComplianceRecord.countDocuments(), 1);
});

test('health endpoint reports database readiness', async () => {
  const response = await request(app).get('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    status: 'ok',
    database: 'connected',
    timestamp: response.body.timestamp,
  });
});
