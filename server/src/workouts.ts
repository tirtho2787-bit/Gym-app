import { Hono } from 'hono';
import EXERCISES from './exercises.json';
import { body, fail, idParam, int, text, type Env } from './util';

/** `ex` is an exercise from the library, with its 3D animation. `name` is one the gym typed, such as a treadmill run. */
type Item = { ex?: string; name?: string; sets: number; reps: string };
type Day = { name: string; items: Item[] };
type Row = { id: number; name: string; days: string };

const list = (v: unknown, label: string, max: number): Record<string, unknown>[] => {
  if (!Array.isArray(v) || !v.length || v.some((x) => !x || typeof x !== 'object')) return fail(400, `Add at least one ${label}.`);
  return v.length > max ? fail(400, `Use at most ${max} ${label}s.`) : v;
};
function readWorkout(b: Record<string, unknown>): [string, string] {
  const name = text(b.name, 'Workout name', { max: 40 });
  const days: Day[] = list(b.days, 'day', 7).map((d) => ({
    name: text(d.name, 'Day name', { max: 30 }),
    items: list(d.items, 'exercise', 15).map((i) => {
      const what = i.ex ? { ex: Object.hasOwn(EXERCISES, String(i.ex)) ? String(i.ex) : fail(400, 'Choose an exercise from the list.') } : { name: text(i.name, 'Exercise name', { max: 40 }) };
      return { ...what, sets: int(i.sets, 'Sets', 1, 10), reps: text(i.reps, 'Reps', { max: 12 }) };
    }),
  }));
  return [name, JSON.stringify(days)];
}
const names = EXERCISES as Record<string, string>;
/** What the panel and app get. Library exercises carry their name too, so an older app can still list a newer exercise. */
const shown = (w: Row) => ({ id: w.id, name: w.name, days: (JSON.parse(w.days) as Day[]).map((d) => ({ ...d, items: d.items.map((i) => ({ ...i, name: i.name ?? names[i.ex!] })) })) });

export const memberWorkout = async (db: D1Database, memberId: number) => {
  const w = await db.prepare('SELECT w.id, w.name, w.days FROM members m JOIN workouts w ON w.id = m.workout_id AND w.gym_id = m.gym_id WHERE m.id = ?').bind(memberId).first<Row>();
  return w && shown(w);
};

/** Mounted under the owner's API, so the sign-in check has already run. */
export const workouts = new Hono<Env>();
workouts.get('/workouts', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT w.*, (SELECT COUNT(*) FROM members m WHERE m.workout_id = w.id AND m.active = 1) AS members FROM workouts w WHERE w.gym_id = ? ORDER BY w.name COLLATE NOCASE')
    .bind(c.get('gym').id).all<Row & { members: number }>();
  return c.json(results.map((w) => ({ ...shown(w), members: w.members })));
});
workouts.post('/workouts', async (c) => {
  const r = await c.env.DB.prepare('INSERT INTO workouts (gym_id, name, days) VALUES (?, ?, ?) RETURNING id').bind(c.get('gym').id, ...readWorkout(await body(c))).first<{ id: number }>();
  return c.json(r, 201);
});
workouts.patch('/workouts/:id', async (c) => {
  const r = await c.env.DB.prepare('UPDATE workouts SET name = ?, days = ? WHERE id = ? AND gym_id = ?').bind(...readWorkout(await body(c)), idParam(c.req.param('id')), c.get('gym').id).run();
  if (!r.meta.changes) fail(404, 'Workout not found.');
  return c.json({ ok: true });
});
workouts.delete('/workouts/:id', async (c) => {
  const id = idParam(c.req.param('id')), gym = c.get('gym').id;
  const [, gone] = await c.env.DB.batch([
    c.env.DB.prepare('UPDATE members SET workout_id = NULL WHERE workout_id = ? AND gym_id = ?').bind(id, gym),
    c.env.DB.prepare('DELETE FROM workouts WHERE id = ? AND gym_id = ?').bind(id, gym),
  ]);
  if (!gone.meta.changes) fail(404, 'Workout not found.');
  return c.json({ ok: true });
});
workouts.put('/members/:id/workout', async (c) => {
  const db = c.env.DB, gym = c.get('gym').id, id = idParam(c.req.param('id'));
  const { workout_id } = await body(c);
  const workout = workout_id == null || workout_id === '' ? null : int(workout_id, 'Workout', 1, 1e9);
  if (workout && !(await db.prepare('SELECT 1 FROM workouts WHERE id = ? AND gym_id = ?').bind(workout, gym).first())) fail(400, 'Choose a workout from the list.');
  const r = await db.prepare('UPDATE members SET workout_id = ? WHERE id = ? AND gym_id = ?').bind(workout, id, gym).run();
  if (!r.meta.changes) fail(404, 'Member not found.');
  return c.json({ ok: true });
});
