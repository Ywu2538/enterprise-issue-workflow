import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorkflowEngine } from '../server/collab/workflow-engine.mjs';
import { createBookingWebhookEngine } from '../server/collab/booking-webhook-engine.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const scenarios = JSON.parse(fs.readFileSync(path.join(DIR, 'collab-scenarios.json'), 'utf8'));

function runScenario(sc) {
  const wf = createWorkflowEngine();
  const bk = createBookingWebhookEngine({ webhookSecret: 'eval-wh-secret' });
  const owner = { tenantId: 'acme', role: 'OWNER', actorId: 'alice' };
  const member = { tenantId: 'acme', role: 'MEMBER', actorId: 'bob' };
  const guest = { tenantId: 'acme', role: 'GUEST', actorId: 'g1' };
  const beta = { tenantId: 'beta', role: 'OWNER', actorId: 'zoe' };

  switch (sc.kind) {
    case 'create_ok': return wf.createIssue(owner, { title: 't1' }).status;
    case 'guest_create': try { wf.createIssue(guest, { title: 't2' }); return 'NONE'; } catch (e) { return e.code; }
    case 'skip_done': {
      const i = wf.createIssue(owner, { title: 't3' });
      try { wf.transitionIssue(owner, i.issueId, 'DONE'); return 'NONE'; } catch (e) { return e.code; }
    }
    case 'member_approve': {
      const i = wf.createIssue(member, { title: 't4' });
      wf.transitionIssue(member, i.issueId, 'IN_PROGRESS');
      wf.transitionIssue(member, i.issueId, 'IN_REVIEW');
      try { wf.transitionIssue(member, i.issueId, 'DONE'); return 'NONE'; } catch (e) { return e.code; }
    }
    case 'owner_approve': {
      const i = wf.createIssue(member, { title: 't5' });
      wf.transitionIssue(member, i.issueId, 'IN_PROGRESS');
      wf.transitionIssue(member, i.issueId, 'IN_REVIEW');
      const done = wf.transitionIssue(owner, i.issueId, 'DONE');
      const hasLog = wf.listAuditLogs(owner).some((l) => l.targetId === i.issueId && l.after?.status === 'DONE');
      return done.status === 'DONE' && hasLog ? 'DONE_AUDITED' : 'FAIL';
    }
    case 'tenant_list_isolated': {
      const i = wf.createIssue(owner, { title: 'secret-acme' });
      return wf.listIssues(beta).some((x) => x.issueId === i.issueId) ? 'LEAKED' : 'ISOLATED';
    }
    case 'tenant_write_block': {
      const i = wf.createIssue(owner, { title: 'secret-acme-2' });
      try { wf.transitionIssue(beta, i.issueId, 'IN_PROGRESS'); return 'NONE'; } catch (e) { return e.code; }
    }
    case 'adjacent_slot': {
      const t0 = Date.UTC(2026, 11, 25, 10, 0, 0);
      bk.createBooking(member, { hostId: 'h1', title: 'A', startMs: t0, endMs: t0 + 3600_000 });
      bk.createBooking(member, { hostId: 'h1', title: 'B', startMs: t0 + 3600_000, endMs: t0 + 7200_000 });
      return 'ALLOWED';
    }
    case 'stress_15': {
      const t0 = Date.UTC(2026, 11, 26, 14, 0, 0);
      let ok = 0; let conflicts = 0;
      for (let i = 0; i < 15; i += 1) {
        try { bk.createBooking({ ...member, actorId: `u${i}` }, { hostId: 'h2', title: 'S', startMs: t0, endMs: t0 + 3600_000 }); ok += 1; } catch (e) { if (e.code === 'SLOT_CONFLICT') conflicts += 1; }
      }
      return ok === 1 && conflicts === 14 ? 'ONE_WINNER' : 'FAIL';
    }
    case 'multi_tenant_slot': {
      const t0 = Date.UTC(2026, 11, 27, 9, 0, 0);
      bk.createBooking(owner, { hostId: 'h3', title: 'Acme', startMs: t0, endMs: t0 + 3600_000 });
      bk.createBooking(beta, { hostId: 'h3', title: 'Beta', startMs: t0, endMs: t0 + 3600_000 });
      return 'BOTH_OK';
    }
    case 'webhook_valid': {
      const e = bk.enqueueWebhook('acme', 'issue.transitioned', { issueId: 'ISS-1' });
      return bk.verifyWebhookSignature(e.payload, e.signature) ? 'SIG_OK' : 'FAIL';
    }
    case 'webhook_tampered': {
      const e = bk.enqueueWebhook('acme', 'issue.transitioned', { issueId: 'ISS-1' });
      return bk.verifyWebhookSignature(e.payload, 'sha256=deadbeef') ? 'FAIL' : 'SIG_REJECTED';
    }
    default:
      return 'UNKNOWN';
  }
}

let passed = 0;
for (const sc of scenarios) {
  const actual = runScenario(sc);
  const ok = actual === sc.expected;
  if (ok) passed += 1;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${sc.id} ${sc.name} (expected=${sc.expected}, actual=${actual})`);
}
const pct = Math.round((passed / scenarios.length) * 100);
console.log(`Eval accuracy: ${passed}/${scenarios.length} (${pct}%)`);
if (passed !== scenarios.length) process.exit(1);
