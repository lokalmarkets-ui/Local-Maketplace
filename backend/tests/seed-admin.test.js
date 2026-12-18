import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { AdminUser, AuditLog, Role } from '../src/models/index.js';
import { RECOVERY_GUIDANCE, bootstrapSuperAdmin } from '../src/utils/seedAdmin.js';

let mongo;

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri(), { autoIndex: true });
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((Model) => Model.syncIndexes()));
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('bootstrapSuperAdmin creates the first Super Admin, verifies it, clears env creds, and never logs the password', async () => {
  const logs = [];
  const fakeEnv = {
    SEED_ADMIN_NAME: 'Primary Super Admin',
    SEED_ADMIN_EMAIL: 'SuperAdmin@Example.Test',
    SEED_ADMIN_PASSWORD: 'test-bootstrap-password-16plus',
  };

  const result = await bootstrapSuperAdmin({
    env: fakeEnv,
    logger: { log: (...args) => logs.push(args.map((a) => JSON.stringify(a)).join(' ')) },
  });

  assert.equal(result.created, true);
  assert.equal(result.admin.email, 'superadmin@example.test');
  assert.equal(result.admin.isActive, true);
  assert.equal(result.admin.role, 'Super Admin');
  assert.deepEqual(result.admin.permissions, ['*']);

  assert.equal(fakeEnv.SEED_ADMIN_NAME, undefined);
  assert.equal(fakeEnv.SEED_ADMIN_EMAIL, undefined);
  assert.equal(fakeEnv.SEED_ADMIN_PASSWORD, undefined);

  const saved = await AdminUser.findOne({ email: 'superadmin@example.test' }).select('+passwordHash').populate('role');
  assert.ok(saved);
  assert.equal(saved.isActive, true);
  assert.equal(saved.role.name, 'Super Admin');
  assert.equal(await saved.verifyPassword('test-bootstrap-password-16plus'), true);

  const audit = await AuditLog.findOne({ action: 'admin.seed', resourceId: saved.id });
  assert.ok(audit);

  const joinedLogs = logs.join('\n');
  assert.equal(joinedLogs.includes('test-bootstrap-password-16plus'), false);
  assert.equal(joinedLogs.includes(saved.passwordHash), false);
});

test('bootstrapSuperAdmin rejects passwords shorter than 16 characters', async () => {
  const fakeEnv = {
    SEED_ADMIN_NAME: 'Primary Super Admin',
    SEED_ADMIN_EMAIL: 'superadmin@example.test',
    SEED_ADMIN_PASSWORD: 'short-password',
  };

  await assert.rejects(
    () => bootstrapSuperAdmin({ env: fakeEnv, logger: { log: () => {} } }),
    /at least 16|between 16 and 128/i,
  );
  assert.equal(await AdminUser.countDocuments(), 0);
});

test('bootstrapSuperAdmin stops without creating a duplicate and logs recovery guidance when an admin exists', async () => {
  const role = await Role.create({ name: 'Super Admin', permissions: ['*'], isSystem: true });
  const existing = new AdminUser({ name: 'Existing Admin', email: 'existing@example.test', role: role.id });
  await existing.setPassword('existing-admin-password-16plus');
  await existing.save();

  const logs = [];
  let promptCalled = false;
  const result = await bootstrapSuperAdmin({
    env: {},
    promptCredentials: async () => {
      promptCalled = true;
      return {};
    },
    logger: { log: (...args) => logs.push(args.join(' ')) },
  });

  assert.equal(result.created, false);
  assert.equal(result.reason, 'admin_exists');
  assert.equal(promptCalled, false);
  assert.equal(await AdminUser.countDocuments(), 1);
  assert.match(logs.join('\n'), new RegExp(RECOVERY_GUIDANCE.split('\n')[0]));
});
