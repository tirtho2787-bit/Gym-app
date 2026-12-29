// Made-up gyms and members for demos. `call(path, body, method, headers)` talks to the API and keeps the sign-in cookie.
// `picture(name)` returns a demo logo, or null. `daysAgo` runs the reminder job on a past day, where that is possible.
const day = (n) => new Date(Date.now() + 330 * 60000 + n * 86400000).toISOString().slice(0, 10);

const GYMS = [
  { name: 'Demo Fitness', owner: 'Rana Paul', phone: '9000000001', logo: 'demo-fitness', upi: 'demo-gym@example',
    rules: 'Carry a clean towel and separate gym shoes.\nPut plates and dumbbells back after your set.\nKeep each machine free after 3 sets when others are waiting.\nFees once paid are not refunded.',
    plans: [['Monthly', 1, 'month', 1000], ['Quarterly', 3, 'month', 2700], ['Half-yearly', 6, 'month', 5000], ['Yearly', 12, 'month', 9000]],
    people: [ // name, plan, started, paid
      ['Arjun Das', 0, -26, 1000], ['Priya Sen', 1, -40, 1500], ['Rahul Khan', 0, -33, 1000], ['Sneha Roy', 3, -120, 9000],
      ['Imran Ali', 0, -29, 1000], ['Kavita Nair', 2, -10, 2000], ['Dev Patel', 0, -12, 0], ['Anita Joshi', 1, -87, 2700],
      ['Vikram Singh', 3, -20, 9000], ['Farah Sheikh', 0, -50, 1000], ['Suresh Kumar', 1, -5, 2700], ['Neha Gupta', 0, -2, 1000]],
    enquiries: [['Rohit Mehta', 1, 2500, 'Asked about morning batch', 0], ['Pooja Shah', 0, 1000, 'Wants a trial day first', -1], ['Aman Verma', 3, 8500, 'Comparing with another gym', 3]] },
  { name: 'Iron Yard', owner: 'Mita Bose', phone: '9000000002', logo: 'iron-yard', upi: 'iron-yard@example', block: true,
    rules: 'No entry without a running plan.\nChalk is allowed only at the lifting platforms.\nTrainers finish at 9 pm.',
    plans: [['Trial', 7, 'day', 299], ['45-day starter', 45, 'day', 2200], ['Strength, 4 months', 4, 'month', 6400]],
    people: [['Tanvi Rao', 0, -3, 299], ['Joy Dutta', 1, -30, 2200], ['Karan Gill', 2, -90, 4000], ['Meher Iqbal', 2, -10, 6400]],
    enquiries: [['Nikhil Jain', 0, 299, 'Coming on Saturday', 1]] },
];

const exercises = (list) => list.map(([ex, sets, reps]) => (ex.includes(' ') ? { name: ex, sets, reps } : { ex, sets, reps }));
const WORKOUTS = [
  { name: 'Beginner, full body', days: [
    { name: 'Day A', items: exercises([['Treadmill walk', 1, '10 min'], ['squat', 3, '10'], ['pushup', 3, '8-12'], ['row', 3, '10'], ['crunch', 3, '15']]) },
    { name: 'Day B', items: exercises([['Treadmill walk', 1, '10 min'], ['lunge', 3, '10'], ['press', 3, '8'], ['curl', 3, '12'], ['crunch', 3, '15']]) }] },
  { name: 'Push, pull, legs', days: [
    { name: 'Push', items: exercises([['bench', 4, '8'], ['press', 3, '8-10'], ['raise', 3, '12'], ['triceps', 3, '12']]) },
    { name: 'Pull', items: exercises([['deadlift', 3, '5'], ['pullup', 3, '6-8'], ['row', 3, '10'], ['curl', 3, '12']]) },
    { name: 'Legs', items: exercises([['squat', 4, '8'], ['lunge', 3, '10'], ['crunch', 3, '15']]) }] },
];

/** Returns the made-up members of the first gym, with their PINs, and each gym's owner sign-in. */
export async function fillDemo(call, { platformPassword, picture = async () => null, daysAgo } = {}) {
  const owners = [], made = [];
  const json = { 'Content-Type': 'application/json' };
  for (const [g, gym] of GYMS.entries()) {
    if (platformPassword) await call('/platform/login', { password: platformPassword });
    const { password } = await call('/platform/gyms', { name: gym.name, owner_name: gym.owner, phone: gym.phone });
    owners.push({ name: gym.name, phone: gym.phone, password });
    await call('/admin/login', { phone: gym.phone, password });
    const ids = [];
    for (const [name, length, unit, price] of gym.plans) await call('/admin/plans', { name, length, unit, price });
    const saved = await call('/admin/plans', undefined, 'GET');
    for (const [name] of gym.plans) ids.push(saved.find((p) => p.name === name).id);
    await call('/admin/settings', { name: gym.name, rules: gym.rules, upi_id: gym.upi, upi_name: gym.name, whatsapp_after_days: 3, block_expired: !!gym.block }, 'PATCH');
    const workouts = [];
    for (const w of WORKOUTS) workouts.push((await call('/admin/workouts', w)).id);
    const logo = await picture(gym.logo);
    if (logo) await call('/admin/settings/logo', logo, 'PUT', { 'Content-Type': 'image/png' });
    for (const [i, [name, plan, start, paid]] of gym.people.entries()) {
      const phone = '90000000' + String(g * 20 + i + 10);
      const data = await call('/admin/members', { name, phone, plan_id: ids[plan], start_date: day(start), paid, method: i % 2 ? 'upi' : 'cash' });
      if (g === 0) made.push({ name, phone, ...data });
      if (i % 3) await call(`/admin/members/${data.id}/workout`, { workout_id: workouts[i % 2] }, 'PUT');
      if (i % 2 === 0) await call(`/admin/members/${data.id}/checkin`, {});
    }
    for (const [i, [name, plan, quoted, notes, f]] of gym.enquiries.entries())
      await call('/admin/enquiries', { name, phone: `90000000${80 + g * 10 + i}`, plan_id: ids[plan], quoted, notes, follow_up_on: day(f) });
  }
  if (daysAgo) await daysAgo(4);
  for (const o of owners) { await call('/admin/login', { phone: o.phone, password: o.password }); await call('/admin/reminders/run', {}); }
  const { token } = await call('/login', { phone: made[1].phone, pin: made[1].pin });
  await call('/me/payments', { purpose: 'dues', amount: 1200, utr: '412345678901' }, 'POST', { ...json, Authorization: `Bearer ${token}` });
  return { owners, made };
}
