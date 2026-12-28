// Every gym is a separate customer. These tests act as one gym's owner and try to reach another gym.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './server.mjs';
let s, a, b;
before(async () => { s = await start(8814); a = s.admin; b = await s.newGym('Other Gym', '9800000002'); });
after(() => s.stop());
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const picture = (body, type = 'image/png') => ({ method: 'PUT', body, headers: { 'Content-Type': type } });

test("an owner cannot see or change anything of another gym's", async () => {
  const m = (await a('/members', { body: { name: 'Asha', phone: '9300000001', plan_id: 1, paid: 400, method: 'cash' } })).data;
  await a(`/members/${m.id}/photo`, picture(PNG));
  const me = await s.member('9300000001', m.pin);
  await me('/payments', { body: { purpose: 'dues', amount: 600, utr: '555500001111' } });
  await a('/enquiries', { body: { name: 'Secret lead', phone: '9300000009' } });
  const before = (await a('/members/' + m.id)).data;
  const [paid, claim] = [before.payments.find((p) => p.status === 'confirmed').id, before.payments.find((p) => p.status === 'pending').id];
  const enquiry = (await a('/enquiries')).data[0].id;

  const plan = { name: 'Hacked', length: 1, unit: 'day', price: 0 };
  for (const [path, o] of [
    [`/members/${m.id}`], [`/members/${m.id}/photo`], [`/members/${m.id}`, { method: 'PATCH', body: { name: 'Hacked' } }],
    [`/members/${m.id}/pin`, { method: 'POST' }], [`/members/${m.id}/subscriptions`, { body: { plan_id: 5 } }],
    [`/members/${m.id}/payments`, { body: { amount: 1, method: 'cash' } }], [`/members/${m.id}/checkin`, { method: 'POST' }],
    [`/members/${m.id}/whatsapp`, { method: 'POST' }], [`/members/${m.id}/photo`, picture(PNG)],
    [`/subscriptions/${before.sub_id}/cancel`, { method: 'POST' }], [`/payments/${claim}/confirm`, { method: 'POST' }],
    [`/payments/${claim}/reject`, { method: 'POST' }], [`/payments/${paid}/void`, { method: 'POST' }],
    ['/plans/1', { method: 'PATCH', body: plan }], [`/enquiries/${enquiry}`, { method: 'PATCH', body: { name: 'Hacked', phone: '9300000009', status: 'lost' } }],
  ]) {
    const r = await b(path, o);
    assert.ok([404, 409].includes(r.status), `${path} gave ${r.status}`);
  }
  // Using the other gym's plan or enquiry through your own member does not work either.
  assert.equal((await b('/members', { body: { name: 'X', phone: '9300000002', plan_id: 1 } })).status, 400);
  await b('/members', { body: { name: 'X', phone: '9300000003', enquiry_id: enquiry } });
  assert.deepEqual((await a('/members/' + m.id)).data, before);
  assert.equal((await a('/enquiries')).data[0].status, 'open');
  for (const path of ['/home', '/members', '/payments', '/enquiries', '/plans', '/settings']) {
    const text = JSON.stringify((await b(path)).data);
    for (const x of ['Asha', '9300000001', 'Secret lead', '555500001111', 'Test Gym']) assert.ok(!text.includes(x), `${path} shows ${x}`);
  }
});

test('the same person can join two gyms, and the PIN decides which one opens', async () => {
  const body = { name: 'Both', phone: '9300000010', plan_id: 1 };
  const x = (await a('/members', { body })).data, y = (await b('/members', { body: { ...body, plan_id: 5 } })).data;
  const mx = (await (await s.member('9300000010', x.pin))()).data, my = (await (await s.member('9300000010', y.pin))()).data;
  assert.deepEqual([mx.gym.name, my.gym.name], ['Test Gym', 'Other Gym']);
  assert.ok(my.plans.every((p) => p.id >= 5), 'only their own gym\'s plans');
  // The other gym's plan and door poster are refused.
  const me = await s.member('9300000010', y.pin);
  assert.equal((await me('/payments', { body: { purpose: 'renewal', plan_id: 1, amount: 1000, utr: '555500002222' } })).status, 400);
  assert.equal((await me('/checkin', { body: { code: 'GYMDOOR:' + (await a('/settings')).data.door_code } })).status, 400);
});

