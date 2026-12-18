import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { AdminUser, Role } from '../src/models/index.js';
import { resetAdminPassword } from '../src/scripts/resetAdminPassword.js';

let mongo;
let superRole;
let activeAdmin;

const INITIAL_PASSWORD = 'initial-super-admin-password-16';
const NEW_PASSWORD = 'updated-super-admin-password-16';

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri(), { autoIndex: true });
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((Model) => Model.syncIndexes()));

  superRole = await Role.create({ name: 'Super Admin', permissions: ['*'], isSystem: true });
  activeAdmin = new AdminUser({
    name: 'Primary Super Admin',
    email: 'admin@example.test',
    role: superRole._id,
    isActive: true,
    tokenVersion: 3,
  });
  await activeAdmin.setPassword(INITIAL_PASSWORD);
  await activeAdmin.save();
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('resetAdminPassword updates password hash, verifies it, preserves account fields, and never logs secrets', async () => {
  const logs = [];
  const result = await resetAdminPassword({
    promptEmail: async () => '  ADMIN@Example.Test  ',
    promptPasswords: async () => ({
      newPassword: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    }),
    logger: { log: (...args) => logs.push(args.map((a) => JSON.stringify(a)).join(' ')) },
  });

  assert.equal(result.updated, true);
  assert.equal(result.email, 'admin@example.test');
  assert.equal(result.isActive, true);
  assert.equal(result.role, 'Super Admin');

  const reloaded = await AdminUser.findById(activeAdmin._id).select('+passwordHash').populate('role');
  assert.equal(reloaded.email, 'admin@example.test');
  assert.equal(reloaded.name, 'Primary Super Admin');
  assert.equal(reloaded.role.name, 'Super Admin');
  assert.deepEqual(reloaded.role.permissions, ['*']);
  assert.equal(reloaded.isActive, true);
  assert.equal(reloaded.tokenVersion, 3);
  assert.equal(await reloaded.verifyPassword(NEW_PASSWORD), true);
  assert.equal(await reloaded.verifyPassword(INITIAL_PASSWORD), false);

  const joinedLogs = logs.join('\n');
  assert.equal(joinedLogs.includes(NEW_PASSWORD), false);
  assert.equal(joinedLogs.includes(reloaded.passwordHash), false);
});

test('resetAdminPassword rejects missing admin email', async () => {
  let promptedForPassword = false;
  await assert.rejects(
    () => resetAdminPassword({
      promptEmail: async () => 'missing@example.test',
      promptPasswords: async () => {
        promptedForPassword = true;
        return { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };
      },
      logger: { log: () => {} },
    }),
    /No admin account found/i,
  );
  assert.equal(promptedForPassword, false);
});

test('resetAdminPassword rejects inactive admin account', async () => {
  await AdminUser.updateOne({ _id: activeAdmin._id }, { $set: { isActive: false } });
  let promptedForPassword = false;

  await assert.rejects(
    () => resetAdminPassword({
      promptEmail: async () => 'admin@example.test',
      promptPasswords: async () => {
        promptedForPassword = true;
        return { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };
      },
      logger: { log: () => {} },
    }),
    /inactive/i,
  );
  assert.equal(promptedForPassword, false);
});

test('resetAdminPassword rejects password mismatch and leaves existing password intact', async () => {
  await assert.rejects(
    () => resetAdminPassword({
      promptEmail: async () => 'admin@example.test',
      promptPasswords: async () => ({
        newPassword: NEW_PASSWORD,
        confirmPassword: `${NEW_PASSWORD}-different`,
      }),
      logger: { log: () => {} },
    }),
    /does not match/i,
  );

  const reloaded = await AdminUser.findById(activeAdmin._id).select('+passwordHash');
  assert.equal(await reloaded.verifyPassword(INITIAL_PASSWORD), true);
});

test('resetAdminPassword validates email format and password length bounds (16-128)', async () => {
  await assert.rejects(
    () => resetAdminPassword({
      promptEmail: async () => 'not-an-email',
      promptPasswords: async () => ({ newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }),
      logger: { log: () => {} },
    }),
    /valid admin email/i,
  );

  await assert.rejects(
    () => resetAdminPassword({
      promptEmail: async () => 'admin@example.test',
      promptPasswords: async () => ({ newPassword: 'short-password', confirmPassword: 'short-password' }),
      logger: { log: () => {} },
    }),
    /between 16 and 128/i,
  );

  const tooLong = 'a'.repeat(129);
  await assert.rejects(
    () => resetAdminPassword({
      promptEmail: async () => 'admin@example.test',
      promptPasswords: async () => ({ newPassword: tooLong, confirmPassword: tooLong }),
      logger: { log: () => {} },
    }),
    /between 16 and 128/i,
  );

  const reloaded = await AdminUser.findById(activeAdmin._id).select('+passwordHash');
  assert.equal(await reloaded.verifyPassword(INITIAL_PASSWORD), true);
});
