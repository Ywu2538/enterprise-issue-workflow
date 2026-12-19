import {
  createBooking, createIssue, fetchAuditLogs, fetchBookings, fetchIssues,
  setContext, stressBooking, transitionIssue,
} from './api-client.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = String(text);
  return node;
};

const toastEl = document.getElementById('toast');
const showToast = (msg) => {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
};

const COLS = [
  { id: 'BACKLOG', label: 'BACKLOG · 待规划', next: 'IN_PROGRESS', nextLabel: '开始开发' },
  { id: 'IN_PROGRESS', label: 'IN_PROGRESS · 开发中', next: 'IN_REVIEW', nextLabel: '提交审批' },
  { id: 'IN_REVIEW', label: 'IN_REVIEW · 待审批', next: 'DONE', nextLabel: '审批验收 DONE' },
  { id: 'DONE', label: 'DONE · 已验收', next: null, nextLabel: '' },
];

function switchView(name) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  ['board', 'booking', 'audit'].forEach((v) => document.getElementById(`view-${v}`).classList.toggle('hidden', v !== name));
}

async function renderBoard() {
  const { issues } = await fetchIssues();
  const board = document.getElementById('kanban-board');
  board.replaceChildren();
  for (const col of COLS) {
    const colEl = el('div', 'kanban-col');
    const colIssues = issues.filter((i) => i.status === col.id);
    colEl.append(el('h3', '', `${col.label} (${colIssues.length})`));
    for (const issue of colIssues) {
      const card = el('article', 'issue-card');
      card.append(el('strong', '', `${issue.issueId} · ${issue.title}`), el('div', '', `优先级 ${issue.priority} · 租户 ${issue.tenantId}`));
      const row = el('div', 'bar');
      if (col.next) {
        const nextBtn = el('button', 'btn-mini', col.nextLabel);
        nextBtn.type = 'button';
        nextBtn.addEventListener('click', async () => {
          try {
            await transitionIssue(issue.issueId, col.next);
            showToast(`${issue.issueId} 已合规流转至 ${col.next} 并写入审计日志`);
            await refreshAll();
          } catch (err) {
            showToast(`拦截 [${err.status} ${err.code}]：${err.message}`);
          }
        });
        row.append(nextBtn);
      }
      if (issue.status === 'BACKLOG') {
        const jumpBtn = el('button', 'btn-mini', '测跨级直达 DONE');
        jumpBtn.type = 'button';
        jumpBtn.addEventListener('click', async () => {
          try {
            await transitionIssue(issue.issueId, 'DONE');
          } catch (err) {
            showToast(`状态机守卫生效 [${err.status} ${err.code}]：${err.message}`);
          }
        });
        row.append(jumpBtn);
      }
      card.append(row);
      colEl.append(card);
    }
    board.append(colEl);
  }
}

async function renderBookings() {
  const { bookings } = await fetchBookings();
  const box = document.getElementById('booking-list');
  box.replaceChildren();
  for (const bk of bookings) {
    const s = new Date(bk.startMs).toISOString().slice(11, 16);
    const e = new Date(bk.endMs).toISOString().slice(11, 16);
    box.append(el('div', 'list-row', `${bk.bookingId} · [${s}, ${e}) UTC · 主持人 ${bk.hostId} · ${bk.title} (预约人 ${bk.bookedBy})`));
  }
}

async function renderAudit() {
  const { logs, outbox } = await fetchAuditLogs();
  const box = document.getElementById('audit-list');
  box.replaceChildren(el('strong', '', `不可变审计日志 (${logs.length} 条) & HMAC Webhook 出箱 (${outbox.length} 条)`));
  for (const log of logs) {
    box.append(el('div', 'list-row', `[${log.auditId}] ${log.actorId}(${log.actorRole}) ${log.action} ${log.targetId} | ${JSON.stringify(log.before)} -> ${JSON.stringify(log.after)}`));
  }
  for (const wh of outbox.slice(0, 5)) {
    box.append(el('div', 'list-row', `[Webhook ${wh.eventId}] ${wh.eventType} · sig=${wh.signature.slice(0, 22)}... (${wh.status})`));
  }
}

async function refreshAll() {
  await Promise.all([renderBoard(), renderBookings(), renderAudit()]);
}

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
const syncCtx = async () => {
  setContext(document.getElementById('tenant-select').value, document.getElementById('role-select').value);
  await refreshAll();
};
document.getElementById('tenant-select').addEventListener('change', syncCtx);
document.getElementById('role-select').addEventListener('change', syncCtx);

document.getElementById('btn-create-issue').addEventListener('click', async () => {
  const input = document.getElementById('new-issue-title');
  try {
    const { issue } = await createIssue(input.value || '新增企业协作需求');
    input.value = '';
    showToast(`已创建工单 ${issue.issueId}`);
    await refreshAll();
  } catch (err) {
    showToast(`拦截 [${err.status} ${err.code}]：${err.message}`);
  }
});

const day = Date.UTC(2026, 11, 20, 0, 0, 0);
document.getElementById('btn-book-14').addEventListener('click', async () => {
  try {
    const { booking } = await createBooking({ hostId: 'arch-lin', title: '14点评审会议', startMs: day + 14 * 3600_000, endMs: day + 15 * 3600_000 });
    showToast(`预约成功：${booking.bookingId} [14:00, 15:00)`);
    await refreshAll();
  } catch (err) {
    showToast(`冲突拦截 [${err.status} ${err.code}]：${err.message} (SLOT_CONFLICT)`);
  }
});

document.getElementById('btn-book-15').addEventListener('click', async () => {
  try {
    const { booking } = await createBooking({ hostId: 'arch-lin', title: '15点紧邻评审', startMs: day + 15 * 3600_000, endMs: day + 16 * 3600_000 });
    showToast(`半开区间紧邻时段预约成功：${booking.bookingId} [15:00, 16:00)`);
    await refreshAll();
  } catch (err) {
    showToast(`拦截 [${err.status} ${err.code}]：${err.message}`);
  }
});

document.getElementById('btn-stress-booking').addEventListener('click', async () => {
  const res = await stressBooking(15);
  const box = document.getElementById('booking-stress-box');
  box.replaceChildren(el('strong', '', `15 并发争抢同一时段压测完成：仅 ${res.bookedCount} 人预约成功 | ${res.conflictCount} 人被 409 SLOT_CONFLICT 精准拦截！`));
  box.classList.remove('hidden');
});

document.getElementById('btn-cross-tenant').addEventListener('click', async () => {
  try {
    await transitionIssue('ISS-201', 'IN_REVIEW');
  } catch (err) {
    showToast(`跨租户越权拦截成功 [${err.status} ${err.code}]：${err.message} (TENANT_FORBIDDEN)`);
  }
});

refreshAll();
