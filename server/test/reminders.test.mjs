import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, today, plus } from './server.mjs';
let s;
const t = today();
before(async () => { s = await start(8813); });
after(() => s.stop());
const add = async (phone, extra) => (await s.admin('/members', { body: { name: 'Kiran', phone, ...extra } })).data;
const notes = async (id) => (await s.admin('/members/' + id)).data.reminders.map((r) => r.title);
const queue = async () => (await s.admin('/home')).data.whatsapp;

test('ending-soon reminders go out at 7, 3, 1 and 0 days, once each', async () => {
  const m = await add('9200000001', { plan_id: 1, paid: 1000, method: 'cash' });
  const end = (await s.admin('/members/' + m.id)).data.end_date;
  for (const left of [8, 7, 7, 5, 3, 1, 0]) await s.cron(plus(end, -left));
  assert.deepEqual((await notes(m.id)).reverse(), ['₹1,000 received', 'Your plan ends in 7 days', 'Your plan ends in 3 days', 'Your plan ends tomorrow', 'Your plan ends today']);
});

test('app reminder first; WhatsApp only after 3 days unpaid; paying clears it', async () => {
  const m = await add('9200000002', { plan_id: 1 });
  await s.cron(plus(t, -2));
  assert.equal((await queue()).some((q) => q.id === m.id), false, 'too soon for WhatsApp');
  const n = await add('9200000003', { plan_id: 1 });
  await s.cron(plus(t, -3));
  const q = (await queue()).find((x) => x.id === n.id);
  assert.ok(q, 'queued after 3 days');
  assert.match(decodeURIComponent(q.wa_url), /wa\.me\/919200000003.*₹1,000/);
  await s.admin(`/members/${n.id}/payments`, { body: { amount: 1000, method: 'cash' } });
  assert.equal((await queue()).some((x) => x.id === n.id), false);
});

test('a lapsed plan is chased every 3 days, WhatsApp is not repeated within a week, a waiting payment pauses both', async () => {
  const m = await add('9200000004', { plan_id: 1, paid: 1000, method: 'cash', start_date: plus(t, -45) });
  for (const d of [-6, -5, -4, -3]) await s.cron(plus(t, d));
  assert.equal((await notes(m.id)).filter((x) => x === 'Your plan has ended').length, 2);
  assert.ok((await queue()).some((x) => x.id === m.id));
  await s.admin(`/members/${m.id}/whatsapp`, { method: 'POST' });
  assert.equal((await queue()).some((x) => x.id === m.id), false);
  const p = await add('9200000005', { plan_id: 1 });
  const me = await s.member('9200000005', p.pin);
  await me('/payments', { body: { purpose: 'dues', amount: 1000, utr: '123412341234' } });
  await s.cron(plus(t, -4));
  assert.deepEqual(await notes(p.id), []);
});

test('the app can ask for only what is new', async () => {
  const m = await add('9200000006', { plan_id: 1, paid: 500, method: 'cash' });
  const me = await s.member('9200000006', m.pin);
  const all = (await me('/notifications?after=0')).data;
  assert.equal(all.length, 1);
  assert.deepEqual((await me('/notifications?after=' + all[0].id)).data, []);
});