test('resetting a PIN at one gym gives no extra guesses at another', async () => {
  const body = { name: 'Target', phone: '9300000011' };
  const x = (await a('/members', { body })).data, y = (await b('/members', { body })).data;
  const wrong = [...Array(20).keys()].map((i) => String(i).padStart(6, '0')).filter((p) => p !== x.pin && p !== y.pin);
  for (let i = 0; i < 9; i++) await s.call('/api/login', { body: { phone: body.phone, pin: wrong[i] } });
  const { pin } = (await b(`/members/${y.id}/pin`, { method: 'POST' })).data;
  assert.equal((await s.call('/api/login', { body: { phone: body.phone, pin } })).status, 200);
  assert.equal((await s.call('/api/login', { body: { phone: body.phone, pin: x.pin } })).status, 401, 'the first gym stays locked');
});

test('receipt numbers start at 1 in each gym', async () => {
  const c = await s.newGym('Third Gym', '9800000003');
  const plan = (await c('/plans')).data.find((p) => p.name === 'Monthly').id;
  const m = (await c('/members', { body: { name: 'First', phone: '9300000020', plan_id: plan, paid: 1000, method: 'cash' } })).data;
  assert.equal((await c('/members/' + m.id)).data.payments[0].receipt_no, 1);
});

test('gym rules, logo and the no-plan-no-entry switch reach the member app', async () => {
  const now = (await b('/settings')).data;
  assert.equal((await b('/settings', { method: 'PATCH', body: { ...now, rules: 'Carry a towel.', block_expired: true } })).status, 200);
  for (const bad of [new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'), new Uint8Array(500_001).fill(0x89)])
    assert.equal((await b('/settings/logo', picture(bad))).status, 400);
  const { logo } = (await b('/settings/logo', picture(PNG))).data;
  const m = (await b('/members', { body: { name: 'New', phone: '9300000030' } })).data;
  const me = await s.member('9300000030', m.pin);
  const { gym } = (await me()).data;
  assert.deepEqual([gym.rules, gym.logo], ['Carry a towel.', logo]);
  const file = await fetch(s.base + logo);
  assert.deepEqual([file.status, file.headers.get('content-type')], [200, 'image/png']);
  assert.equal((await me('/checkin', { body: { code: 'GYMDOOR:' + now.door_code } })).status, 403);
  assert.ok(!('door_code' in gym) && !('password_hash' in gym));
});

test('roles never cross, and turning a gym off locks out its owner and members', async () => {
  for (const path of ['/gyms']) {
    assert.equal((await s.call('/api/platform' + path)).status, 401);
    assert.equal((await s.call('/api/platform' + path, { headers: { Cookie: a.cookie } })).status, 401);
  }
  assert.equal((await s.platform('/gyms', { headers: {} })).status, 200);
  assert.equal((await s.call('/api/admin/home', { headers: { Cookie: s.platform.cookie } })).status, 401);
  assert.ok(!JSON.stringify((await s.platform('/gyms')).data).includes('password'));

  const g = await s.newGym('Closing Gym', '9800000004');
  const m = (await g('/members', { body: { name: 'Last', phone: '9300000040' } })).data;
  const me = await s.member('9300000040', m.pin);
  await s.platform('/gyms/' + g.id, { method: 'PATCH', body: { active: false } });
  assert.equal((await g('/home')).status, 401);
  assert.equal((await me()).status, 401);
  assert.equal((await s.call('/api/admin/login', { body: { phone: g.phone, password: g.password } })).status, 403);
  assert.equal((await s.call('/api/login', { body: { phone: '9300000040', pin: m.pin } })).status, 401);
});

test('an owner is blocked after repeated wrong passwords', async () => {
  const g = await s.newGym('Guess Gym', '9800000005');
  for (let i = 0; i < 8; i++) assert.equal((await s.call('/api/admin/login', { body: { phone: g.phone, password: 'wrong' } })).status, 401);
  assert.equal((await s.call('/api/admin/login', { body: { phone: g.phone, password: g.password } })).status, 429);
});
