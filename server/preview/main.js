// Runs the real Worker code in the browser on an in-memory SQLite database.
import initSqlJs from 'sql.js/dist/sql-asm.js';
import { h, render } from '/vendor/preact.js';
import worker from '../src/index.ts';
import demoLogo from '../scripts/demo-logos/demo-fitness.png';
import yardLogo from '../scripts/demo-logos/iron-yard.png';
import tables from '../migrations/0001_init.sql';
import workouts from '../migrations/0002_workouts.sql';
import { fillDemo } from '../scripts/demo-data.mjs';

const SQL = await initSqlJs();
const sql = new SQL.Database();
sql.run(tables + workouts);

class Statement { // the parts of the D1 API the Worker uses
  constructor(text, args = []) { this.text = text; this.args = args; }
  bind(...args) { return new Statement(this.text, args); }
  exec() {
    const st = sql.prepare(this.text);
    try {
      st.bind(this.args.map((x) => x ?? null));
      const results = [];
      while (st.step()) results.push(st.getAsObject());
      return { results, meta: { changes: sql.getRowsModified() } };
    } finally { st.free(); }
  }
  async all() { return this.exec(); }
  async run() { return this.exec(); }
  async first() { return this.exec().results[0] ?? null; }
}
const DB = {
  prepare: (t) => new Statement(t),
  async batch(list) {
    sql.run('BEGIN');
    try { const r = list.map((s) => s.exec()); sql.run('COMMIT'); return r; } catch (e) { sql.run('ROLLBACK'); throw e; }
  },
};
const files = new Map();
const FILES = { // the parts of the R2 API the Worker uses
  get: async (k) => files.get(k) ?? null, delete: async (k) => { files.delete(k); },
  put: async (k, body, o) => { files.set(k, { body, ...o }); },
};
let current = ''; // which demo gym's owner is signed in
const env = { get PREVIEW_OWNER() { return current; }, DB, FILES, PLATFORM_PASSWORD: 'demo', AUTH_SECRET: 'preview-only-not-a-secret' };
const ask = (path, init) => worker.fetch(new Request('https://preview.invalid' + path, init), env, { waitUntil() {}, passThroughOnException() {} });

await fillDemo(async (path, body, method = body ? 'POST' : 'GET', headers = {}) => {
  if (path === '/admin/login') { current = body.phone; return {}; }
  const r = await ask('/api' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body instanceof Uint8Array ? body : body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(path + ': ' + data.error);
  return data;
}, { picture: async (n) => (n === 'iron-yard' ? yardLogo : demoLogo), daysAgo: (n) => worker.scheduled({ scheduledTime: Date.now() - n * 86400000 }, env) });
current = '9000000001';

const realFetch = window.fetch.bind(window);
window.fetch = async (u, init) => {
  if (typeof u !== 'string' || !u.startsWith('/api/')) return realFetch(u, init);
  if (u !== '/api/admin/login') return ask(u, init);
  const { phone, password } = JSON.parse(init.body), owner = phone.replace(/\D/g, '').slice(-10);
  const known = password === 'demo' && ['9000000001', '9000000002'].includes(owner);
  const r = known ? new Response('{"ok":true}') : await ask(u, init);
  if (r.ok) { current = owner; showWho(); }
  return r;
};
// Pictures come from the in-memory store too.
const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v) {
  if (!/^\/(logo|api)\//.test(v)) return src.set.call(this, v);
  ask(v).then((r) => r.blob()).then((b) => { const f = new FileReader(); f.onload = () => src.set.call(this, f.result); f.readAsDataURL(b); });
} });
window.print = () => { document.querySelector('#note p').textContent = 'Printing works in the real panel, but not in this preview.'; };

document.addEventListener('click', async (e) => {
  const a = e.target.closest?.('a[href^="/r/"]');
  if (!a) return;
  e.preventDefault();
  const page = await (await ask(a.getAttribute('href'))).text();
  const d = document.createElement('dialog');
  const box = d.appendChild(document.createElement('div'));
  box.attachShadow({ mode: 'open' }).innerHTML = page.replace('body{', ':host{display:block;').replace('<img src=', '<img data-src=');
  for (const i of box.shadowRoot.querySelectorAll('img')) i.src = i.dataset.src;
  const b = d.appendChild(document.createElement('button'));
  b.textContent = 'Close receipt'; b.className = 'btn soft'; b.style.cssText = 'width:calc(100% - 32px);margin:0 16px 20px';
  b.onclick = () => d.close(); d.onclose = () => d.remove();
  document.body.append(d); d.showModal();
});
document.getElementById('app').textContent = '';
const { App } = await import('../public/app.js');

// Switch between the two demo gyms and the seller, each with its own data.
function showWho() {
  for (const b of document.querySelectorAll('#note button')) b.setAttribute('aria-pressed', String(location.hash === '#platform' ? !b.dataset.gym : b.dataset.gym === current));
}
document.getElementById('note').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.gym) current = b.dataset.gym;
  const root = document.getElementById('app');
  render(null, root);
  location.hash = b.dataset.gym ? '#today' : '#platform';
  render(h(App), root);
  scrollTo(0, 0);
  showWho();
});
addEventListener('hashchange', showWho);
showWho();
