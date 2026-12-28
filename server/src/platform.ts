import { Hono } from 'hono';
import { hashSecret, need, randomHex } from './auth';
import { body, dayIST, fail, idParam, phone, text, waLink, type Env } from './util';

/** For whoever sells the software: adds gyms and turns them on or off. It shows counts, never members' details. */
export const platform = new Hono<Env>();
platform.use('*', need('platform'));

const welcome = (origin: string, name: string, ph: string, password: string) =>
  waLink(ph, `Your gym panel for ${name} is ready.\nOpen ${origin}\nMobile number: ${ph}\nPassword: ${password}\nPlease change the password in Settings.`);

platform.get('/gyms', async (c) => c.json((await c.env.DB.prepare(
  `SELECT g.id, g.name, g.owner_name, g.owner_phone, g.active, g.logo_key, g.created_on,
     (SELECT COUNT(*) FROM members m WHERE m.gym_id = g.id AND m.active = 1) AS members
   FROM gyms g ORDER BY g.active DESC, g.name COLLATE NOCASE`).all()).results));

platform.post('/gyms', async (c) => {
  const b = await body(c);
  const name = text(b.name, 'Gym name', { max: 50 });
  const ph = phone(b.phone);
  const password = randomHex(5);
  const row = await c.env.DB.prepare(
    `INSERT INTO gyms (name, owner_name, owner_phone, password_hash, door_code, created_on) VALUES (?,?,?,?,?,?) ON CONFLICT(owner_phone) DO NOTHING RETURNING id`,
  ).bind(name, text(b.owner_name, 'Owner name'), ph, await hashSecret(c.env, password), randomHex(12), dayIST()).first<{ id: number }>();
  if (!row) return fail(409, 'Another gym already uses this mobile number.');
  return c.json({ id: row.id, password, wa_url: welcome(new URL(c.req.url).origin, name, ph, password) }, 201);
});

const find = async (c: { env: Env['Bindings'] }, id: string) =>
  (await c.env.DB.prepare('SELECT id, name, owner_phone FROM gyms WHERE id = ?').bind(idParam(id)).first<{ id: number; name: string; owner_phone: string }>()) ?? fail(404, 'Gym not found.');

platform.patch('/gyms/:id', async (c) => {
  const g = await find(c, c.req.param('id'));
  const { active } = await body(c);
  if (typeof active !== 'boolean') fail(400, 'Say whether the gym is on or off.');
  await c.env.DB.prepare('UPDATE gyms SET active = ? WHERE id = ?').bind(active ? 1 : 0, g.id).run();
  return c.json({ ok: true });
});
platform.post('/gyms/:id/password', async (c) => {
  const g = await find(c, c.req.param('id'));
  const password = randomHex(5);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE gyms SET password_hash = ? WHERE id = ?').bind(await hashSecret(c.env, password), g.id),
    c.env.DB.prepare("DELETE FROM sessions WHERE gym_id = ? AND role = 'admin'").bind(g.id),
    c.env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(`o:${g.owner_phone}`),
  ]);
  return c.json({ password, wa_url: welcome(new URL(c.req.url).origin, g.name, g.owner_phone, password) });
});
