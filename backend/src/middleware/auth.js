import jwt from 'jsonwebtoken';
import { AdminUser } from '../models/index.js';
import { env } from '../config/env.js';
import { HttpError, asyncHandler } from '../utils/errors.js';

export const authenticate = asyncHandler(async (req, res, next) => {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Authentication required');
  let claims;
  try {
    claims = jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: 'lokal-admin-api' });
  } catch {
    throw new HttpError(401, 'Invalid or expired access token');
  }
  const admin = await AdminUser.findById(claims.sub).populate('role');
  if (!admin || !admin.isActive || admin.tokenVersion !== claims.ver) {
    throw new HttpError(401, 'Session is no longer valid');
  }
  req.admin = admin;
  req.auth = claims;
  next();
});

export function requirePermission(permission) {
  return (req, res, next) => {
    if (req.admin.role?.name === 'Super Admin' || req.admin.permissions?.includes('*')) return next();
    const rolePermissions = req.admin.role?.permissions || [];
    if (!rolePermissions.includes(permission)) return next(new HttpError(403, 'Permission denied'));
    next();
  };
}
