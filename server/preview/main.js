// Runs the real Worker code in the browser on an in-memory SQLite database.
import initSqlJs from 'sql.js/dist/sql-asm.js';
import worker from '../src/index.ts';
import { fail } from '../src/util.ts';
import migration from '../migrations/0001_init.sql';
import { fillDemo } from '../scripts/demo-data.mjs';

const SQL = await initSqlJs();
const sql = new SQL.Database();
sql.run(migration);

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
const FILES = { get: async () => null, delete: async () => {}, put: async () => fail(400, 'Pictures work in the real panel, but not in this preview.') };
let current = ''; // which demo gym's owner is signed in
const env = { get PREVIEW_OWNER() { return current; }, DB, FILES, PLATFORM_PASSWORD: 'demo', AUTH_SECRET: 'preview-only-not-a-secret' };
const ask = (path, init) => worker.fetch(new Request('https://preview.invalid' + path, init), env, { waitUntil() {}, passThroughOnException() {} });

await fillDemo(async (path, body, method = body ? 'POST' : 'GET', headers = {}) => {
  if (path === '/admin/login') { current = body.phone; return {}; }
  const r = await ask('/api' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(path + ': ' + data.error);
  return data;
}, { daysAgo: (n) => worker.scheduled({ scheduledTime: Date.now() - n * 86400000 }, env) });
current = '9000000001';

const realFetch = window.fetch.bind(window);
window.fetch = (u, init) => (typeof u === 'string' && u.startsWith('/api/') ? ask(u, init) : realFetch(u, init));
window.print = () => { document.getElementById('note').textContent = 'Printing works in the real panel, but not in this preview.'; };

document.addEventListener('click', async (e) => {
  const a = e.target.closest?.('a[href^="/r/"]');
  if (!a) return;
  e.preventDefault();
  const page = await (await ask(a.getAttribute('href'))).text();
  const d = document.createElement('dialog');
  const box = d.appendChild(document.createElement('div'));
  box.attachShadow({ mode: 'open' }).innerHTML = page.replace('body{', ':host{display:block;');
  const b = d.appendChild(document.createElement('button'));
  b.textContent = 'Close receipt'; b.style.cssText = 'width:100%;margin-top:12px';
  b.onclick = () => d.close(); d.onclose = () => d.remove();
  document.body.append(d); d.showModal();
});
document.getElementById('app').textContent = '';
await import('../public/app.js');
