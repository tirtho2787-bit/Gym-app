import { Hono } from 'hono';
import { checkSecret, hashSecret, need, newPin, randomHex } from './auth';
import { logoUrl, savePicture, sendPicture } from './files';
import { confirmPayment, takePayment } from './payments';
import { runReminders, whatsappQueue } from './reminders';
import { addDays, body, day, dayIST, fail, idParam, int, method, nowISO, phone, planEnd, present, text, waLink, type Env, type Gym, type Summary, type Unit } from './util';
import { memberWorkout, workouts } from './workouts';

/** The owner's panel. Every query is limited to c.get('gym'), which comes from the sign-in. */
export const admin = new Hono<Env>();
admin.use('*', need('admin'));
admin.route('/', workouts);

const shown = (g: Gym) => ({
  name: g.name, logo: logoUrl(g.logo_key), rules: g.rules, upi_id: g.upi_id, upi_name: g.upi_name, whatsapp_after_days: g.whatsapp_after_days,
  block_expired: !!g.block_expired, door_code: g.door_code, owner_phone: g.owner_phone,
});

admin.get('/home', async (c) => {
  const db = c.env.DB;
  const today = dayIST();
  const gym = c.get('gym');
  const [members, money, checkins, pending, followUps, queue, plans] = await Promise.all([
    db.prepare('SELECT * FROM member_summary WHERE gym_id = ? AND active = 1').bind(gym.id).all<Summary>(),
    db.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE gym_id = ? AND status = 'confirmed' AND paid_on >= ?").bind(gym.id, today.slice(0, 8) + '01').first<{ total: number }>(),
    db.prepare(`SELECT c.at, c.method, s.* FROM checkins c JOIN member_summary s ON s.id = c.member_id WHERE c.gym_id = ? AND c.day = ? ORDER BY c.at DESC`).bind(gym.id, today).all<Summary & { at: string; method: string }>(),
    pendingPayments(db, gym.id),
    db.prepare("SELECT * FROM enquiries WHERE gym_id = ? AND status = 'open' AND follow_up_on <= ? ORDER BY follow_up_on").bind(gym.id, today).all(),
    whatsappQueue(db, gym, today),
    db.prepare('SELECT COUNT(*) AS n FROM plans WHERE gym_id = ? AND active = 1').bind(gym.id).first<{ n: number }>(),
  ]);
  const all = members.results.map((m) => present(m, today));
  const count = (s: string) => all.filter((m) => m.status === s).length;
  return c.json({
    today,
    counts: { active: count('active'), expiring: count('expiring'), expired: count('expired'), none: count('none') },
    due_count: all.filter((m) => m.due > 0).length,
    due_total: all.reduce((a, m) => a + m.due, 0),
    collected_this_month: money!.total,
    expiring: all.filter((m) => m.status === 'expiring').sort((a, b) => a.days_left! - b.days_left!),
    checkins: checkins.results.map((r) => present(r, today)),
    pending, follow_ups: followUps.results, whatsapp: queue,
    setup: { plans: plans!.n > 0, upi: !!gym.upi_id, logo: !!gym.logo_key, rules: !!gym.rules },
  });
});

// ---- members ----
admin.get('/members', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM member_summary WHERE gym_id = ? ORDER BY active DESC, name COLLATE NOCASE').bind(c.get('gym').id).all<Summary>();
  const today = dayIST();
  return c.json(results.map((m) => present(m, today)));
});

const summary = async (db: D1Database, gym: Gym, id: number) =>
  (await db.prepare('SELECT * FROM member_summary WHERE id = ? AND gym_id = ?').bind(id, gym.id).first<Summary>()) ?? fail(404, 'Member not found.');

