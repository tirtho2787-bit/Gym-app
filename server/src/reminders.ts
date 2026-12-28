import { addDays, dayIST, niceDay, nowISO, present, rupees, waLink, type Gym, type Summary } from './util';

const BEFORE = [7, 3, 1, 0]; // days left when an "ending soon" reminder goes out
const REPEAT = 3; // days between repeat reminders for an unpaid fee or a lapsed plan
const STOP_AFTER = 30; // stop chasing a lapsed plan after this many days

/** Daily job, for every gym or just one. Safe to run more than once a day: each reminder has a key that can be stored only once. */
export async function runReminders(db: D1Database, ms = Date.now(), gymId: number | null = null) {
  const today = dayIST(ms);
  const [{ results: members }, { results: sent }] = await Promise.all([
    db.prepare('SELECT s.*, g.name AS gym FROM member_summary s JOIN gyms g ON g.id = s.gym_id WHERE s.active = 1 AND g.active = 1 AND (?1 IS NULL OR g.id = ?1)').bind(gymId).all<Summary & { gym: string }>(),
    db.prepare("SELECT member_id, subscription_id, kind FROM notifications WHERE day > ? AND kind IN ('dues','expired')").bind(addDays(today, -REPEAT))
      .all<{ member_id: number; subscription_id: number; kind: string }>(),
  ]);
  const recent = new Set(sent.map((l) => `${l.member_id}:${l.subscription_id}:${l.kind}`));
  const out: { m: Summary; kind: string; title: string; body: string; key: string }[] = [];
  for (const raw of members) {
    const m = { ...present(raw, today), gym: raw.gym };
    if (!m.end_date || m.days_left === null || m.pending) continue; // no plan, or a payment is waiting for the owner
    const ready = (kind: string) => !recent.has(`${m.id}:${m.sub_id}:${kind}`);
    const step = [...BEFORE].reverse().find((d) => m.days_left! <= d);
    if (m.days_left >= 0 && step !== undefined) {
      // Uses the nearest step, so a missed run is caught up the next day.
      const when = m.days_left === 0 ? 'today' : m.days_left === 1 ? 'tomorrow' : `in ${m.days_left} days`;
      out.push({ m: raw, kind: 'expiring', title: `Your plan ends ${when}`, body: `Your ${m.plan_name} plan at ${m.gym} ends on ${niceDay(m.end_date)}. Renew in the app to keep training.`, key: `expiring:${m.sub_id}:${step}` });
    }
    if (m.days_left < 0 && m.days_left >= -STOP_AFTER && ready('expired')) {
      out.push({ m: raw, kind: 'expired', title: 'Your plan has ended', body: `Your ${m.plan_name} plan ended on ${niceDay(m.end_date)}. Renew in the app to start again.`, key: `expired:${m.sub_id}:${today}` });
    }
    if (m.due > 0 && ready('dues')) {
      out.push({ m: raw, kind: 'dues', title: `${rupees(m.due)} fee due`, body: `You have ${rupees(m.due)} left to pay at ${m.gym}. Pay by UPI in the app.`, key: `dues:${m.sub_id}:${today}` });
    }
  }
  let created = 0;
  // One statement per 500 reminders, because the free plan limits how many queries one run may make.
  for (let i = 0; i < out.length; i += 500) {
    const rows = out.slice(i, i + 500).map((n) => ({ m: n.m.id, s: n.m.sub_id, kind: n.kind, title: n.title, body: n.body, key: n.key }));
    const r = await db.prepare(
      `INSERT OR IGNORE INTO notifications (member_id, subscription_id, kind, title, body, dedupe, day, created_at)
       SELECT value->>'m', value->>'s', value->>'kind', value->>'title', value->>'body', value->>'key', ?2, ?3 FROM json_each(?1)`,
    ).bind(JSON.stringify(rows), today, nowISO()).run();
    created += r.meta.changes;
  }
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(ms),
    db.prepare('DELETE FROM login_attempts WHERE resets_at < ?').bind(ms),
  ]);
  return created;
}

/** Members who got an app reminder at least N days ago for their current plan and still have not paid. */
export async function whatsappQueue(db: D1Database, gym: Gym, today: string) {
  const cutoff = addDays(today, -gym.whatsapp_after_days);
  const { results } = await db.prepare(
    `SELECT s.*, (SELECT MIN(day) FROM notifications n WHERE n.member_id = s.id AND n.subscription_id = s.sub_id AND n.kind IN ('dues','expired')) AS reminded_on,
       (SELECT COUNT(*) FROM sessions x WHERE x.member_id = s.id) AS app_logins
     FROM member_summary s
     WHERE s.gym_id = ?5 AND s.active = 1 AND s.pending = 0 AND (s.balance > 0 OR s.end_date < ?1) AND s.end_date >= ?4
       AND EXISTS (SELECT 1 FROM notifications n WHERE n.member_id = s.id AND n.subscription_id = s.sub_id AND n.kind IN ('dues','expired') AND n.day <= ?2)
       AND NOT EXISTS (SELECT 1 FROM whatsapp_log w WHERE w.member_id = s.id AND w.day > ?3)
     ORDER BY s.balance DESC, s.end_date`,
  ).bind(today, cutoff, addDays(today, -7), addDays(today, -365), gym.id).all<Summary & { reminded_on: string; app_logins: number }>();
  return results.map((r) => {
    const m = present(r, today);
    const lines = [`Hi ${m.name}, this is ${gym.name}.`];
    if (m.status === 'expired') lines.push(`Your ${m.plan_name} plan ended on ${niceDay(m.end_date!)}. We'd love to have you back.`);
    if (m.due) lines.push(`${rupees(m.due)} of your fee is still to be paid.`);
    lines.push(gym.upi_id ? `You can pay in the gym app, or by UPI to ${gym.upi_id}.` : 'You can pay at the front desk.');
    return { ...m, reminded_on: r.reminded_on, has_app: r.app_logins > 0, wa_url: waLink(m.phone, lines.join(' ')) };
  });
}
