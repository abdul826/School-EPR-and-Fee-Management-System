/** Request metadata recorded with sessions and audit entries. */
export function requestMeta(req) {
  return { ip: req.ip, userAgent: req.get('user-agent'), requestId: req.id };
}

/** Appends an entry to the current school's immutable audit log. */
export function auditTenant(tenant, meta, entry) {
  return tenant.models.AuditLog.create({
    ...entry,
    ip: meta?.ip,
    requestId: meta?.requestId,
  });
}
