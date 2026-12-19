import { assertRoles, assertTenantAccess, CollabError } from './tenant-rbac.mjs';

const ALLOWED_TRANSITIONS = {
  BACKLOG: ['IN_PROGRESS'],
  IN_PROGRESS: ['IN_REVIEW', 'BACKLOG'],
  IN_REVIEW: ['IN_PROGRESS', 'DONE'],
  DONE: [],
};

export function createWorkflowEngine({ onEvent } = {}) {
  const issues = new Map();
  const auditLogs = [];
  let seq = 100;

  const seed = [
    { issueId: 'ISS-101', tenantId: 'acme', title: '多租户租户上下文中间件与越权阻断', priority: 'P0', status: 'IN_REVIEW', assigneeId: 'bob-dev', updatedAt: Date.now() - 3600_000 },
    { issueId: 'ISS-102', tenantId: 'acme', title: '半开区间排班防冲突算法单测', priority: 'P1', status: 'IN_PROGRESS', assigneeId: 'bob-dev', updatedAt: Date.now() - 1800_000 },
    { issueId: 'ISS-103', tenantId: 'acme', title: 'Webhook Outbox HMAC 密钥轮换方案', priority: 'P2', status: 'BACKLOG', assigneeId: 'alice-owner', updatedAt: Date.now() - 900_000 },
    { issueId: 'ISS-201', tenantId: 'beta', title: 'Beta 独立租户机密财务工单', priority: 'P0', status: 'IN_PROGRESS', assigneeId: 'zoe-beta', updatedAt: Date.now() - 600_000 },
  ];
  for (const s of seed) issues.set(s.issueId, { ...s });

  function appendAudit(actor, action, targetId, before, after) {
    const entry = {
      auditId: `AUD-${auditLogs.length + 1}`,
      tenantId: actor.tenantId,
      actorId: actor.actorId,
      actorRole: actor.role,
      action,
      targetId,
      before,
      after,
      at: Date.now(),
    };
    auditLogs.unshift(entry);
    return entry;
  }

  function listIssues(actor) {
    return Array.from(issues.values())
      .filter((i) => i.tenantId === actor.tenantId)
      .map((i) => ({ ...i }));
  }

  function createIssue(actor, { title, priority = 'P1', assigneeId } = {}) {
    assertRoles(actor, ['OWNER', 'APPROVER', 'MEMBER'], 'GUEST 访客不允许创建工单');
    if (!title || !String(title).trim()) {
      throw new CollabError(400, 'INVALID_TITLE', '工单标题不能为空');
    }
    seq += 1;
    const issueId = `ISS-${seq + 100}`;
    const issue = {
      issueId,
      tenantId: actor.tenantId,
      title: String(title).trim(),
      priority,
      status: 'BACKLOG',
      assigneeId: assigneeId || actor.actorId,
      updatedAt: Date.now(),
    };
    issues.set(issueId, issue);
    appendAudit(actor, 'ISSUE_CREATED', issueId, null, { status: issue.status, title: issue.title });
    onEvent?.(actor.tenantId, 'issue.created', { issueId, status: issue.status });
    return { ...issue };
  }

  function transitionIssue(actor, issueId, targetStatus) {
    const issue = issues.get(issueId);
    if (!issue) throw new CollabError(404, 'ISSUE_NOT_FOUND', `工单不存在：${issueId}`);
    assertTenantAccess(actor, issue.tenantId);
    assertRoles(actor, ['OWNER', 'APPROVER', 'MEMBER'], 'GUEST 访客不允许流转工单');

    const allowed = ALLOWED_TRANSITIONS[issue.status] || [];
    if (!allowed.includes(targetStatus)) {
      throw new CollabError(409, 'INVALID_TRANSITION', `非法状态机跃迁：${issue.status} 不允许直接流转至 ${targetStatus}`);
    }
    if (targetStatus === 'DONE') {
      assertRoles(actor, ['OWNER', 'APPROVER'], '终态验收 DONE 仅允许 OWNER/APPROVER 审批');
    }

    const before = { status: issue.status };
    issue.status = targetStatus;
    issue.updatedAt = Date.now();
    const after = { status: issue.status };
    appendAudit(actor, 'ISSUE_TRANSITION', issueId, before, after);
    onEvent?.(actor.tenantId, 'issue.transitioned', { issueId, from: before.status, to: after.status });
    return { ...issue };
  }

  function listAuditLogs(actor) {
    return auditLogs.filter((l) => l.tenantId === actor.tenantId).slice(0, 40);
  }

  return { listIssues, createIssue, transitionIssue, listAuditLogs, appendAudit };
}
