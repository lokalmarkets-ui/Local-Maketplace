import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { AdminUser } from '../models/index.js';

export function redactMongoUri(message) {
  return String(message || '').replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, 'mongodb://[redacted]@');
}

export function normalizeAndValidateEmail(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('A valid admin email address is required.');
  }
  return email;
}

export function validateNewPassword(password, confirmPassword) {
  if (typeof password !== 'string' || password.length < 16 || password.length > 128) {
    throw new Error('New password must be between 16 and 128 characters.');
  }
  if (password !== confirmPassword) {
    throw new Error('Password confirmation does not match.');
  }
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    if (!stdin.isTTY) {
      reject(new Error('Interactive terminal (TTY) is required for hidden password input.'));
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
          reject(new Error('Password reset cancelled by user.'));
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

async function defaultPromptEmail() {
  if (!process.stdin.isTTY) {
    throw new Error('Interactive terminal (TTY) is required to enter admin email and password.');
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question('Existing admin email: ');
  } finally {
    rl.close();
  }
}

async function defaultPromptPasswords() {
  const newPassword = await promptHidden('New password (16-128 chars, hidden): ');
  const confirmPassword = await promptHidden('Confirm new password (hidden): ');
  return { newPassword, confirmPassword };
}

export async function resetAdminPassword({
  promptEmail = defaultPromptEmail,
  promptPasswords = defaultPromptPasswords,
  logger = console,
} = {}) {
  const rawEmail = await promptEmail();
  const email = normalizeAndValidateEmail(rawEmail);

  const admin = await AdminUser.findOne({ email }).select('+passwordHash').populate('role');
  if (!admin) {
    throw new Error(`No admin account found for ${email}.`);
  }
  if (!admin.isActive) {
    throw new Error(`Admin account ${email} is inactive and cannot be reset via this utility.`);
  }

  const { newPassword, confirmPassword } = await promptPasswords();
  validateNewPassword(newPassword, confirmPassword);

  await admin.setPassword(newPassword);
  await admin.save();

  const verifiedAdmin = await AdminUser.findById(admin.id).select('+passwordHash').populate('role');
  if (!verifiedAdmin || !(await verifiedAdmin.verifyPassword(newPassword))) {
    throw new Error('Password verification failed after saving.');
  }

  logger.log('Admin password updated and verified:', {
    email: verifiedAdmin.email,
    isActive: verifiedAdmin.isActive,
    role: verifiedAdmin.role?.name || null,
  });

  return {
    updated: true,
    email: verifiedAdmin.email,
    isActive: verifiedAdmin.isActive,
    role: verifiedAdmin.role?.name || null,
  };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCliEntry) {
  let connected = false;
  try {
    if (!process.stdin.isTTY) {
      throw new Error('Run this command in an interactive terminal (TTY) so the password can be entered securely.');
    }
    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required.');
    }
    await mongoose.connect(process.env.MONGODB_URI);
    connected = true;
    await resetAdminPassword();
  } catch (error) {
    const message = redactMongoUri(error.message);
    console.error('Admin password reset failed:', { name: error.name, code: error.code, message });
    process.exitCode = 1;
  } finally {
    if (connected) {
      await mongoose.disconnect();
    }
  }
}
