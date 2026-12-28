import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { admin } from './admin';
import { checkAdmin, checkSecret, clearAdminCookie, clearTries, limitTries, need, setAdminCookie, startSession } from './auth';
import { me } from './me';
import { receiptPage } from './receipt';
import { runReminders } from './reminders';
import { body, fail, phone, settings, type Env } from './util';

const app = new Hono<Env>();

app.use('/api/*', async (c, next) => {
  // Only JSON is accepted for changes. With the strict cookie, this blocks forms posted from other sites.
  if (c.req.method !== 'GET' && !c.req.header('Content-Type')?.startsWith('application/json')) fail(400, 'Send JSON.');
  await next();
  c.header('Cache-Control', 'no-store');
});

const ip = (h?: string) => h ?? 'local';

app.post('/api/admin/login', async (c) => {
  const b = await body(c);
  const keys: [string, number][] = [[`a:${ip(c.req.header('CF-Connecting-IP'))}`, 8]];
  await limitTries(c.env.DB, keys);
  if (!(await checkAdmin(c.env, String(b.password ?? '').slice(0, 200)))) fail(401, 'Wrong password.');
  await clearTries(c.env.DB, keys);
  setAdminCookie(c, await startSession(c.env.DB, 'admin', null));
  return c.json({ ok: true });
});
app.post('/api/admin/logout', need('admin'), async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(c.get('tokenHash')).run();
  clearAdminCookie(c);
  return c.json({ ok: true });
});
app.post('/api/login', async (c) => {
  const b = await body(c);
  const ph = phone(b.phone);
  // Per phone, so changing address does not help someone guess a PIN.
  const keys: [string, number][] = [[`m:${ph}`, 8], [`i:${ip(c.req.header('CF-Connecting-IP'))}`, 60]];
  await limitTries(c.env.DB, keys);
  const m = await c.env.DB.prepare('SELECT id, pin_hash FROM members WHERE phone = ? AND active = 1').bind(ph).first<{ id: number; pin_hash: string }>();
  const ok = await checkSecret(c.env, String(b.pin ?? '').slice(0, 20), m?.pin_hash ?? 'none:' + '0'.repeat(64));
  if (!m || !ok) return fail(401, 'Mobile number or PIN is wrong. Ask at the desk if you need a new PIN.');
  await clearTries(c.env.DB, keys.slice(0, 1));
  return c.json({ token: await startSession(c.env.DB, 'member', m.id) });
});
app.get('/api/gym', async (c) => c.json({ name: (await settings(c.env.DB)).gym_name }));

app.route('/api/admin', admin);
app.route('/api/me', me);
app.get('/r/:token', receiptPage);
app.notFound((c) => c.json({ error: 'Not found.' }, 404));
app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status);
  console.error(e);
  return c.json({ error: 'Something went wrong on the server. Try again.' }, 500);
});

export default {
  fetch: app.fetch,
  scheduled: async (ctl, env) => {
    console.log('reminders created:', await runReminders(env.DB, ctl.scheduledTime));
  },
} satisfies ExportedHandler<Env['Bindings']>;
