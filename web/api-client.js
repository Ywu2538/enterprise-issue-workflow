let tenantId = 'acme';
let role = 'OWNER';

export function setContext(nextTenant, nextRole) {
  tenantId = nextTenant;
  role = nextRole;
}

async function request(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Id': tenantId,
      'X-User-Role': role,
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data.code || 'HTTP_ERROR';
    throw err;
  }
  return data;
}

export const fetchIssues = () => request('/api/issues');
export const createIssue = (title) => request('/api/issues', { method: 'POST', body: JSON.stringify({ title }) });
export const transitionIssue = (issueId, targetStatus) =>
  request(`/api/issues/${encodeURIComponent(issueId)}/transition`, { method: 'POST', body: JSON.stringify({ targetStatus }) });
export const fetchBookings = () => request('/api/bookings');
export const createBooking = (payload) => request('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
export const stressBooking = (concurrency = 15) => request('/api/stress/booking', { method: 'POST', body: JSON.stringify({ concurrency }) });
export const fetchAuditLogs = () => request('/api/audit-logs');
