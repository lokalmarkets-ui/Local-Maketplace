import { Router } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AdminUser } from '../models/index.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { credentialsSchema, passwordSchema } from '../validators/schemas.js';
import { env } from '../config/env.js';
import { HttpError, asyncHandler } from '../utils/errors.js';
import { writeAudit } from '../services/audit.js';

const router = Router();
const issue = (admin) => ({
  accessToken: jwt.sign(
    { sub: admin.id, ver: admin.tokenVersion },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_TTL, issuer: 'lokal-admin-api' },
  ),
  refreshToken: jwt.sign(
    { sub: admin.id, ver: admin.tokenVersion, type: 'refresh' },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_TTL, issuer: 'lokal-admin-api' },
  ),
});

function sendSession(res, admin) {
  const tokens = issue(admin);
  res.cookie('lokal_admin_refresh', tokens.refreshToken, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.json({
    data: {
      accessToken: tokens.accessToken,
      admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role.name, permissions: admin.role.permissions },
    },
  });
}

router.post('/login', validate(credentialsSchema), asyncHandler(async (req, res) => {
  const { email, password } = req.validated.body;
  const admin = await AdminUser.findOne({ email }).select('+passwordHash').populate('role');
  if (!admin || !admin.isActive || !(await admin.verifyPassword(password))) {
    throw new HttpError(401, 'Invalid email or password');
  }
  admin.lastLoginAt = new Date();
  await admin.save();
  await writeAudit({ actor: admin.id, action: 'admin.login', resourceType: 'AdminUser', resourceId: admin.id, ip: req.ip });
  sendSession(res, admin);
}));

router.post('/refresh', asyncHandler(async (req, res) => {
  const token = req.cookies?.lokal_admin_refresh;
  if (typeof token !== 'string') throw new HttpError(401, 'Refresh token required');
  let claims;
  try {
    claims = jwt.verify(token, env.JWT_REFRESH_SECRET, { issuer: 'lokal-admin-api' });
  } catch {
    throw new HttpError(401, 'Invalid or expired refresh token');
  }
  if (claims.type !== 'refresh') throw new HttpError(401, 'Invalid refresh token');
  const admin = await AdminUser.findById(claims.sub).populate('role');
  if (!admin || !admin.isActive || admin.tokenVersion !== claims.ver) throw new HttpError(401, 'Session is no longer valid');
  sendSession(res, admin);
}));

router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  await AdminUser.updateOne({ _id: req.admin.id }, { $inc: { tokenVersion: 1 } });
  res.clearCookie('lokal_admin_refresh', {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/api/auth',
  });
  await writeAudit({ actor: req.admin.id, action: 'admin.logout', resourceType: 'AdminUser', resourceId: req.admin.id, ip: req.ip });
  res.status(204).end();
}));

router.get('/me', authenticate, (req, res) => {
  res.json({ data: { id: req.admin.id, name: req.admin.name, email: req.admin.email, role: req.admin.role.name, permissions: req.admin.role.permissions } });
});

router.post('/change-password', authenticate, validate(passwordSchema), asyncHandler(async (req, res) => {
  const admin = await AdminUser.findById(req.admin.id).select('+passwordHash');
  if (!(await admin.verifyPassword(req.validated.body.currentPassword))) throw new HttpError(400, 'Current password is incorrect');
  await admin.setPassword(req.validated.body.newPassword);
  admin.tokenVersion += 1;
  await admin.save();
  await writeAudit({ actor: admin.id, action: 'admin.password_change', resourceType: 'AdminUser', resourceId: admin.id, ip: req.ip });
  res.status(204).end();
}));

router.post('/forgot-password', asyncHandler(async (req, res) => {
  const email = String(req.body?.email || '').toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Valid email is required');
  const admin = await AdminUser.findOne({ email, isActive: true });
  if (admin) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    admin.passwordResetHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    admin.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await admin.save();
    if (env.PASSWORD_RESET_DELIVERY_URL) {
      const response = await fetch(env.PASSWORD_RESET_DELIVERY_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${env.PASSWORD_RESET_DELIVERY_TOKEN}`,
        },
        body: JSON.stringify({ email, token: rawToken, expiresInMinutes: 15 }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new HttpError(502, 'Password reset delivery failed');
    } else if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') {
      throw new HttpError(503, 'Password reset delivery is not configured');
    } else {
      res.set('X-Development-Reset-Token', rawToken);
    }
  }
  res.status(202).json({ message: 'If the account exists, password reset instructions will be sent.' });
}));

router.post('/reset-password', asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (typeof token !== 'string' || typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128) {
    throw new HttpError(400, 'A valid reset token and password of at least 12 characters are required');
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const admin = await AdminUser.findOne({
    passwordResetHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
    isActive: true,
  }).select('+passwordHash +passwordResetHash +passwordResetExpiresAt');
  if (!admin) throw new HttpError(400, 'Reset token is invalid or expired');
  await admin.setPassword(newPassword);
  admin.passwordResetHash = undefined;
  admin.passwordResetExpiresAt = undefined;
  admin.tokenVersion += 1;
  await admin.save();
  await writeAudit({ actor: admin.id, action: 'admin.password_reset', resourceType: 'AdminUser', resourceId: admin.id, ip: req.ip });
  res.status(204).end();
}));

export default router;
