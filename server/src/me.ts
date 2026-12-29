import { Hono } from 'hono';
import { checkSecret, hashSecret, need } from './auth';
import { logoUrl } from './files';
import { body, dayIST, fail, int, nowISO, present, text, type Env, type Summary } from './util';
import { memberWorkout } from './workouts';

/** Everything here is scoped to the signed-in member. The member and gym only ever come from the session. */
export const me = new Hono<Env>();
me.use('*', need('member'));

const mine = async (db: D1Database, id: number) => (await db.prepare('SELECT * FROM member_summary WHERE id = ?').bind(id).first<Summary>())!;

me.get('/', async (c) => {
  const db = c.env.DB;
  const id = c.get('memberId');
  const gym = c.get('gym');
  const [m, pays, visits, notes, plans, workout] = await Promise.all([
    mine(db, id),
    db.prepare('SELECT id, purpose, amount, method, status, utr, receipt_no, receipt_token, paid_on FROM payments WHERE member_id = ? ORDER BY id DESC LIMIT 30').bind(id).all(),
    db.prepare('SELECT day, at FROM checkins WHERE member_id = ? ORDER BY day DESC LIMIT 60').bind(id).all(),
    db.prepare('SELECT id, kind, title, body, day FROM notifications WHERE member_id = ? ORDER BY id DESC LIMIT 30').bind(id).all(),
    db.prepare("SELECT id, name, length, unit, price FROM plans WHERE gym_id = ? AND active = 1 ORDER BY length * CASE unit WHEN 'month' THEN 30 ELSE 1 END, price").bind(gym.id).all(),
    memberWorkout(db, id),
  ]);
  const { notes: _private, active: _a, balance: _b, sub_id: _s, gym_id: _g, photo_key: _p, ...profile } = present(m, dayIST());
  return c.json({
    ...profile, today: dayIST(), workout, payments: pays.results, checkins: visits.results, notifications: notes.results, plans: plans.results,
    gym: { name: gym.name, logo: logoUrl(gym.logo_key), rules: gym.rules, upi_id: gym.upi_id, upi_name: gym.upi_name || gym.name },
  });
});

me.get('/notifications', async (c) => {
  const after = int(c.req.query('after') ?? '0', 'after', 0, 1e12);
  const { results } = await c.env.DB.prepare('SELECT id, title, body FROM notifications WHERE member_id = ? AND id > ? ORDER BY id LIMIT 10').bind(c.get('memberId'), after).all();
  return c.json(results);
});

me.post('/payments', async (c) => {
  const db = c.env.DB;
  const b = await body(c);
  const m = await mine(db, c.get('memberId'));
  const utr = text(b.utr, 'UTR number', { max: 20 }).replace(/\s/g, '');
  if (!/^\d{12}$/.test(utr)) fail(400, 'The UTR is the 12-digit number shown in your UPI app after paying.');
  let amount: number;
  let planId: number | null = null;
  if (b.purpose === 'dues') {
    amount = Math.max(0, m.balance);
    if (!amount) return fail(400, 'You have nothing left to pay.');
  } else if (b.purpose === 'renewal') {
    const plan = await db.prepare('SELECT id, price FROM plans WHERE id = ? AND gym_id = ? AND active = 1').bind(int(b.plan_id, 'Plan', 1, 1e9), m.gym_id).first<{ id: number; price: number }>();
    if (!plan || !plan.price) return fail(400, 'Choose a plan from the list.');
    amount = plan.price;
    planId = plan.id;
  } else return fail(400, 'Choose what you are paying for.');
  // If the price changed while the member was in their UPI app, the owner needs to sort it out by hand.
  if (int(b.amount, 'Amount', 1, 1_000_000) !== amount) return fail(409, 'The amount has changed since you opened this screen. Show your payment at the desk.');
  if (m.pending) return fail(409, 'You already have a payment waiting for the gym to confirm.');
  const r = await db.prepare(`INSERT OR IGNORE INTO payments (gym_id, member_id, purpose, plan_id, amount, method, status, utr, paid_on, created_at) VALUES (?, ?, ?, ?, ?, 'upi', 'pending', ?, ?, ?)`)
    .bind(m.gym_id, m.id, b.purpose, planId, amount, utr, dayIST(), nowISO()).run();
  if (!r.meta.changes) return fail(409, 'This UTR number has already been used. Check it and try again.');
  return c.json({ ok: true }, 201);
});

me.post('/checkin', async (c) => {
  const db = c.env.DB;
  const b = await body(c);
  const gym = c.get('gym');
  if (b.code !== `GYMDOOR:${gym.door_code}`) fail(400, 'This is not the check-in code for your gym. Scan the poster at the door.');
  const m = present(await mine(db, c.get('memberId')), dayIST());
  if (gym.block_expired && (m.status === 'expired' || m.status === 'none')) fail(403, 'You need a running plan to check in at this gym. Renew in the app or at the desk, then scan again.');
  const r = await db.prepare("INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at, method) VALUES (?, ?, ?, ?, 'qr')").bind(gym.id, m.id, dayIST(), nowISO()).run();
  return c.json({ already: !r.meta.changes, name: m.name, status: m.status, days_left: m.days_left, due: m.due });
});

me.post('/pin', async (c) => {
  const db = c.env.DB;
  const b = await body(c);
  const row = await db.prepare('SELECT pin_hash FROM members WHERE id = ?').bind(c.get('memberId')).first<{ pin_hash: string }>();
  if (!(await checkSecret(c.env, String(b.current ?? ''), row!.pin_hash))) fail(400, 'Current PIN is wrong.');
  if (typeof b.next !== 'string' || !/^\d{6}$/.test(b.next)) return fail(400, 'The new PIN must be 6 digits.');
  await db.batch([
    db.prepare('UPDATE members SET pin_hash = ? WHERE id = ?').bind(await hashSecret(c.env, b.next), c.get('memberId')),
    db.prepare('DELETE FROM sessions WHERE member_id = ? AND token_hash <> ?').bind(c.get('memberId'), c.get('tokenHash')),
  ]);
  return c.json({ ok: true });
});

me.post('/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(c.get('tokenHash')).run();
  return c.json({ ok: true });
});
