import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { start } from './server.mjs';
import EXERCISES from '../public/exercises.js';
let s, a, b;
before(async () => { s = await start(8815); a = s.admin; b = await s.newGym('Other Gym', '9800000002'); });
after(() => s.stop());
const plan = { name: 'Strength', days: [{ name: 'Push', items: [{ ex: 'bench', sets: 4, reps: '8' }, { name: 'Treadmill', sets: 1, reps: '10 min' }] }] };

test('a member sees the workout they were given, and nothing after it is deleted', async () => {
  const m = (await a('/members', { body: { name: 'Asha', phone: '9300000001' } })).data, me = await s.member('9300000001', m.pin);
  assert.equal((await me()).data.workout, null);
  const { id } = (await a('/workouts', { body: plan })).data;
  assert.equal((await a(`/members/${m.id}/workout`, { method: 'PUT', body: { workout_id: id } })).status, 200);
  assert.deepEqual((await me()).data.workout.days[0].items, [{ ex: 'bench', sets: 4, reps: '8', name: 'Bench press' }, { name: 'Treadmill', sets: 1, reps: '10 min' }]);
  assert.equal((await a('/workouts')).data[0].members, 1);
  assert.equal((await a('/members/' + m.id)).data.workout.name, 'Strength');
  await a('/workouts/' + id, { method: 'PATCH', body: { ...plan, name: 'Stronger' } });
  assert.equal((await me()).data.workout.name, 'Stronger');
  assert.equal((await a('/workouts/' + id, { method: 'DELETE' })).status, 200);
  assert.equal((await me()).data.workout, null);
});
test("one gym cannot see, change or hand out another gym's workout", async () => {
  const { id } = (await a('/workouts', { body: plan })).data;
  const mine = (await a('/members', { body: { name: 'Bela', phone: '9300000002' } })).data, theirs = (await b('/members', { body: { name: 'Chitra', phone: '9300000003' } })).data;
  await a(`/members/${mine.id}/workout`, { method: 'PUT', body: { workout_id: id } });
  assert.deepEqual((await b('/workouts')).data, []);
  assert.equal((await b('/workouts/' + id, { method: 'PATCH', body: plan })).status, 404);
  assert.equal((await b('/workouts/' + id, { method: 'DELETE' })).status, 404);
  assert.equal((await b(`/members/${theirs.id}/workout`, { method: 'PUT', body: { workout_id: id } })).status, 400);
  assert.equal((await b(`/members/${mine.id}/workout`, { method: 'PUT', body: { workout_id: null } })).status, 404);
  assert.equal((await a('/members/' + mine.id)).data.workout.id, id);
  assert.equal((await s.call('/api/admin/workouts')).status, 401);
});
test('a workout that makes no sense is refused', async () => {
  const day = (items) => ({ name: 'X', days: [{ name: 'A', items }] });
  for (const body of [{ ...plan, name: '' }, { ...plan, days: [] }, { ...plan, days: 'x' }, { ...plan, days: [null] }, day([]), day([{ ex: 'nope', sets: 3, reps: '8' }]), day([{ ex: 'toString', sets: 3, reps: '8' }]),
    day([{ ex: 'bench', sets: 0, reps: '8' }]), day([{ ex: 'bench', sets: 3, reps: '' }]), { ...plan, days: Array(8).fill(plan.days[0]) }, day(Array(16).fill({ ex: 'bench', sets: 3, reps: '8' }))])
    assert.equal((await a('/workouts', { body })).status, 400, JSON.stringify(body).slice(0, 80));
});
test('every exercise has a picture in the panel', () => {
  for (const e of EXERCISES) assert.ok(readFileSync(new URL('../public' + e.pic, import.meta.url)).length > 500, e.id);
});
