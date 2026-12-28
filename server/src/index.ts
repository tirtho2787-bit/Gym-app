import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { admin } from './admin';
import { checkPlatform, checkSecret, clearTries, countTries, endPanelSession, setPanelCookie, startSession, tooMany } from './auth';
import { logoFile } from './files';
import { me } from './me';
import { platform } from './platform';
import { receiptPage } from './receipt';
import { runReminders } from './reminders';
import { body, fail, phone, type Env, type Gym } from './util';

const app = new Hono<Env>();

app.use('/api/*', async (c, next) => {
  // Only JSON and pictures are accepted for changes. A form on another site can send neither, and the cookie is strict too.
  if (c.req.method !== 'GET' && !/^(application\/json|image\/)/.test(c.req.header('Content-Type') ?? '')) fail(400, 'Send JSON.');
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});

const ip = (h?: string) => h ?? 'local';

// Checked when no account matches, so a wrong phone number takes as long as a wrong password.
const NOBODY = 'none:' + '0'.repeat(64);

app.post('/api/platform/login', async (c) => {
  const b = await body(c);
  const key = `s:${ip(c.req.header('CF-Connecting-IP'))}`;
  if ((await countTries(c.env.DB, [key]))[0] > 8) tooMany();
  if (!(await checkPlatform(c.env, String(b.password ?? '').slice(0, 200)))) fail(401, 'Wrong password.');
  await clearTries(c.env.DB, key);
  setPanelCookie(c, await startSession(c.env.DB, 'platform'));
  return c.json({ ok: true });
});
app.post('/api/admin/login', async (c) => {
  const b = await body(c);
  const ph = phone(b.phone);
  const [mine, here] = await countTries(c.env.DB, [`o:${ph}`, `i:${ip(c.req.header('CF-Connecting-IP'))}`]);
  if (mine > 8 || here > 60) tooMany();
  const g = await c.env.DB.prepare('SELECT * FROM gyms WHERE owner_phone = ?').bind(ph).first<Gym>();
  const ok = await checkSecret(c.env, String(b.password ?? '').slice(0, 200), g?.password_hash ?? NOBODY);
  if (!g || !ok) return fail(401, 'Mobile number or password is wrong.');
  if (!g.active) return fail(403, 'This gym account is turned off. Contact the person who set it up for you.');
  await clearTries(c.env.DB, `o:${ph}`);
  setPanelCookie(c, await startSession(c.env.DB, 'admin', g.id));
  return c.json({ ok: true });
});
for (const role of ['admin', 'platform']) app.post(`/api/${role}/logout`, async (c) => { await endPanelSession(c); return c.json({ ok: true }); });

app.post('/api/login', async (c) => {
  const b = await body(c);
  const ph = phone(b.phone);
  const { results } = await c.env.DB.prepare(
    'SELECT m.id, m.gym_id, m.pin_hash FROM members m JOIN gyms g ON g.id = m.gym_id WHERE m.phone = ? AND m.active = 1 AND g.active = 1',
  ).bind(ph).all<{ id: number; gym_id: number; pin_hash: string }>();
  // Tries are counted per membership, so one gym resetting a PIN never gives extra guesses at another gym.
  const [here, ...counts] = await countTries(c.env.DB, [`i:${ip(c.req.header('CF-Connecting-IP'))}`, ...(results.length ? results.map((m) => `m:${m.id}`) : [`p:${ph}`])]);
  const open = results.filter((_, i) => counts[i] <= 8);
  if (here > 60 || (results.length ? !open.length : counts[0] > 8)) tooMany();
  const pin = String(b.pin ?? '').slice(0, 20);
  if (!open.length) await checkSecret(c.env, pin, NOBODY);
  const found = [];
  for (const m of open) if (await checkSecret(c.env, pin, m.pin_hash)) found.push(m);
  if (!found.length) fail(401, 'Mobile number or PIN is wrong. Ask at the desk if you need a new PIN.');
  if (found.length > 1) fail(409, 'You are in two gyms with the same PIN. Ask one of them for a new PIN.');
  await clearTries(c.env.DB, `m:${found[0].id}`);
  return c.json({ token: await startSession(c.env.DB, 'member', found[0].gym_id, found[0].id) });
});

app.route('/api/admin', admin);
app.route('/api/platform', platform);
app.route('/api/me', me);
app.get('/logo/:gym/:file', logoFile);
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
