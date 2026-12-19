import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CollabError, resolveActorContext } from './collab/tenant-rbac.mjs';
import { createWorkflowEngine } from './collab/workflow-engine.mjs';
import { createBookingWebhookEngine } from './collab/booking-webhook-engine.mjs';

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1024 * 1024) reject(new CollabError(413, 'PAYLOAD_TOO_LARGE', '请求体过大'));
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new CollabError(400, 'INVALID_JSON', 'JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(payload) });
  res.end(payload);
}

export function createCollabServer() {
  let bookingEngine = createBookingWebhookEngine();
  let workflowEngine = createWorkflowEngine({
    onEvent: (tenantId, eventType, payload) => bookingEngine.enqueueWebhook(tenantId, eventType, payload),
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const p = url.pathname;

      if (req.method === 'GET' && p === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'planeflow-collab' });
      }
      if (p.startsWith('/api/')) {
        const actor = resolveActorContext(req.headers);

        if (req.method === 'GET' && p === '/api/issues') {
          return sendJson(res, 200, { actor, issues: workflowEngine.listIssues(actor) });
        }
        if (req.method === 'POST' && p === '/api/issues') {
          const body = await readBody(req);
          const issue = workflowEngine.createIssue(actor, body);
          return sendJson(res, 201, { issue });
        }
        const transMatch = p.match(/^\/api\/issues\/([A-Za-z0-9-]+)\/transition$/);
        if (req.method === 'POST' && transMatch) {
          const body = await readBody(req);
          const issue = workflowEngine.transitionIssue(actor, transMatch[1], body.targetStatus);
          return sendJson(res, 200, { issue });
        }
        if (req.method === 'GET' && p === '/api/bookings') {
          return sendJson(res, 200, { bookings: bookingEngine.listBookings(actor) });
        }
        if (req.method === 'POST' && p === '/api/bookings') {
          const body = await readBody(req);
          const booking = bookingEngine.createBooking(actor, body);
          workflowEngine.appendAudit(actor, 'BOOKING_CONFIRMED', booking.bookingId, null, { hostId: booking.hostId, startMs: booking.startMs, endMs: booking.endMs });
          return sendJson(res, 201, { booking });
        }
        if (req.method === 'POST' && p === '/api/stress/booking') {
          const body = await readBody(req);
          const concurrency = Math.min(50, Math.max(5, Number(body.concurrency || 15)));
          const sim = createBookingWebhookEngine();
          const startMs = Date.UTC(2026, 11, 21, 14, 0, 0);
          const endMs = startMs + 3600_000;
          const outcomes = await Promise.all(
            Array.from({ length: concurrency }, (_, i) => Promise.resolve().then(() => {
              try {
                sim.createBooking({ tenantId: actor.tenantId, role: 'MEMBER', actorId: `sim-${i}` }, { hostId: 'arch-lin', title: `并发预约 #${i}`, startMs, endMs });
                return 'BOOKED';
              } catch (e) {
                return e.code || 'ERR';
              }
            })),
          );
          return sendJson(res, 200, {
            concurrency,
            bookedCount: outcomes.filter((x) => x === 'BOOKED').length,
            conflictCount: outcomes.filter((x) => x === 'SLOT_CONFLICT').length,
          });
        }
        if (req.method === 'GET' && p === '/api/audit-logs') {
          return sendJson(res, 200, { logs: workflowEngine.listAuditLogs(actor), outbox: bookingEngine.listOutbox(actor) });
        }
        if (req.method === 'POST' && p === '/api/demo/reset') {
          bookingEngine = createBookingWebhookEngine();
          workflowEngine = createWorkflowEngine({
            onEvent: (tenantId, eventType, payload) => bookingEngine.enqueueWebhook(tenantId, eventType, payload),
          });
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 404, { code: 'NOT_FOUND', message: `未找到接口：${p}` });
      }

      if (req.method === 'GET') {
        const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
        const full = path.resolve(WEB_DIR, rel);
        if (full.startsWith(WEB_DIR) && fs.existsSync(full) && fs.statSync(full).isFile()) {
          res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
          return fs.createReadStream(full).pipe(res);
        }
      }
      return sendJson(res, 404, { code: 'NOT_FOUND', message: `未找到路径：${p}` });
    } catch (err) {
      if (err instanceof CollabError) {
        return sendJson(res, err.status, { code: err.code, message: err.message });
      }
      return sendJson(res, 500, { code: 'INTERNAL_ERROR', message: err?.message || '服务内部错误' });
    }
  });

  return { server, workflowEngine, bookingEngine };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3001);
  const { server } = createCollabServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`PlaneFlow Enterprise Collab Console listening on http://127.0.0.1:${port}`);
  });
}
