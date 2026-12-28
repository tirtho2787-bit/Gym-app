import { addDays, dayIST, daysBetween, niceDay, nowISO, present, rupees, settings, waLink, type Summary } from './util';

const BEFORE = [7, 3, 1, 0]; // days left when an "ending soon" reminder goes out
const REPEAT = 3; // days between repeat reminders for an unpaid fee or a lapsed plan
const STOP_AFTER = 30; // stop chasing a lapsed plan after this many days

const activeMembers = (db: D1Database) => db.prepare('SELECT * FROM member_summary WHERE active = 1').all<Summary>();

/** Daily job. Safe to run more than once a day: each reminder has a key that can be stored only once. */
export async function runReminders(db: D1Database, ms = Date.now()) {
  const today = dayIST(ms);
  const [{ results: members }, { results: last }, cfg] = await Promise.all([
    activeMembers(db),
    db.prepare("SELECT member_id, subscription_id, kind, MAX(day) AS day FROM notifications WHERE kind IN ('dues','expired') GROUP BY member_id, subscription_id, kind")
      .all<{ member_id: number; subscription_id: number; kind: string; day: string }>(),
    settings(db),
  ]);
  const lastDay = new Map(last.map((l) => [`${l.member_id}:${l.subscription_id}:${l.kind}`, l.day]));
  const out: { m: Summary; kind: string; title: string; body: string; key: string }[] = [];
  for (const raw of members) {
    const m = present(raw, today);
    if (!m.end_date || m.days_left === null || m.pending) continue; // no plan, or a payment is waiting for the owner
    const ready = (kind: string) => {
      const d = lastDay.get(`${m.id}:${m.sub_id}:${kind}`);
      return !d || daysBetween(d, today) >= REPEAT;
    };
    const step = [...BEFORE].reverse().find((d) => m.days_left! <= d);
    if (m.days_left >= 0 && step !== undefined) {
      // Uses the nearest step, so a missed run is caught up the next day.
      const when = m.days_left === 0 ? 'today' : m.days_left === 1 ? 'tomorrow' : `in ${m.days_left} days`;
      out.push({ m: raw, kind: 'expiring', title: `Your plan ends ${when}`, body: `Your ${m.plan_name} plan at ${cfg.gym_name} ends on ${niceDay(m.end_date)}. Renew in the app to keep training.`, key: `expiring:${m.sub_id}:${step}` });
    }
    if (m.days_left < 0 && m.days_left >= -STOP_AFTER && ready('expired')) {
      out.push({ m: raw, kind: 'expired', title: 'Your plan has ended', body: `Your ${m.plan_name} plan ended on ${niceDay(m.end_date)}. Renew in the app to start again.`, key: `expired:${m.sub_id}:${today}` });
    }
    if (m.due > 0 && ready('dues')) {
      out.push({ m: raw, kind: 'dues', title: `${rupees(m.due)} fee due`, body: `You have ${rupees(m.due)} left to pay at ${cfg.gym_name}. Pay by UPI in the app.`, key: `dues:${m.sub_id}:${today}` });
    }
  }
  let created = 0;
  for (let i = 0; i < out.length; i += 50) {
    const res = await db.batch(out.slice(i, i + 50).map((n) => db.prepare(
      'INSERT OR IGNORE INTO notifications (member_id, subscription_id, kind, title, body, dedupe, day, created_at) VALUES (?,?,?,?,?,?,?,?)',
    ).bind(n.m.id, n.m.sub_id, n.kind, n.title, n.body, n.key, today, nowISO())));
    created += res.reduce((a, r) => a + r.meta.changes, 0);
  }
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(ms),
    db.prepare('DELETE FROM login_attempts WHERE resets_at < ?').bind(ms),
  ]);
  return created;
}

/** Members who got an app reminder at least N days ago for their current plan and still have not paid. */
export async function whatsappQueue(db: D1Database, today: string) {
  const cfg = await settings(db);
  const cutoff = addDays(today, -Number(cfg.whatsapp_after_days));
  const { results } = await db.prepare(
    `SELECT s.*, (SELECT MIN(day) FROM notifications n WHERE n.member_id = s.id AND n.subscription_id = s.sub_id AND n.kind IN ('dues','expired')) AS reminded_on,
       (SELECT COUNT(*) FROM sessions x WHERE x.member_id = s.id) AS app_logins
     FROM member_summary s
     WHERE s.active = 1 AND s.pending = 0 AND (s.balance > 0 OR s.end_date < ?1) AND s.end_date >= ?4
       AND EXISTS (SELECT 1 FROM notifications n WHERE n.member_id = s.id AND n.subscription_id = s.sub_id AND n.kind IN ('dues','expired') AND n.day <= ?2)
       AND NOT EXISTS (SELECT 1 FROM whatsapp_log w WHERE w.member_id = s.id AND w.day > ?3)
     ORDER BY s.balance DESC, s.end_date`,
  ).bind(today, cutoff, addDays(today, -7), addDays(today, -365)).all<Summary & { reminded_on: string; app_logins: number }>();
  return results.map((r) => {
    const m = present(r, today);
    const lines = [`Hi ${m.name}, this is ${cfg.gym_name}.`];
    if (m.status === 'expired') lines.push(`Your ${m.plan_name} plan ended on ${niceDay(m.end_date!)}. We'd love to have you back.`);
    if (m.due) lines.push(`${rupees(m.due)} of your fee is still to be paid.`);
    lines.push(cfg.upi_id ? `You can pay in the gym app, or by UPI to ${cfg.upi_id}.` : 'You can pay at the front desk.');
    return { ...m, reminded_on: r.reminded_on, has_app: r.app_logins > 0, wa_url: waLink(m.phone, lines.join(' ')) };
  });
}
