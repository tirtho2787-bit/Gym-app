import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, today, plus } from './server.mjs';
let s;
before(async () => { s = await start(8811); });
after(() => s.stop());
const add = async (phone, extra = {}) => (await s.admin('/members', { body: { name: 'Asha', phone, ...extra } })).data;
const info = async (id) => (await s.admin('/members/' + id)).data;

test('part payment leaves dues, and overpaying is refused', async () => {
  const m = await add('9000000001', { plan_id: 1, paid: 400, method: 'cash' });
  assert.equal((await info(m.id)).due, 600);
  assert.equal((await s.admin(`/members/${m.id}/payments`, { body: { amount: 601, method: 'cash' } })).status, 400);
  assert.equal((await s.admin(`/members/${m.id}/payments`, { body: { amount: 600, method: 'cash' } })).status, 201);
  assert.equal((await info(m.id)).due, 0);
});

test('UPI dues: pending until the owner confirms, then a receipt reaches the member', async () => {
  const m = await add('9000000002', { plan_id: 1 });
  const me = await s.member('9000000002', m.pin);
  const pay = { purpose: 'dues', amount: 1000, utr: '111122223333' };
  assert.equal((await me('/payments', { body: { ...pay, utr: '123' } })).status, 400);
  assert.equal((await me('/payments', { body: { ...pay, amount: 1 } })).status, 409, 'member cannot choose the amount');
  assert.equal((await me('/payments', { body: pay })).status, 201);
  assert.equal((await me('/payments', { body: { ...pay, utr: '999922223333' } })).status, 409, 'one claim at a time');
  assert.equal((await info(m.id)).due, 1000);
  const id = (await s.admin('/payments')).data.pending.find((p) => p.member_id === m.id).id;
  const both = await Promise.all([s.admin(`/payments/${id}/confirm`, { method: 'POST' }), s.admin(`/payments/${id}/confirm`, { method: 'POST' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'a double tap confirms once');
  const mine = (await me()).data;
  assert.equal(mine.due, 0);
  assert.match(mine.notifications[0].title, /₹1,000 received/);
  const page = await s.call('/r/' + mine.payments[0].receipt_token);
  assert.equal(page.status, 200);
  assert.match(page.data, /111122223333/);
  assert.equal((await s.call('/r/' + '0'.repeat(32))).status, 404);
});

test('the same UTR cannot pay for two members, but a rejected one can be sent again', async () => {
  const a = await add('9000000003', { plan_id: 1 }), b = await add('9000000004', { plan_id: 1 });
  const ma = await s.member('9000000003', a.pin), mb = await s.member('9000000004', b.pin);
  const body = { purpose: 'dues', amount: 1000, utr: '444455556666' };
  assert.equal((await ma('/payments', { body })).status, 201);
  assert.equal((await mb('/payments', { body })).status, 409);
  const id = (await s.admin('/payments')).data.pending.find((p) => p.member_id === a.id).id;
  await s.admin(`/payments/${id}/reject`, { method: 'POST' });
  assert.equal((await ma()).data.notifications[0].kind, 'rejected');
  assert.equal((await mb('/payments', { body })).status, 201);
});

test('renewing early adds on after the current plan; renewing late starts on the payment day', async () => {
  const t = today();
  const early = await add('9000000005', { plan_id: 1, paid: 1000, method: 'cash' });
  const late = await add('9000000006', { plan_id: 1, paid: 1000, method: 'cash', start_date: plus(t, -90) });
  for (const [m, phone, utr] of [[early, '9000000005', '777700000001'], [late, '9000000006', '777700000002']]) {
    const before = await info(m.id);
    const me = await s.member(phone, m.pin);
    assert.equal((await me('/payments', { body: { purpose: 'renewal', plan_id: 2, amount: 2700, utr } })).status, 201);
    const id = (await s.admin('/payments')).data.pending.find((p) => p.member_id === m.id).id;
    assert.equal((await s.admin(`/payments/${id}/confirm`, { method: 'POST' })).status, 200);
    const now = await info(m.id);
    assert.equal(now.start_date, m === early ? plus(before.end_date, 1) : t);
    assert.equal(now.plan_name, 'Quarterly');
    assert.equal(now.due, 0);
  }
});

test('cancelling a payment brings the dues back, and receipt numbers never repeat', async () => {
  const m = await add('9000000007', { plan_id: 1, paid: 1000, method: 'card' });
  const p = (await info(m.id)).payments[0];
  await s.admin(`/payments/${p.id}/void`, { method: 'POST' });
  assert.equal((await info(m.id)).due, 1000);
  await s.admin(`/members/${m.id}/payments`, { body: { amount: 1000, method: 'cash' } });
  assert.ok((await info(m.id)).payments[0].receipt_no > p.receipt_no);
});

test('month lengths: a plan from the 31st ends on the last day of a short month', async () => {
  const m = await add('9000000008', { plan_id: 1, start_date: '2026-01-31' });
  assert.equal((await info(m.id)).end_date, '2026-02-28');
  const n = await add('9000000009', { plan_id: 4, start_date: '2026-01-01' });
  assert.equal((await info(n.id)).end_date, '2026-12-31');
});

test('a plan can be counted in days', async () => {
  const m = await add('9000000010', { plan_id: 3, start_date: '2026-01-25' });
  assert.equal((await info(m.id)).end_date, '2026-02-03');
});
