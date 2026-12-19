import crypto from 'node:crypto';
import { assertRoles, CollabError } from './tenant-rbac.mjs';

export function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

export function createBookingWebhookEngine({ webhookSecret = 'planeflow-webhook-secret-v1' } = {}) {
  const bookings = [];
  const outbox = [];
  let bookingSeq = 500;

  const baseDay = Date.UTC(2026, 11, 20, 0, 0, 0);
  bookings.push(
    { bookingId: 'BK-500', tenantId: 'acme', hostId: 'arch-lin', title: '网关架构方案评审', startMs: baseDay + 10 * 3600_000, endMs: baseDay + 11 * 3600_000, bookedBy: 'alice-owner' },
    { bookingId: 'BK-501', tenantId: 'beta', hostId: 'arch-lin', title: 'Beta 租户独立排班', startMs: baseDay + 10 * 3600_000, endMs: baseDay + 11 * 3600_000, bookedBy: 'zoe-beta' },
  );

  function signWebhookPayload(payload) {
    const raw = JSON.stringify(payload);
    return `sha256=${crypto.createHmac('sha256', webhookSecret).update(raw).digest('hex')}`;
  }

  function verifyWebhookSignature(payload, provided) {
    if (typeof provided !== 'string' || !provided.startsWith('sha256=')) return false;
    const expected = signWebhookPayload(payload);
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  function enqueueWebhook(tenantId, eventType, payload) {
    const body = { tenantId, eventType, ...payload, emittedAt: Date.now() };
    const event = {
      eventId: `WH-${outbox.length + 1}`,
      tenantId,
      eventType,
      payload: body,
      signature: signWebhookPayload(body),
      status: 'DISPATCHED',
    };
    outbox.unshift(event);
    return event;
  }

  function listBookings(actor) {
    return bookings.filter((b) => b.tenantId === actor.tenantId).map((b) => ({ ...b }));
  }

  function createBooking(actor, { hostId = 'arch-lin', title, startMs, endMs }) {
    assertRoles(actor, ['OWNER', 'APPROVER', 'MEMBER'], 'GUEST 访客不允许预约排班');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new CollabError(400, 'INVALID_INTERVAL', '排班结束时间必须晚于开始时间');
    }
    const conflict = bookings.find(
      (b) => b.tenantId === actor.tenantId && b.hostId === hostId && intervalsOverlap(b.startMs, b.endMs, startMs, endMs),
    );
    if (conflict) {
      throw new CollabError(409, 'SLOT_CONFLICT', `时间段与排班 ${conflict.bookingId}（${conflict.title}）重叠`);
    }
    bookingSeq += 1;
    const booking = {
      bookingId: `BK-${bookingSeq}`,
      tenantId: actor.tenantId,
      hostId,
      title: String(title || '技术评审会议').trim(),
      startMs,
      endMs,
      bookedBy: actor.actorId,
    };
    bookings.push(booking);
    enqueueWebhook(actor.tenantId, 'booking.confirmed', { bookingId: booking.bookingId, hostId, startMs, endMs });
    return { ...booking };
  }

  function listOutbox(actor) {
    return outbox.filter((e) => e.tenantId === actor.tenantId).slice(0, 30);
  }

  return {
    createBooking,
    listBookings,
    enqueueWebhook,
    signWebhookPayload,
    verifyWebhookSignature,
    listOutbox,
  };
}
