export class CollabError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const VALID_ROLES = new Set(['OWNER', 'APPROVER', 'MEMBER', 'GUEST']);

export function resolveActorContext(headers = {}) {
  const tenantId = String(headers['x-tenant-id'] || headers.tenantId || 'acme').trim().toLowerCase();
  const role = String(headers['x-user-role'] || headers.role || 'OWNER').trim().toUpperCase();
  const actorId = String(headers['x-actor-id'] || headers.actorId || (role === 'OWNER' ? 'alice-owner' : role === 'MEMBER' ? 'bob-dev' : 'guest-viewer')).trim();
  if (!tenantId) throw new CollabError(400, 'MISSING_TENANT', '缺少 X-Tenant-Id 租户上下文');
  if (!VALID_ROLES.has(role)) throw new CollabError(400, 'INVALID_ROLE', `非法角色：${role}`);
  return { tenantId, role, actorId };
}

export function assertTenantAccess(actor, resourceTenantId) {
  if (!actor || actor.tenantId !== resourceTenantId) {
    throw new CollabError(403, 'TENANT_FORBIDDEN', `拒绝跨租户访问：当前租户 ${actor?.tenantId} 无权操作租户 ${resourceTenantId} 资源`);
  }
}

export function assertRoles(actor, allowedRoles, reason = '当前角色无权执行该操作') {
  if (!actor || !allowedRoles.includes(actor.role)) {
    throw new CollabError(403, 'ROLE_FORBIDDEN', `${reason}（当前角色：${actor?.role}）`);
  }
}
