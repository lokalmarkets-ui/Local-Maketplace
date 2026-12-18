import 'dotenv/config';
import mongoose from 'mongoose';
import { AdminUser, AuditLog, Permission, Role } from '../models/index.js';

const definitions = [
  ['Super Admin', ['*']],
  ['Operations Manager', ['dashboard:read', 'customers:read', 'workers:read', 'workers:manage', 'workers:verify', 'services:read', 'services:manage', 'bookings:read', 'bookings:manage', 'support:read', 'support:manage', 'reviews:read', 'reviews:manage', 'notifications:read']],
  ['Finance Manager', ['dashboard:read', 'finance:read', 'finance:manage', 'payments:read', 'refunds:read', 'refunds:manage', 'payouts:read', 'payouts:manage']],
  ['Support Staff', ['dashboard:read', 'customers:read', 'workers:read', 'bookings:read', 'support:read', 'support:manage', 'refunds:read']],
];

try {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(process.env.MONGODB_URI);
  const permissionKeys = [...new Set(definitions.flatMap(([, permissions]) => permissions).filter((key) => key !== '*'))];
  await Permission.bulkWrite(permissionKeys.map((key) => ({
    updateOne: { filter: { key }, update: { $setOnInsert: { key } }, upsert: true },
  })));
  const roles = {};
  for (const [name, permissions] of definitions) {
    roles[name] = await Role.findOneAndUpdate(
      { name },
      { $setOnInsert: { name, permissions, isSystem: true } },
      { returnDocument: 'after', upsert: true },
    );
  }
  if (await AdminUser.exists({})) {
    console.log('Roles and permissions ensured; an admin already exists, so no account was created.');
  } else {
    const { SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_ADMIN_NAME } = process.env;
    if (!SEED_ADMIN_EMAIL || !SEED_ADMIN_PASSWORD || !SEED_ADMIN_NAME || SEED_ADMIN_PASSWORD.length < 16) {
      throw new Error('For the first admin only, set SEED_ADMIN_EMAIL, SEED_ADMIN_NAME and a SEED_ADMIN_PASSWORD of at least 16 characters, then rerun the seed command.');
    }
    const admin = new AdminUser({
      name: SEED_ADMIN_NAME,
      email: SEED_ADMIN_EMAIL,
      role: roles['Super Admin']._id,
    });
    await admin.setPassword(SEED_ADMIN_PASSWORD);
    await admin.save();
    await AuditLog.create({
      actor: admin.id,
      action: 'admin.seed',
      resourceType: 'AdminUser',
      resourceId: admin.id,
      metadata: { email: admin.email },
    });
    console.log('Initial Super Admin created. Remove the seed credentials from the environment immediately.');
  }
} catch (error) {
  const message = String(error.message || '').replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, 'mongodb://[redacted]@');
  console.error('Admin seed failed:', { name: error.name, code: error.code, message });
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