type PlanChoice = { plan: { id: number; name: string; length: number; unit: Unit }; price: number; start: string; paid: number; how: 'cash' | 'upi' | 'card' };
async function readPlan(db: D1Database, gym: Gym, b: Record<string, unknown>, defaultStart: string): Promise<PlanChoice> {
  const plan = await db.prepare('SELECT * FROM plans WHERE id = ? AND gym_id = ? AND active = 1').bind(int(b.plan_id, 'Plan', 1, 1e9), gym.id).first<{ id: number; name: string; length: number; unit: Unit; price: number }>();
  if (!plan) return fail(400, 'Choose a plan from the list.');
  const price = b.price == null || b.price === '' ? plan.price : int(b.price, 'Price', 0, 1_000_000);
  const paid = b.paid == null || b.paid === '' ? 0 : int(b.paid, 'Amount paid', 0, 1_000_000);
  if (paid > price) fail(400, 'Amount paid is more than the price.');
  return { plan, price, paid, start: b.start_date ? day(b.start_date, 'Start date') : defaultStart, how: paid ? method(b.method) : 'cash' };
}
const insertPlan = (db: D1Database, memberId: number, p: PlanChoice) =>
  db.prepare('INSERT INTO subscriptions (member_id, plan_id, plan_name, price, start_date, end_date, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(memberId, p.plan.id, p.plan.name, p.price, p.start, planEnd(p.start, p.plan.length, p.plan.unit), nowISO()).run();

const welcome = (gym: Gym, name: string, ph: string, pin: string) =>
  waLink(ph, `Hi ${name}, welcome to ${gym.name}! Sign in to the gym app with mobile number ${ph} and PIN ${pin}.`);

admin.post('/members', async (c) => {
  const db = c.env.DB;
  const gym = c.get('gym');
  const b = await body(c);
  const name = text(b.name, 'Name');
  const ph = phone(b.phone);
  const notes = text(b.notes, 'Notes', { max: 500, optional: true });
  const today = dayIST();
  const plan = b.plan_id ? await readPlan(db, gym, b, today) : null;
  const enquiry = b.enquiry_id ? int(b.enquiry_id, 'Enquiry', 1, 1e12) : null;
  const pin = newPin();
  const row = await db.prepare('INSERT INTO members (gym_id, name, phone, pin_hash, joined_on, notes) VALUES (?,?,?,?,?,?) ON CONFLICT(gym_id, phone) DO NOTHING RETURNING id')
    .bind(gym.id, name, ph, await hashSecret(c.env, pin), today, notes).first<{ id: number }>();
  if (!row) return fail(409, 'A member with this mobile number already exists.');
  if (plan) {
    await insertPlan(db, row.id, plan);
    if (plan.paid) await takePayment(db, row.id, plan.paid, plan.how, today);
  }
  if (enquiry) await db.prepare("UPDATE enquiries SET status = 'joined', member_id = ? WHERE id = ? AND gym_id = ?").bind(row.id, enquiry, gym.id).run();
  return c.json({ id: row.id, pin, wa_url: welcome(gym, name, ph, pin) }, 201);
});

admin.get('/members/:id', async (c) => {
  const db = c.env.DB;
  const id = idParam(c.req.param('id'));
  const m = await summary(db, c.get('gym'), id); // first, so another gym's member stops here
  const [subs, pays, visits, notes, workout] = await Promise.all([
    db.prepare('SELECT * FROM subscriptions WHERE member_id = ? ORDER BY end_date DESC, id DESC').bind(id).all(),
    db.prepare('SELECT * FROM payments WHERE member_id = ? ORDER BY id DESC LIMIT 50').bind(id).all(),
    db.prepare('SELECT day, at, method FROM checkins WHERE member_id = ? ORDER BY day DESC LIMIT 60').bind(id).all(),
    db.prepare('SELECT title, day FROM notifications WHERE member_id = ? ORDER BY id DESC LIMIT 10').bind(id).all(),
    memberWorkout(db, id),
  ]);
  return c.json({ ...present(m, dayIST()), workout, subscriptions: subs.results, payments: pays.results, checkins: visits.results, reminders: notes.results });
});

admin.patch('/members/:id', async (c) => {
  const db = c.env.DB;
  const b = await body(c);
  const m = await summary(db, c.get('gym'), idParam(c.req.param('id')));
  const active = b.active === undefined ? m.active : b.active ? 1 : 0;
  const ph = b.phone === undefined ? m.phone : phone(b.phone);
  const clash = await db.prepare('SELECT 1 FROM members WHERE gym_id = ? AND phone = ? AND id <> ?').bind(m.gym_id, ph, m.id).first();
  if (clash) fail(409, 'Another member already uses this mobile number.');
  await db.prepare('UPDATE members SET name = ?, phone = ?, notes = ?, active = ? WHERE id = ?').bind(
    b.name === undefined ? m.name : text(b.name, 'Name'), ph,
    b.notes === undefined ? m.notes : text(b.notes, 'Notes', { max: 500, optional: true }), active, m.id).run();
  if (!active) await db.prepare('DELETE FROM sessions WHERE member_id = ?').bind(m.id).run();
  return c.json({ ok: true });
});

admin.post('/members/:id/pin', async (c) => {
  const db = c.env.DB;
  const m = await summary(db, c.get('gym'), idParam(c.req.param('id')));
  const pin = newPin();
  await db.batch([
    db.prepare('UPDATE members SET pin_hash = ? WHERE id = ?').bind(await hashSecret(c.env, pin), m.id),
    db.prepare('DELETE FROM sessions WHERE member_id = ?').bind(m.id),
    db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(`m:${m.id}`),
  ]);
  return c.json({ pin, wa_url: welcome(c.get('gym'), m.name, m.phone, pin) });
});

admin.post('/members/:id/subscriptions', async (c) => {
  const db = c.env.DB;
  const m = await summary(db, c.get('gym'), idParam(c.req.param('id')));
  const today = dayIST();
  const next = m.end_date && m.end_date >= today ? addDays(m.end_date, 1) : today;
  const p = await readPlan(db, c.get('gym'), await body(c), next);
  await insertPlan(db, m.id, p);
  if (p.paid) await takePayment(db, m.id, p.paid, p.how, today);
  return c.json({ ok: true }, 201);
});

admin.post('/subscriptions/:id/cancel', async (c) => {
  const r = await c.env.DB.prepare('UPDATE subscriptions SET cancelled = 1 WHERE id = ? AND cancelled = 0 AND member_id IN (SELECT id FROM members WHERE gym_id = ?)').bind(idParam(c.req.param('id')), c.get('gym').id).run();
  if (!r.meta.changes) fail(404, 'Plan not found, or already removed.');
  return c.json({ ok: true });
});

admin.post('/members/:id/payments', async (c) => {
  const m = await summary(c.env.DB, c.get('gym'), idParam(c.req.param('id')));
  const b = await body(c);
  await takePayment(c.env.DB, m.id, int(b.amount, 'Amount', 1, 1_000_000), method(b.method), dayIST());
  return c.json({ ok: true }, 201);
});

admin.post('/members/:id/checkin', async (c) => {
  const m = await summary(c.env.DB, c.get('gym'), idParam(c.req.param('id')));
  await c.env.DB.prepare("INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at, method) VALUES (?, ?, ?, ?, 'desk')").bind(m.gym_id, m.id, dayIST(), nowISO()).run();
  return c.json({ ok: true });
});

admin.post('/members/:id/whatsapp', async (c) => {
  const m = await summary(c.env.DB, c.get('gym'), idParam(c.req.param('id')));
  await c.env.DB.prepare('INSERT INTO whatsapp_log (member_id, day, at) VALUES (?, ?, ?)').bind(m.id, dayIST(), nowISO()).run();
  return c.json({ ok: true });
});

admin.put('/members/:id/photo', async (c) => {
  const m = await summary(c.env.DB, c.get('gym'), idParam(c.req.param('id')));
  const key = await savePicture(c, 'photo');
  await c.env.DB.prepare('UPDATE members SET photo_key = ? WHERE id = ?').bind(key, m.id).run();
  if (m.photo_key) await c.env.FILES.delete(m.photo_key);
  return c.json({ ok: true });
});
admin.get('/members/:id/photo', async (c) =>
  sendPicture(c, (await summary(c.env.DB, c.get('gym'), idParam(c.req.param('id')))).photo_key, 'private, max-age=604800'));

// ---- payments ----
const pendingPayments = async (db: D1Database, gymId: number) => (await db.prepare(
  `SELECT p.*, m.name, m.phone, pl.name AS plan_name FROM payments p JOIN members m ON m.id = p.member_id LEFT JOIN plans pl ON pl.id = p.plan_id
   WHERE p.gym_id = ? AND p.status = 'pending' ORDER BY p.id`).bind(gymId).all()).results;

admin.get('/payments', async (c) => {
  const month = c.req.query('month') ?? dayIST().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) fail(400, 'Month must look like 2026-12.');
  const [pending, done] = await Promise.all([
    pendingPayments(c.env.DB, c.get('gym').id),
    c.env.DB.prepare(`SELECT p.*, m.name FROM payments p JOIN members m ON m.id = p.member_id
      WHERE p.gym_id = ? AND p.status IN ('confirmed','void') AND p.paid_on BETWEEN ? AND ? ORDER BY p.receipt_no DESC`).bind(c.get('gym').id, `${month}-01`, `${month}-31`).all(),
  ]);
  return c.json({ month, pending, payments: done.results });
});
admin.post('/payments/:id/confirm', async (c) => c.json(await confirmPayment(c.env.DB, c.get('gym').id, idParam(c.req.param('id')), dayIST())));
admin.post('/payments/:id/reject', async (c) => {
  const db = c.env.DB;
  const id = idParam(c.req.param('id'));
  const p = await db.prepare("UPDATE payments SET status = 'rejected' WHERE id = ? AND gym_id = ? AND status = 'pending' RETURNING member_id, amount, utr").bind(id, c.get('gym').id).first<{ member_id: number; amount: number; utr: string }>();
  if (!p) return fail(409, 'This payment has already been dealt with.');
  await db.prepare('INSERT OR IGNORE INTO notifications (member_id, kind, title, body, dedupe, day, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(p.member_id, 'rejected', 'Payment not found', `The gym could not find your payment of ₹${p.amount.toLocaleString('en-IN')} (UTR ${p.utr}). Check the number and send it again, or ask at the desk.`, `rejected:${id}`, dayIST(), nowISO()).run();
  return c.json({ ok: true });
});
admin.post('/payments/:id/void', async (c) => {
  const r = await c.env.DB.prepare("UPDATE payments SET status = 'void' WHERE id = ? AND gym_id = ? AND status = 'confirmed'").bind(idParam(c.req.param('id')), c.get('gym').id).run();
  if (!r.meta.changes) fail(409, 'Only a confirmed payment can be cancelled.');
  return c.json({ ok: true });
});

// ---- plans ----
admin.get('/plans', async (c) => c.json((await c.env.DB.prepare("SELECT * FROM plans WHERE gym_id = ? ORDER BY active DESC, length * CASE unit WHEN 'month' THEN 30 ELSE 1 END, price").bind(c.get('gym').id).all()).results));
const planLength = (b: Record<string, unknown>): [number, Unit] =>
  b.unit === 'day' ? [int(b.length, 'Days', 1, 1825), 'day'] : b.unit === 'month' ? [int(b.length, 'Months', 1, 60), 'month'] : fail(400, 'Choose days or months.');
const planFields = (b: Record<string, unknown>) => [text(b.name, 'Plan name', { max: 40 }), ...planLength(b), int(b.price, 'Price', 0, 1_000_000)] as const;
admin.post('/plans', async (c) => {
  await c.env.DB.prepare('INSERT INTO plans (gym_id, name, length, unit, price) VALUES (?, ?, ?, ?, ?)').bind(c.get('gym').id, ...planFields(await body(c))).run();
  return c.json({ ok: true }, 201);
});
admin.patch('/plans/:id', async (c) => {
  const b = await body(c);
  const r = await c.env.DB.prepare('UPDATE plans SET name = ?, length = ?, unit = ?, price = ?, active = ? WHERE id = ? AND gym_id = ?').bind(...planFields(b), b.active === false ? 0 : 1, idParam(c.req.param('id')), c.get('gym').id).run();
  if (!r.meta.changes) fail(404, 'Plan not found.');
  return c.json({ ok: true });
});

// ---- enquiries ----
admin.get('/enquiries', async (c) => c.json((await c.env.DB.prepare(
  `SELECT e.*, p.name AS plan_name FROM enquiries e LEFT JOIN plans p ON p.id = e.plan_id AND p.gym_id = e.gym_id
   WHERE e.gym_id = ? ORDER BY e.status = 'open' DESC, e.follow_up_on IS NULL, e.follow_up_on, e.id DESC LIMIT 500`).bind(c.get('gym').id).all()).results));
const enquiryFields = (b: Record<string, unknown>) => [
  text(b.name, 'Name'), phone(b.phone), b.plan_id ? int(b.plan_id, 'Plan', 1, 1e9) : null,
  b.quoted == null || b.quoted === '' ? null : int(b.quoted, 'Price quoted', 0, 1_000_000),
  text(b.notes, 'Notes', { max: 500, optional: true }), b.follow_up_on ? day(b.follow_up_on, 'Follow-up date') : null,
] as const;
admin.post('/enquiries', async (c) => {
  await c.env.DB.prepare('INSERT INTO enquiries (gym_id, name, phone, plan_id, quoted, notes, follow_up_on, created_on) VALUES (?,?,?,?,?,?,?,?)').bind(c.get('gym').id, ...enquiryFields(await body(c)), dayIST()).run();
  return c.json({ ok: true }, 201);
});
admin.patch('/enquiries/:id', async (c) => {
  const b = await body(c);
  const status = b.status === 'open' || b.status === 'lost' || b.status === 'joined' ? b.status : fail(400, 'Unknown status.');
  const r = await c.env.DB.prepare('UPDATE enquiries SET name = ?, phone = ?, plan_id = ?, quoted = ?, notes = ?, follow_up_on = ?, status = ? WHERE id = ? AND gym_id = ?')
    .bind(...enquiryFields(b), status, idParam(c.req.param('id')), c.get('gym').id).run();
  if (!r.meta.changes) fail(404, 'Enquiry not found.');
  return c.json({ ok: true });
});

// ---- settings and reminders ----
admin.get('/settings', (c) => c.json(shown(c.get('gym'))));
admin.patch('/settings', async (c) => {
  const b = await body(c);
  const upi = text(b.upi_id, 'UPI ID', { optional: true });
  if (upi && !/^[\w.-]{2,}@[a-zA-Z][a-zA-Z0-9]+$/.test(upi)) fail(400, 'A UPI ID looks like name@bank.');
  await c.env.DB.prepare('UPDATE gyms SET name = ?, rules = ?, upi_id = ?, upi_name = ?, whatsapp_after_days = ?, block_expired = ? WHERE id = ?').bind(
    text(b.name, 'Gym name', { max: 50 }), text(b.rules, 'Gym rules', { max: 3000, optional: true }), upi,
    text(b.upi_name, 'Name on the UPI account', { max: 50, optional: true }), int(b.whatsapp_after_days, 'Days before WhatsApp', 1, 30),
    b.block_expired ? 1 : 0, c.get('gym').id).run();
  return c.json({ ok: true });
});
admin.put('/settings/logo', async (c) => {
  const gym = c.get('gym');
  const key = await savePicture(c, 'logo');
  await c.env.DB.prepare('UPDATE gyms SET logo_key = ? WHERE id = ?').bind(key, gym.id).run();
  if (gym.logo_key) await c.env.FILES.delete(gym.logo_key);
  return c.json({ logo: logoUrl(key) });
});
admin.post('/settings/door-code', async (c) => {
  const code = randomHex(12);
  await c.env.DB.prepare('UPDATE gyms SET door_code = ? WHERE id = ?').bind(code, c.get('gym').id).run();
  return c.json({ door_code: code });
});
admin.post('/settings/password', async (c) => {
  const b = await body(c);
  const gym = c.get('gym');
  if (!(await checkSecret(c.env, String(b.current ?? '').slice(0, 200), gym.password_hash))) fail(400, 'Current password is wrong.');
  const next = typeof b.next === 'string' ? b.next : '';
  if (next.length < 10 || next.length > 200) fail(400, 'Use at least 10 characters for the new password.');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE gyms SET password_hash = ? WHERE id = ?').bind(await hashSecret(c.env, next), gym.id),
    c.env.DB.prepare("DELETE FROM sessions WHERE gym_id = ? AND role = 'admin' AND token_hash <> ?").bind(gym.id, c.get('tokenHash')),
  ]);
  return c.json({ ok: true });
});
admin.post('/reminders/run', async (c) => c.json({ sent: await runReminders(c.env.DB, Date.now(), c.get('gym').id) }));
