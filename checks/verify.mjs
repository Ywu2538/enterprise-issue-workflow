#!/usr/bin/env node
/**
 * SuperUnknown Course Pipeline Black-Box Auto-Grader
 * Course #6: enterprise-issue-workflow (PlaneFlow Multi-Tenant Kanban, RBAC Workflow & Conflict-Free Booking)
 * Zero external dependencies — runs cleanly on Node 22+ locally and in GitHub Actions / Gitee Go.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_PATH = path.join(ROOT, 'checks', 'manifest.json');
const SELF_PATH = path.join(ROOT, 'checks', 'verify.mjs');

function fail(mod, step, file, reason) {
  const msg = `::error file=${file},title=SU_FAIL|${mod}|step=${step}|ts::${reason}`;
  console.error(msg);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### ❌ ${mod} (step ${step})\n- File: \`${file}\`\n- Reason: ${reason}\n\n`,
    );
  }
  process.exit(1);
}

function readText(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) return '';
  return fs.readFileSync(p, 'utf8');
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function assertFileKeywords(mod, step, rel, minLen, patterns) {
  const txt = readText(rel);
  if (txt.trim().length < minLen) {
    fail(mod, step, rel, `${rel} 内容过短（当前 ${txt.trim().length} 字符，需至少 ${minLen} 字符并移除 TODO 占位）`);
  }
  if (/TODO_STARTER_PLACEHOLDER/.test(txt)) {
    fail(mod, step, rel, `${rel} 仍包含初始 TODO 占位符，请完成实际内容`);
  }
  for (const [regex, hint] of patterns) {
    if (!regex.test(txt)) {
      fail(mod, step, rel, `${rel} 缺少关键规范：${hint}`);
    }
  }
}

function checkIntegrity() {
  if (!fs.existsSync(MANIFEST_PATH)) fail('integrity', 0, 'checks/manifest.json', 'Missing checks/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const actual = crypto.createHash('sha256').update(fs.readFileSync(SELF_PATH)).digest('hex');
  if (actual !== manifest.verifySha256) {
    fail('integrity', 0, 'checks/verify.mjs', `verify.mjs SHA-256 mismatch (expected ${manifest.verifySha256}, got ${actual})`);
  }
  console.log(`[PASS] integrity checks/verify.mjs sha256=${actual.slice(0, 12)}...`);
}

function httpJson(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(raw); } catch { json = null; }
          resolve({ status: res.statusCode, headers: res.headers, raw, json });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function importFresh(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) throw new Error(`Missing ${rel}`);
  return import(`${pathToFileURL(full).href}?t=${Date.now()}-${Math.random()}`);
}

const MODULES = {
  'collab-prd': [
    async () => {
      assertFileKeywords('collab-prd', 1, 'docs/prd.md', 400, [
        [/多租户|Tenant|workspace/i, '多租户工作空间隔离边界'],
        [/OWNER/, 'OWNER 角色权限'],
        [/MEMBER/, 'MEMBER 角色权限'],
        [/GUEST/, 'GUEST 只读访客权限'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-prd', 2, 'docs/prd.md', 620, [
        [/BACKLOG/, 'BACKLOG 初始态'],
        [/IN_PROGRESS/, 'IN_PROGRESS 开发中态'],
        [/IN_REVIEW/, 'IN_REVIEW 待审批态'],
        [/DONE/, 'DONE 已验收终态'],
        [/INVALID_TRANSITION|状态机/, '非法跨级流转拦截规则'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-prd', 3, 'docs/prd.md', 820, [
        [/半开区间|\[start,\s*end\)|SLOT_CONFLICT/, '半开区间防重叠排班与 409 SLOT_CONFLICT'],
        [/审计|AuditLog/, '不可变操作审计日志（before -> after）'],
        [/Webhook|Outbox|HMAC/, '签名 Outbox Webhook 异步通知'],
      ]);
    },
  ],

  'collab-ui-design': [
    async () => {
      assertFileKeywords('collab-ui-design', 1, 'docs/frontend-design.md', 380, [
        [/看板|Kanban/i, '4 列敏捷看板视图'],
        [/排班|日历|Booking/i, '防冲突排班日程视图'],
        [/审计|RBAC/, 'RBAC 审计日志与越权演练视图'],
        [/浅色|Light|SaaS/i, '清爽浅色 SaaS 协同工作台视觉规范'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-ui-design', 2, 'docs/ui-states.md', 360, [
        [/INVALID_TRANSITION|409/, '非法跨级流转拦截反馈'],
        [/ROLE_FORBIDDEN|TENANT_FORBIDDEN|403/, 'RBAC 与跨租户越权 403 反馈'],
        [/SLOT_CONFLICT/, '排班时间段重叠冲突提示'],
        [/AuditLog|审计/, '每次合法操作实时追加审计记录'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-ui-design', 3, 'docs/frontend-design.md', 520, [
        [/15\s*并发|压测/, '15 并发排班争抢压测可视化说明'],
        [/innerHTML|textContent|XSS/, '零 innerHTML 防 XSS 安全规范'],
      ]);
    },
  ],

  'collab-contract-er': [
    async () => {
      assertFileKeywords('collab-contract-er', 1, 'docs/backend-arch.md', 380, [
        [/租户|Tenant/, '多租户上下文与 RBAC 守卫中间件'],
        [/状态机|Workflow/, '工单可配置审批状态机层'],
        [/排班|Booking|Outbox/, '防冲突排班与 Outbox Webhook 引擎'],
        [/单向依赖|分层/, '四层单向依赖边界'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-contract-er', 2, 'docs/openapi.yaml', 500, [
        [/openapi:\s*["']?3\.1/, 'openapi 3.1 版本头'],
        [/\/api\/issues/, 'GET/POST /api/issues 接口'],
        [/\/api\/issues\/\{issueId\}\/transition/, 'POST /api/issues/{issueId}/transition 状态流转接口'],
        [/\/api\/bookings/, 'GET/POST /api/bookings 排班预约接口'],
        [/\/api\/audit-logs/, 'GET /api/audit-logs 审计日志接口'],
        [/X-Tenant-Id/, 'X-Tenant-Id 多租户头'],
        [/X-User-Role/, 'X-User-Role RBAC 角色头'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-contract-er', 3, 'db/schema.sql', 520, [
        [/CREATE TABLE.*workspaces/i, 'workspaces 多租户空间表'],
        [/CREATE TABLE.*issues/i, 'issues 工单主表（含 tenant_id 隔离）'],
        [/CREATE TABLE.*bookings/i, 'bookings 排班预约表'],
        [/CHECK\s*\([^)]*end_at\s*>\s*start_at/i, 'CHECK (end_at > start_at) 时间区间约束'],
        [/CREATE TABLE.*audit_logs/i, 'audit_logs 不可变操作审计表'],
        [/CREATE TABLE.*webhook_outbox/i, 'webhook_outbox 异步通知出箱表'],
      ]);
    },
  ],

  'collab-be-bootstrap': [
    async () => {
      assertFileKeywords('collab-be-bootstrap', 1, 'docker-compose.yml', 220, [
        [/postgres:17/, 'PostgreSQL 17 容器'],
        [/healthcheck/i, '数据库 healthcheck 探针'],
      ]);
    },
    async () => {
      let mod;
      try { mod = await importFresh('server/collab/tenant-rbac.mjs'); } catch (e) {
        fail('collab-be-bootstrap', 2, 'server/collab/tenant-rbac.mjs', `加载失败：${e.message}`);
      }
      if (typeof mod.resolveActorContext !== 'function' || typeof mod.assertTenantAccess !== 'function') {
        fail('collab-be-bootstrap', 2, 'server/collab/tenant-rbac.mjs', '必须导出 resolveActorContext 与 assertTenantAccess');
      }
      const actor = mod.resolveActorContext({ 'x-tenant-id': 'acme', 'x-user-role': 'OWNER', 'x-actor-id': 'alice' });
      if (actor.tenantId !== 'acme' || actor.role !== 'OWNER') {
        fail('collab-be-bootstrap', 2, 'server/collab/tenant-rbac.mjs', 'resolveActorContext 解析租户或角色失败');
      }
      let crossErr = null;
      try { mod.assertTenantAccess(actor, 'beta'); } catch (e) { crossErr = e; }
      if (!crossErr || crossErr.status !== 403 || crossErr.code !== 'TENANT_FORBIDDEN') {
        fail('collab-be-bootstrap', 2, 'server/collab/tenant-rbac.mjs', '跨租户访问必须抛出 403 TENANT_FORBIDDEN');
      }
    },
    async () => {
      let srvMod;
      try { srvMod = await importFresh('server/index.mjs'); } catch (e) {
        fail('collab-be-bootstrap', 3, 'server/index.mjs', `加载失败：${e.message}`);
      }
      if (typeof srvMod.createCollabServer !== 'function') {
        fail('collab-be-bootstrap', 3, 'server/index.mjs', '必须导出 createCollabServer()');
      }
      const { server } = srvMod.createCollabServer();
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      try {
        const port = server.address().port;
        const health = await httpJson(port, 'GET', '/api/health');
        if (health.status !== 200 || !health.json?.ok) {
          fail('collab-be-bootstrap', 3, 'server/index.mjs', 'GET /api/health 必须返回 200 且 { ok: true }');
        }
        const issues = await httpJson(port, 'GET', '/api/issues', undefined, { 'X-Tenant-Id': 'acme', 'X-User-Role': 'OWNER' });
        if (issues.status !== 200 || !Array.isArray(issues.json?.issues)) {
          fail('collab-be-bootstrap', 3, 'server/index.mjs', 'GET /api/issues 必须返回 200 与租户隔离的工单数组');
        }
      } finally {
        await new Promise((r) => server.close(r));
      }
    },
  ],

  'collab-fe-bootstrap': [
    async () => {
      assertFileKeywords('collab-fe-bootstrap', 1, 'web/index.html', 450, [
        [/data-view=["']board["']/, '敏捷看板视图标签 data-view="board"'],
        [/data-view=["']booking["']/, '防冲突排班视图标签 data-view="booking"'],
        [/data-view=["']audit["']/, 'RBAC 审计日志视图标签 data-view="audit"'],
        [/id=["']kanban-board["']/, '4 列敏捷看板容器 #kanban-board'],
        [/id=["']booking-list["']/, '排班列表容器 #booking-list'],
        [/id=["']audit-list["']/, '审计日志容器 #audit-list'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-fe-bootstrap', 2, 'web/styles.css', 400, [
        [/--bg|--surface/, '浅色现代 SaaS 设计变量'],
        [/\.kanban-grid|\.issue-card/, '4 列看板与工单卡片样式'],
        [/@media/, '移动端响应式适配规则'],
      ]);
    },
    async () => {
      const code = readText('web/api-client.js');
      assertFileKeywords('collab-fe-bootstrap', 3, 'web/api-client.js', 320, [
        [/X-Tenant-Id/, '透传当前租户 X-Tenant-Id'],
        [/X-User-Role/, '透传当前角色 X-User-Role'],
        [/transitionIssue|createBooking|fetchAuditLogs/, '封装看板流转、排班预约与审计查询方法'],
      ]);
      if (/innerHTML\s*=/.test(stripComments(code))) {
        fail('collab-fe-bootstrap', 3, 'web/api-client.js', '禁止使用 innerHTML');
      }
    },
  ],

  'collab-workflow-rbac': [
    async () => {
      let mod;
      try { mod = await importFresh('server/collab/workflow-engine.mjs'); } catch (e) {
        fail('collab-workflow-rbac', 1, 'server/collab/workflow-engine.mjs', `加载失败：${e.message}`);
      }
      if (typeof mod.createWorkflowEngine !== 'function') {
        fail('collab-workflow-rbac', 1, 'server/collab/workflow-engine.mjs', '必须导出 createWorkflowEngine()');
      }
      const wf = mod.createWorkflowEngine();
      const acmeOwner = { tenantId: 'acme', role: 'OWNER', actorId: 'alice' };
      const betaOwner = { tenantId: 'beta', role: 'OWNER', actorId: 'zoe' };
      const created = wf.createIssue(acmeOwner, { title: '实现多租户权限校验', priority: 'P0' });
      if (created.status !== 'BACKLOG' || created.tenantId !== 'acme') {
        fail('collab-workflow-rbac', 1, 'server/collab/workflow-engine.mjs', '新建工单初始状态必须为 BACKLOG 且绑定 actor.tenantId');
      }
      const betaIssues = wf.listIssues(betaOwner);
      if (betaIssues.some((i) => i.issueId === created.issueId)) {
        fail('collab-workflow-rbac', 1, 'server/collab/workflow-engine.mjs', 'beta 租户不得读到 acme 租户工单');
      }
      let guestErr = null;
      try { wf.createIssue({ tenantId: 'acme', role: 'GUEST', actorId: 'g1' }, { title: 'illegal' }); } catch (e) { guestErr = e; }
      if (!guestErr || guestErr.status !== 403 || guestErr.code !== 'ROLE_FORBIDDEN') {
        fail('collab-workflow-rbac', 1, 'server/collab/workflow-engine.mjs', 'GUEST 创建工单必须返回 403 ROLE_FORBIDDEN');
      }
    },
    async () => {
      const mod = await importFresh('server/collab/workflow-engine.mjs');
      const wf = mod.createWorkflowEngine();
      const owner = { tenantId: 'acme', role: 'OWNER', actorId: 'alice' };
      const member = { tenantId: 'acme', role: 'MEMBER', actorId: 'bob' };
      const issue = wf.createIssue(member, { title: '审批流状态机单测', priority: 'P1' });

      // Skip jump BACKLOG -> DONE forbidden
      let jumpErr = null;
      try { wf.transitionIssue(owner, issue.issueId, 'DONE'); } catch (e) { jumpErr = e; }
      if (!jumpErr || jumpErr.status !== 409 || jumpErr.code !== 'INVALID_TRANSITION') {
        fail('collab-workflow-rbac', 2, 'server/collab/workflow-engine.mjs', 'BACKLOG 直接跳到 DONE 必须返回 409 INVALID_TRANSITION');
      }

      wf.transitionIssue(member, issue.issueId, 'IN_PROGRESS');
      wf.transitionIssue(member, issue.issueId, 'IN_REVIEW');

      // MEMBER cannot approve IN_REVIEW -> DONE
      let approveErr = null;
      try { wf.transitionIssue(member, issue.issueId, 'DONE'); } catch (e) { approveErr = e; }
      if (!approveErr || approveErr.status !== 403 || approveErr.code !== 'ROLE_FORBIDDEN') {
        fail('collab-workflow-rbac', 2, 'server/collab/workflow-engine.mjs', 'MEMBER 审批流转至 DONE 必须返回 403 ROLE_FORBIDDEN（仅 OWNER/APPROVER 可审批）');
      }

      const done = wf.transitionIssue(owner, issue.issueId, 'DONE');
      if (done.status !== 'DONE') {
        fail('collab-workflow-rbac', 2, 'server/collab/workflow-engine.mjs', 'OWNER 审批 IN_REVIEW -> DONE 应当成功');
      }
    },
    async () => {
      const mod = await importFresh('server/collab/workflow-engine.mjs');
      const wf = mod.createWorkflowEngine();
      const owner = { tenantId: 'acme', role: 'OWNER', actorId: 'alice' };
      const betaOwner = { tenantId: 'beta', role: 'OWNER', actorId: 'zoe' };
      const issue = wf.createIssue(owner, { title: '审计日志完整性核验', priority: 'P1' });
      wf.transitionIssue(owner, issue.issueId, 'IN_PROGRESS');

      let crossErr = null;
      try { wf.transitionIssue(betaOwner, issue.issueId, 'IN_REVIEW'); } catch (e) { crossErr = e; }
      if (!crossErr || crossErr.status !== 403 || crossErr.code !== 'TENANT_FORBIDDEN') {
        fail('collab-workflow-rbac', 3, 'server/collab/workflow-engine.mjs', '跨租户操作他人空间工单必须返回 403 TENANT_FORBIDDEN');
      }
      const logs = wf.listAuditLogs(owner);
      const transLog = logs.find((l) => l.action === 'ISSUE_TRANSITION' && l.targetId === issue.issueId);
      if (!transLog || transLog.before?.status !== 'BACKLOG' || transLog.after?.status !== 'IN_PROGRESS') {
        fail('collab-workflow-rbac', 3, 'server/collab/workflow-engine.mjs', '合法状态流转必须写入包含 before/after 快照的不可变 AuditLog');
      }
    },
  ],

  'collab-booking-webhook': [
    async () => {
      let mod;
      try { mod = await importFresh('server/collab/booking-webhook-engine.mjs'); } catch (e) {
        fail('collab-booking-webhook', 1, 'server/collab/booking-webhook-engine.mjs', `加载失败：${e.message}`);
      }
      if (typeof mod.intervalsOverlap !== 'function' || typeof mod.createBookingWebhookEngine !== 'function') {
        fail('collab-booking-webhook', 1, 'server/collab/booking-webhook-engine.mjs', '必须导出 intervalsOverlap 与 createBookingWebhookEngine');
      }
      if (!mod.intervalsOverlap(100, 200, 150, 250)) {
        fail('collab-booking-webhook', 1, 'server/collab/booking-webhook-engine.mjs', '[100,200) 与 [150,250) 应判定重叠');
      }
      if (mod.intervalsOverlap(100, 200, 200, 300)) {
        fail('collab-booking-webhook', 1, 'server/collab/booking-webhook-engine.mjs', '半开区间紧邻时段 [100,200) 与 [200,300) 不得误判重叠');
      }
    },
    async () => {
      const mod = await importFresh('server/collab/booking-webhook-engine.mjs');
      const bk = mod.createBookingWebhookEngine({ webhookSecret: 'wh-test-secret' });
      const actor = { tenantId: 'acme', role: 'MEMBER', actorId: 'bob' };
      const outcomes = await Promise.all(
        Array.from({ length: 15 }, (_, i) => Promise.resolve().then(() => {
          try {
            return {
              ok: true,
              data: bk.createBooking({ ...actor, actorId: `u-${i}` }, {
                hostId: 'arch-lin',
                title: `架构评审 #${i}`,
                startMs: 1_800_000_000_000,
                endMs: 1_800_003_600_000,
              }),
            };
          } catch (e) {
            return { ok: false, status: e.status, code: e.code };
          }
        })),
      );
      const okCount = outcomes.filter((o) => o.ok).length;
      const conflictCount = outcomes.filter((o) => !o.ok && o.status === 409 && o.code === 'SLOT_CONFLICT').length;
      if (okCount !== 1 || conflictCount !== 14) {
        fail('collab-booking-webhook', 2, 'server/collab/booking-webhook-engine.mjs', `15 并发争抢同一时段必须 1 成功 + 14 个 409 SLOT_CONFLICT，实际 ok=${okCount}, conflict=${conflictCount}`);
      }
      // Adjacent slot [endMs, endMs + 3600s) must succeed!
      const adj = bk.createBooking(actor, { hostId: 'arch-lin', title: '紧邻评审', startMs: 1_800_003_600_000, endMs: 1_800_007_200_000 });
      if (!adj.bookingId) {
        fail('collab-booking-webhook', 2, 'server/collab/booking-webhook-engine.mjs', '半开区间紧邻时段应允许正常预约');
      }
    },
    async () => {
      const mod = await importFresh('server/collab/booking-webhook-engine.mjs');
      const bk = mod.createBookingWebhookEngine({ webhookSecret: 'wh-test-secret' });
      const evt = bk.enqueueWebhook('acme', 'issue.transitioned', { issueId: 'ISS-101', to: 'DONE' });
      if (!evt.signature || !evt.signature.startsWith('sha256=') || !bk.verifyWebhookSignature(evt.payload, evt.signature)) {
        fail('collab-booking-webhook', 3, 'server/collab/booking-webhook-engine.mjs', 'Outbox Webhook 必须生成并通过 HMAC-SHA256 签名校验');
      }
      if (bk.verifyWebhookSignature(evt.payload, 'sha256=tampered')) {
        fail('collab-booking-webhook', 3, 'server/collab/booking-webhook-engine.mjs', '篡改的 Webhook 签名必须校验失败');
      }
    },
  ],

  'collab-workspace-app': [
    async () => {
      const code = readText('web/app.js');
      const stripped = stripComments(code);
      assertFileKeywords('collab-workspace-app', 1, 'web/app.js', 900, [
        [/renderBoard|kanban/i, '4 列敏捷看板渲染函数'],
        [/transitionIssue|transition/i, '工单状态机流转交互'],
        [/createElement|textContent/, '使用安全 DOM API 构建界面'],
      ]);
      if (/innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML/.test(stripped)) {
        fail('collab-workspace-app', 1, 'web/app.js', '检测到 innerHTML / outerHTML / insertAdjacentHTML，违反防 XSS 红线');
      }
    },
    async () => {
      assertFileKeywords('collab-workspace-app', 2, 'web/app.js', 1400, [
        [/renderBookings|createBooking/, '防冲突排班列表与预约交互'],
        [/stressBooking|stress\/booking/i, '15 并发排班冲突压测按钮调用'],
        [/SLOT_CONFLICT/, '409 SLOT_CONFLICT 冲突反馈'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-workspace-app', 3, 'web/app.js', 1800, [
        [/renderAudit|audit-logs/, 'RBAC 审计日志与 Webhook 出箱渲染'],
        [/TENANT_FORBIDDEN|crossTenant/i, '跨租户越权演练交互'],
      ]);
      const srvMod = await importFresh('server/index.mjs');
      const { server } = srvMod.createCollabServer();
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      try {
        const port = server.address().port;
        const html = await httpJson(port, 'GET', '/');
        if (html.status !== 200 || !html.raw.includes('kanban-board')) {
          fail('collab-workspace-app', 3, 'server/index.mjs', 'GET / 必须返回完整可运行的 web/index.html 协同工作台页面');
        }
        const stress = await httpJson(port, 'POST', '/api/stress/booking', { concurrency: 15 }, { 'X-Tenant-Id': 'acme', 'X-User-Role': 'OWNER' });
        if (stress.status !== 200 || stress.json?.bookedCount !== 1 || stress.json?.conflictCount !== 14) {
          fail('collab-workspace-app', 3, 'server/index.mjs', 'POST /api/stress/booking 必须返回 1 成功 / 14 冲突');
        }
      } finally {
        await new Promise((r) => server.close(r));
      }
    },
  ],

  'collab-security-eval': [
    async () => {
      assertFileKeywords('collab-security-eval', 1, 'tests/collab-security-booking.test.mjs', 500, [
        [/15|concurrency/i, '15 并发排班冲突压测断言'],
        [/SLOT_CONFLICT/, '409 SLOT_CONFLICT 断言'],
        [/TENANT_FORBIDDEN/, '403 TENANT_FORBIDDEN 跨租户隔离断言'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-security-eval', 2, 'tests/collab-security-booking.test.mjs', 750, [
        [/ROLE_FORBIDDEN/, 'RBAC 403 ROLE_FORBIDDEN 断言'],
        [/INVALID_TRANSITION/, '409 INVALID_TRANSITION 非法状态跃迁断言'],
      ]);
      try {
        execFileSync(process.execPath, ['--test', 'tests/collab-security-booking.test.mjs'], { cwd: ROOT, stdio: 'pipe' });
      } catch (e) {
        fail('collab-security-eval', 2, 'tests/collab-security-booking.test.mjs', `协同安全与排班单测执行失败：${e.stderr?.toString() || e.message}`);
      }
    },
    async () => {
      const raw = readText('eval/collab-scenarios.json');
      let scenarios;
      try { scenarios = JSON.parse(raw); } catch {
        fail('collab-security-eval', 3, 'eval/collab-scenarios.json', 'eval/collab-scenarios.json 不是合法 JSON');
      }
      if (!Array.isArray(scenarios) || scenarios.length < 12) {
        fail('collab-security-eval', 3, 'eval/collab-scenarios.json', '至少需要 12 组多租户与排班安全确定性评测场景');
      }
      try {
        const out = execFileSync(process.execPath, ['eval/run-eval.mjs'], { cwd: ROOT, encoding: 'utf8' });
        if (!/100%|PASS/.test(out)) {
          fail('collab-security-eval', 3, 'eval/run-eval.mjs', 'eval/run-eval.mjs 输出未达成 100% PASS 门禁');
        }
      } catch (e) {
        fail('collab-security-eval', 3, 'eval/run-eval.mjs', `协同安全评测门禁失败：${e.stderr?.toString() || e.message}`);
      }
    },
  ],

  'collab-docker-release': [
    async () => {
      assertFileKeywords('collab-docker-release', 1, 'Dockerfile', 260, [
        [/FROM\s+node:22.*AS\s+\w+/i, '多阶段构建（FROM node:22 ... AS ...）'],
        [/USER\s+node/i, '最小权限非 root 用户 USER node'],
        [/HEALTHCHECK/i, '内置 /api/health 容器健康探针'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-docker-release', 2, '.github/workflows/ci.yml', 300, [
        [/tests\/collab-security-booking\.test\.mjs|npm test/, 'CI 运行协同安全与排班单测'],
        [/eval\/run-eval\.mjs/, 'CI 运行 12 组安全评测门禁'],
        [/docker\s+build/i, 'CI 校验 Docker 镜像构建'],
      ]);
    },
    async () => {
      assertFileKeywords('collab-docker-release', 3, 'docs/deploy.md', 360, [
        [/多租户|Tenant|密钥/, '多租户隔离与 Webhook 密钥轮换规范'],
        [/审计|Audit/, '审计日志归档与合规留存策略'],
        [/回滚|灰度|健康检查/, '零停机发布与回滚手册'],
      ]);
    },
  ],
};

async function runModule(modName, stepArg) {
  const steps = MODULES[modName];
  if (!steps) {
    console.error(`Unknown module: ${modName}`);
    process.exit(2);
  }
  const indices = stepArg ? [Number(stepArg) - 1] : steps.map((_, i) => i);
  for (const idx of indices) {
    if (!steps[idx]) {
      console.error(`Invalid step ${idx + 1} for ${modName}`);
      process.exit(2);
    }
    await steps[idx]();
    console.log(`[PASS] ${modName} --step=${idx + 1}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check-integrity')) {
    checkIntegrity();
    return;
  }
  if (args.includes('--all')) {
    checkIntegrity();
    for (const modName of Object.keys(MODULES)) {
      await runModule(modName, null);
    }
    console.log('[PASS] ALL 10 MODULES (30 STEPS) VERIFIED GREEN!');
    return;
  }
  const modName = args.find((a) => !a.startsWith('--'));
  const stepFlag = args.find((a) => a.startsWith('--step='));
  const stepNum = stepFlag ? stepFlag.split('=')[1] : null;
  if (!modName) {
    console.error('Usage: node checks/verify.mjs <module-id> [--step=1..3] | --all | --check-integrity');
    process.exit(2);
  }
  await runModule(modName, stepNum);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
