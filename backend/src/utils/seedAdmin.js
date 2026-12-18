import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { AdminUser, AuditLog, Permission, Role } from '../models/index.js';

export const ROLE_DEFINITIONS = [
  ['Super Admin', ['*']],
  ['Operations Manager', ['dashboard:read', 'customers:read', 'workers:read', 'workers:manage', 'workers:verify', 'services:read', 'services:manage', 'bookings:read', 'bookings:manage', 'support:read', 'support:manage', 'reviews:read', 'reviews:manage', 'notifications:read']],
  ['Finance Manager', ['dashboard:read', 'finance:read', 'finance:manage', 'payments:read', 'refunds:read', 'refunds:manage', 'payouts:read', 'payouts:manage']],
  ['Support Staff', ['dashboard:read', 'customers:read', 'workers:read', 'bookings:read', 'support:read', 'support:manage', 'refunds:read']],
];

export const RECOVERY_GUIDANCE = [
  'An admin account already exists, so no duplicate account was created.',
  'To recover access safely:',
  '1. Use the Forgot Password flow (POST /api/auth/forgot-password) if RESEND_API_KEY and PASSWORD_RESET_FROM_EMAIL are configured.',
  '2. Or ask another active Super Admin to sign in and manage/provision staff access via /api/admin/staff.',
  '3. Never drop or manually overwrite production AdminUser records without an approved recovery plan.',
].join('\n');

export function redactMongoUri(message) {
  return String(message || '').replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, 'mongodb://[redacted]@');
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    if (!stdin.isTTY) {
      reject(new Error('Interactive password prompt requires a TTY.'));
      return;
    }

    stdout.write(question);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Bootstrap cancelled by user.'));
          return;
        }
        if (ch === '\u0008' || ch === '\u007f') {
          if (value.length > 0) value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function promptForCredentials(existing = {}) {
  if (!process.stdin.isTTY) {
    throw new Error(
      'Missing SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, or SEED_ADMIN_PASSWORD (min 16 chars) in non-interactive mode.',
    );
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let name = existing.name;
  let email = existing.email;
  try {
    if (!name) {
      name = (await rl.question('Super Admin full name: ')).trim();
    }
    if (!email) {
      email = (await rl.question('Super Admin email: ')).trim().toLowerCase();
    }
  } finally {
    rl.close();
  }

  let password = existing.password;
  if (!password) {
    password = await promptHidden('Super Admin password (min 16 chars, hidden): ');
    const confirm = await promptHidden('Confirm Super Admin password (hidden): ');
    if (password !== confirm) {
      throw new Error('Passwords do not match.');
    }
  }

  return { name, email, password };
}

export async function ensureRolesAndPermissions() {
  const permissionKeys = [...new Set(
    ROLE_DEFINITIONS.flatMap(([, permissions]) => permissions).filter((key) => key !== '*'),
  )];
  await Permission.bulkWrite(permissionKeys.map((key) => ({
    updateOne: { filter: { key }, update: { $setOnInsert: { key } }, upsert: true },
  })));

  const roles = {};
  for (const [name, permissions] of ROLE_DEFINITIONS) {
    roles[name] = await Role.findOneAndUpdate(
      { name },
      { $setOnInsert: { name, permissions, isSystem: true } },
      { returnDocument: 'after', upsert: true },
    );
  }
  return roles;
}

export function validateBootstrapInput({ name, email, password }) {
  const trimmedName = String(name || '').trim();
  const normalizedEmail = String(email || '').trim().toLowerCase();

  if (!trimmedName || trimmedName.length > 120) {
    throw new Error('SEED_ADMIN_NAME is required and must be 120 characters or fewer.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('A valid SEED_ADMIN_EMAIL is required.');
  }
  if (typeof password !== 'string' || password.length < 16 || password.length > 128) {
    throw new Error('SEED_ADMIN_PASSWORD must be between 16 and 128 characters.');
  }

  return { name: trimmedName, email: normalizedEmail, password };
}

export async function bootstrapSuperAdmin({
  env = process.env,
  promptCredentials = promptForCredentials,
  logger = console,
} = {}) {
  const roles = await ensureRolesAndPermissions();
  const superAdminRole = roles['Super Admin'];
  if (!superAdminRole || !superAdminRole.permissions.includes('*')) {
    throw new Error('Super Admin role with ["*"] permissions could not be verified.');
  }

  if (await AdminUser.exists({})) {
    logger.log(`Roles and permissions ensured. ${RECOVERY_GUIDANCE}`);
    return { created: false, reason: 'admin_exists' };
  }

  const rawInput = {
    name: env.SEED_ADMIN_NAME,
    email: env.SEED_ADMIN_EMAIL,
    password: env.SEED_ADMIN_PASSWORD,
  };

  const resolvedInput = rawInput.name && rawInput.email && rawInput.password
    ? rawInput
    : await promptCredentials(rawInput);

  const { name, email, password } = validateBootstrapInput(resolvedInput);

  const admin = new AdminUser({
    name,
    email,
    role: superAdminRole._id,
    isActive: true,
  });
  await admin.setPassword(password);
  await admin.save();

  await AuditLog.create({
    actor: admin.id,
    action: 'admin.seed',
    resourceType: 'AdminUser',
    resourceId: admin.id,
    metadata: { email: admin.email },
  });

  const verified = await AdminUser.findById(admin.id).populate('role');
  if (
    !verified
    || verified.email !== email
    || verified.isActive !== true
    || verified.role?.name !== 'Super Admin'
    || !verified.role?.permissions?.includes('*')
  ) {
    throw new Error('Created Super Admin failed post-creation verification.');
  }

  delete env.SEED_ADMIN_NAME;
  delete env.SEED_ADMIN_EMAIL;
  delete env.SEED_ADMIN_PASSWORD;

  logger.log('Initial Super Admin created and verified:', {
    email: verified.email,
    isActive: verified.isActive,
    role: verified.role.name,
    permissions: verified.role.permissions,
  });
  logger.log('Remove any temporary SEED_ADMIN_* variables from your shell or environment immediately.');

  return {
    created: true,
    admin: {
      id: verified.id,
      name: verified.name,
      email: verified.email,
      isActive: verified.isActive,
      role: verified.role.name,
      permissions: verified.role.permissions,
    },
  };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCliEntry) {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
    await mongoose.connect(process.env.MONGODB_URI);
    await bootstrapSuperAdmin();
  } catch (error) {
    const message = redactMongoUri(error.message);
    console.error('Admin seed failed:', { name: error.name, code: error.code, message });
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
