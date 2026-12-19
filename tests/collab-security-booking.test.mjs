import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkflowEngine } from '../server/collab/workflow-engine.mjs';
import { createBookingWebhookEngine, intervalsOverlap } from '../server/collab/booking-webhook-engine.mjs';

test('multi-tenant isolation and RBAC approval matrix block unauthorized access', () => {
  const wf = createWorkflowEngine();
  const acmeOwner = { tenantId: 'acme', role: 'OWNER', actorId: 'alice' };
  const acmeMember = { tenantId: 'acme', role: 'MEMBER', actorId: 'bob' };
  const acmeGuest = { tenantId: 'acme', role: 'GUEST', actorId: 'guest' };
  const betaOwner = { tenantId: 'beta', role: 'OWNER', actorId: 'zoe' };

  assert.throws(() => wf.createIssue(acmeGuest, { title: 'x' }), (e) => e.status === 403 && e.code === 'ROLE_FORBIDDEN');
  const issue = wf.createIssue(acmeMember, { title: '审批流门禁' });
  assert.throws(() => wf.transitionIssue(acmeOwner, issue.issueId, 'DONE'), (e) => e.status === 409 && e.code === 'INVALID_TRANSITION');
  wf.transitionIssue(acmeMember, issue.issueId, 'IN_PROGRESS');
  wf.transitionIssue(acmeMember, issue.issueId, 'IN_REVIEW');
  assert.throws(() => wf.transitionIssue(acmeMember, issue.issueId, 'DONE'), (e) => e.status === 403 && e.code === 'ROLE_FORBIDDEN');
  assert.throws(() => wf.transitionIssue(betaOwner, issue.issueId, 'DONE'), (e) => e.status === 403 && e.code === 'TENANT_FORBIDDEN');
  const done = wf.transitionIssue(acmeOwner, issue.issueId, 'DONE');
  assert.equal(done.status, 'DONE');
});

test('15 concurrent booking requests yield 1 success + 14 SLOT_CONFLICT and allow adjacent half-open slots', async () => {
  assert.equal(intervalsOverlap(10, 20, 20, 30), false);
  assert.equal(intervalsOverlap(10, 20, 19, 30), true);
  const bk = createBookingWebhookEngine({ webhookSecret: 's1' });
  const startMs = Date.UTC(2026, 11, 22, 14, 0, 0);
  const endMs = startMs + 3600_000;
  const res = await Promise.all(
    Array.from({ length: 15 }, (_, i) => Promise.resolve().then(() => {
      try {
        bk.createBooking({ tenantId: 'acme', role: 'MEMBER', actorId: `u${i}` }, { hostId: 'arch-lin', title: '并发抢槽', startMs, endMs });
        return 'OK';
      } catch (e) {
        return e.code;
      }
    })),
  );
  assert.equal(res.filter((x) => x === 'OK').length, 1);
  assert.equal(res.filter((x) => x === 'SLOT_CONFLICT').length, 14);
  const adj = bk.createBooking({ tenantId: 'acme', role: 'MEMBER', actorId: 'u-next' }, { hostId: 'arch-lin', title: '紧邻', startMs: endMs, endMs: endMs + 3600_000 });
  assert.ok(adj.bookingId);
});
