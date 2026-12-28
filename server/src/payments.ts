import { randomHex } from './auth';
import { addDays, fail, niceDay, nowISO, planEnd, rupees, type Summary, type Unit } from './util';

export type Payment = {
  id: number; member_id: number; purpose: 'dues' | 'renewal'; plan_id: number | null; amount: number; method: string;
  status: string; utr: string | null; receipt_no: number | null; receipt_token: string | null; paid_on: string;
};
export const receiptNo = (n: number) => 'R-' + String(n).padStart(4, '0');

/** Confirms a pending payment: extends the plan if it was a renewal, numbers the receipt and sends it to the member's app. */
export async function confirmPayment(db: D1Database, gymId: number, id: number, today: string) {
  const p = await db.prepare('SELECT * FROM payments WHERE id = ? AND gym_id = ?').bind(id, gymId).first<Payment>();
  if (!p) return fail(404, 'Payment not found.');
  if (p.status !== 'pending') return fail(409, 'This payment has already been dealt with.');
  const token = randomHex(16);
  // D1 runs a batch as one transaction. Each step repeats the "still pending" check, so a double tap cannot apply it twice.
  const steps: D1PreparedStatement[] = [];
  if (p.purpose === 'renewal') {
    const [m, plan] = await Promise.all([
      db.prepare('SELECT * FROM member_summary WHERE id = ?').bind(p.member_id).first<Summary>(),
      db.prepare('SELECT id, name, length, unit FROM plans WHERE id = ? AND gym_id = ?').bind(p.plan_id, gymId).first<{ id: number; name: string; length: number; unit: Unit }>(),
    ]);
    // Renewing early adds on after the current plan; renewing late starts on the day they paid.
    const next = m?.end_date ? addDays(m.end_date, 1) : p.paid_on;
    const start = next > p.paid_on ? next : p.paid_on;
    steps.push(db.prepare(
      `INSERT INTO subscriptions (member_id, plan_id, plan_name, price, start_date, end_date, payment_id, created_at)
       SELECT ?, ?, ?, ?, ?, ?, id, ? FROM payments WHERE id = ? AND status = 'pending'`,
    ).bind(p.member_id, plan!.id, plan!.name, p.amount, start, planEnd(start, plan!.length, plan!.unit), nowISO(), id));
  }
  steps.push(
    db.prepare(`UPDATE payments SET status = 'confirmed', confirmed_at = ?, receipt_token = ?,
        receipt_no = (SELECT COALESCE(MAX(receipt_no), 0) + 1 FROM payments WHERE gym_id = ?) WHERE id = ? AND status = 'pending'`).bind(nowISO(), token, gymId, id),
    db.prepare(`INSERT OR IGNORE INTO notifications (member_id, kind, title, body, dedupe, day, created_at)
        SELECT member_id, 'receipt', ?, 'Receipt ' || printf('R-%04d', receipt_no) || ' for your payment on ' || ? || ' is in the app.', 'receipt:' || id, ?, ?
        FROM payments WHERE id = ? AND receipt_token = ?`).bind(`${rupees(p.amount)} received`, niceDay(p.paid_on), today, nowISO(), id, token),
  );
  const res = await db.batch(steps);
  if (!res[steps.length - 2].meta.changes) fail(409, 'This payment has already been dealt with.');
  return db.prepare('SELECT * FROM payments WHERE id = ?').bind(id).first<Payment>();
}

/** Money taken at the desk: recorded and confirmed in one go. */
export async function takePayment(db: D1Database, memberId: number, amount: number, how: string, today: string) {
  // A member may already have a UPI claim waiting, and only one pending row is allowed, so this goes in as confirmed.
  const token = randomHex(16);
  const [ins] = await db.batch([
    db.prepare(`INSERT INTO payments (gym_id, member_id, purpose, amount, method, status, paid_on, created_at, confirmed_at, receipt_token, receipt_no)
      SELECT gym_id, ?1, 'dues', ?2, ?3, 'confirmed', ?4, ?5, ?5, ?6, (SELECT COALESCE(MAX(receipt_no), 0) + 1 FROM payments p WHERE p.gym_id = member_summary.gym_id)
      FROM member_summary WHERE id = ?1 AND balance >= ?2`).bind(memberId, amount, how, today, nowISO(), token),
    db.prepare(`INSERT OR IGNORE INTO notifications (member_id, kind, title, body, dedupe, day, created_at)
      SELECT member_id, 'receipt', ?, 'Receipt ' || printf('R-%04d', receipt_no) || ' for your payment on ' || ? || ' is in the app.', 'receipt:' || id, ?, ?
      FROM payments WHERE receipt_token = ?`).bind(`${rupees(amount)} received`, niceDay(today), today, nowISO(), token),
  ]);
  if (!ins.meta.changes) fail(400, 'That is more than this member owes. Add a plan first, then take the payment.');
  return token;
}
