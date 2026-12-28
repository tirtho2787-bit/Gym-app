// Made-up members for demos. `call(path, body, method, headers)` talks to the API; `daysAgo` runs the reminder job on a past day, where that is possible.
export async function fillDemo(call, daysAgo) {
  const day = (n) => new Date(Date.now() + 330 * 60000 + n * 86400000).toISOString().slice(0, 10);
  await call('/admin/settings', { gym_name: 'Demo Fitness', upi_id: 'demo-gym@example', upi_name: 'Demo Fitness', whatsapp_after_days: 3 }, 'PATCH');
  const people = [ // name, plan, started, paid
    ['Arjun Das', 1, -26, 1000], ['Priya Sen', 2, -40, 1500], ['Rahul Khan', 1, -33, 1000], ['Sneha Roy', 4, -120, 9000],
    ['Imran Ali', 1, -29, 1000], ['Kavita Nair', 3, -10, 2000], ['Dev Patel', 1, -12, 0], ['Anita Joshi', 2, -87, 2700],
    ['Vikram Singh', 4, -20, 9000], ['Farah Sheikh', 1, -50, 1000], ['Suresh Kumar', 2, -5, 2700], ['Neha Gupta', 1, -2, 1000],
  ];
  const made = [];
  for (const [i, [name, plan_id, start, paid]] of people.entries()) {
    const phone = '90000000' + String(i + 10);
    const data = await call('/admin/members', { name, phone, plan_id, start_date: day(start), paid, method: i % 2 ? 'upi' : 'cash' });
    made.push({ name, phone, ...data });
    if (i % 2 === 0) await call(`/admin/members/${data.id}/checkin`, {});
  }
  for (const [name, phone, plan_id, quoted, notes, f] of [
    ['Rohit Mehta', '9000000050', 2, 2500, 'Asked about morning batch', 0], ['Pooja Shah', '9000000051', 1, 1000, 'Wants a trial day first', -1],
    ['Aman Verma', '9000000052', 4, 8500, 'Comparing with another gym', 3]]) await call('/admin/enquiries', { name, phone, plan_id, quoted, notes, follow_up_on: day(f) });
  if (daysAgo) await daysAgo(4);
  await call('/admin/reminders/run', {});
  const { token } = await call('/login', { phone: made[1].phone, pin: made[1].pin });
  await call('/me/payments', { purpose: 'dues', amount: 1200, utr: '412345678901' }, 'POST', { Authorization: `Bearer ${token}` });
  return made;
}
