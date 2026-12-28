// Adds two made-up gyms to an EMPTY server for a demo: npm run seed
// Reads the passwords from .dev.vars and writes the demo sign-ins to demo-logins.txt, which is never committed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fillDemo } from './demo-data.mjs';
const here = (f) => new URL(f, import.meta.url);
const base = (process.env.GYM_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const vars = existsSync(here('../.dev.vars')) ? readFileSync(here('../.dev.vars'), 'utf8') : '';
const platformPassword = process.env.PLATFORM_PASSWORD ?? vars.match(/^PLATFORM_PASSWORD=(.*)$/m)?.[1].trim();
let cookie = '';
async function call(path, body, method = body ? 'POST' : 'GET', headers = {}) {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body instanceof Uint8Array ? body : body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(`${path}: ${data.error}`);
  if (/^\/(platform|admin)\/login$/.test(path)) cookie = r.headers.get('set-cookie').split(';')[0];
  return data;
}
await call('/platform/login', { password: platformPassword });
if ((await call('/platform/gyms')).length) { console.error('This server already has gyms. Nothing was added.'); process.exit(1); }
// Only a local server can pretend it is an earlier day.
const daysAgo = /\/\/(localhost|127\.0\.0\.1)[:/]/.test(base + '/') ? (n) => fetch(`${base}/cdn-cgi/handler/scheduled?cron=30+3+*+*+*&time=${Date.now() - n * 86400000}`) : undefined;
const { owners, made } = await fillDemo(call, { platformPassword, daysAgo, picture: async (n) => new Uint8Array(readFileSync(here(`demo-logos/${n}.png`))) });
const out = ['Made-up demo sign-ins', '', `Owner panel: ${base}`, ...owners.map((o) => `  ${o.name}: mobile ${o.phone}, password ${o.password}`),
  '', `Seller page: ${base}/#platform`, '  password: PLATFORM_PASSWORD in server/.dev.vars', '', 'Member app (Demo Fitness)', ...made.map((m) => `  ${m.name}: mobile ${m.phone}, PIN ${m.pin}`), ''].join('\n');
writeFileSync(here('../demo-logins.txt'), out);
console.log('Demo gyms added. Sign-ins are in server/demo-logins.txt');
