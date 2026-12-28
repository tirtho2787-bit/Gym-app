import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, today, plus } from './server.mjs';
let s;
before(async () => { s = await start(8812); });
after(() => s.stop());
const add = async (phone, extra = {}) => (await s.admin('/members', { body: { name: 'Ravi', phone, ...extra } })).data;

test('a member sees only their own record and can never use the owner API', async () => {
  const a = await add('9100000001', { plan_id: 1, notes: 'owner-only note' }), b = await add('9100000002', { plan_id: 2 });
  const me = await s.member('9100000001', a.pin);
  const { data } = await me();
  assert.equal(data.id, a.id);
  assert.ok(!JSON.stringify(data).includes('owner-only note'));
  for (const path of ['/home', '/members', '/members/' + b.id, '/payments', '/enquiries', '/settings']) {
    for (const headers of [{}, { Authorization: `Bearer ${me.token}` }, { Cookie: `__Host-gym=${me.token}` }])
      assert.equal((await s.call('/api/admin' + path, { headers })).status, 401, path);
  }
  assert.equal((await s.call('/api/me')).status, 401);
});

test('a wrong PIN is refused, repeated tries are blocked, and a new PIN lifts the block', async () => {
  const m = await add('9100000003');
  const bad = String((Number(m.pin) + 1) % 1e6).padStart(6, '0');
  for (let i = 0; i < 8; i++) assert.equal((await s.call('/api/login', { body: { phone: '9100000003', pin: bad } })).status, 401);
  assert.equal((await s.call('/api/login', { body: { phone: '9100000003', pin: m.pin } })).status, 429);
  const { pin } = (await s.admin(`/members/${m.id}/pin`, { method: 'POST' })).data;
  assert.equal((await s.call('/api/login', { body: { phone: '+91 91000 00003', pin } })).status, 200);
});

test('turning a member off signs them out', async () => {
  const m = await add('9100000004');
  const me = await s.member('9100000004', m.pin);
  await s.admin('/members/' + m.id, { method: 'PATCH', body: { active: false } });
  assert.equal((await me()).status, 401);
  assert.equal((await s.call('/api/login', { body: { phone: '9100000004', pin: m.pin } })).status, 401);
});

test('door QR marks attendance once a day, and an old poster stops working', async () => {
  const m = await add('9100000005', { plan_id: 1 });
  const me = await s.member('9100000005', m.pin);
  assert.ok(!JSON.stringify((await me()).data).includes('door_code'));
  const { door_code } = (await s.admin('/settings')).data;
  const code = 'GYMDOOR:' + door_code;
  assert.equal((await me('/checkin', { body: { code: 'GYMDOOR:x' } })).status, 400);
  assert.equal((await me('/checkin', { body: { code } })).data.already, false);
  assert.equal((await me('/checkin', { body: { code } })).data.already, true);
  assert.equal((await s.admin('/home')).data.checkins.filter((c) => c.id === m.id).length, 1);
  await s.admin('/settings/door-code', { method: 'POST' });
  assert.equal((await me('/checkin', { body: { code } })).status, 400);
});

test('enquiry: follow-up shows on the day, and joining links the member', async () => {
  assert.equal((await s.admin('/enquiries', { body: { name: 'Meena', phone: '9100000006', plan_id: 2, quoted: 2500, follow_up_on: today() } })).status, 201);
  assert.equal((await s.admin('/enquiries', { body: { name: 'Later', phone: '9100000007', follow_up_on: plus(today(), 2) } })).status, 201);
  const f = (await s.admin('/home')).data.follow_ups;
  assert.deepEqual(f.map((e) => e.name), ['Meena']);
  const m = await add('9100000006', { enquiry_id: f[0].id });
  const e = (await s.admin('/enquiries')).data.find((x) => x.name === 'Meena');
  assert.deepEqual([e.status, e.member_id], ['joined', m.id]);
});

test('bad input is refused with a clear message', async () => {
  assert.equal((await s.admin('/members', { body: { name: '', phone: '9100000010' } })).status, 400);
  assert.equal((await s.admin('/members', { body: { name: 'X', phone: '123' } })).status, 400);
  assert.equal((await s.admin('/members', { body: { name: 'X', phone: '9100000005' } })).status, 409);
  assert.equal((await s.admin('/members', { body: { name: 'X', phone: '9100000011', plan_id: 1, start_date: '2026-02-31' } })).status, 400);
  assert.equal((await fetch(s.base + '/api/admin/login', { method: 'POST', body: 'password=x' })).status, 400);
  for (const body of [{ length: 0, unit: 'day' }, { length: 2, unit: 'week' }, { length: 1.5, unit: 'month' }])
    assert.equal((await s.admin('/plans', { body: { name: 'X', price: 1, ...body } })).status, 400);
});

test('changing the owner password replaces the starting one', async () => {
  const next = 'a-much-better-password';
  assert.equal((await s.admin('/settings/password', { body: { current: 'nope', next } })).status, 400);
  assert.equal((await s.admin('/settings/password', { body: { current: s.admin.password, next } })).status, 200);
  assert.equal((await s.call('/api/admin/login', { body: { phone: s.admin.phone, password: s.admin.password } })).status, 401);
  assert.equal((await s.call('/api/admin/login', { body: { phone: s.admin.phone, password: next } })).status, 200);
});
