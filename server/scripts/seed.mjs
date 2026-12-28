// Fills an EMPTY gym with made-up members for a demo.
// Use: GYM_URL=http://localhost:8787 ADMIN_PASSWORD=... npm run seed
import { fillDemo } from './demo-data.mjs';
const base = (process.env.GYM_URL ?? 'http://localhost:8787').replace(/\/$/, '');
let cookie = '';
async function call(path, body, method = body ? 'POST' : 'GET', headers = {}) {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(`${path}: ${data.error}`);
  if (path === '/admin/login') cookie = r.headers.get('set-cookie').split(';')[0];
  return data;
}
await call('/admin/login', { password: process.env.ADMIN_PASSWORD });
if ((await call('/admin/members')).length) { console.error('This gym already has members. Nothing was added.'); process.exit(1); }
const made = await fillDemo(call);
console.log('Member sign-ins for the app:');
for (const m of made.slice(0, 3)) console.log(`  ${m.name}: ${m.phone}  PIN ${m.pin}`);
