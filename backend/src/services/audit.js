import { AuditLog } from '../models/index.js';

export function writeAudit({ actor, action, resourceType, resourceId, ip, metadata = {} }, session) {
  return AuditLog.create([{
    actor,
    action,
    resourceType,
    resourceId: resourceId?.toString(),
    ip,
    metadata,
  }], session ? { session, ordered: true } : undefined);
}
