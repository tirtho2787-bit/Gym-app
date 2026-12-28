// Starts the real Worker with a fresh local D1 database for one test file.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
export const PASSWORD = 'owner-test-password';

export async function start(port) {
  const dir = mkdtempSync(join(tmpdir(), 'gym-'));
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
  execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'gym', '--local', '--persist-to', dir], { cwd: root, env, stdio: 'pipe' });
  const child = spawn(process.execPath, [wrangler, 'dev', '--port', String(port), '--inspector-port', String(port + 1000), '--persist-to', dir,
    '--var', `ADMIN_PASSWORD:${PASSWORD}`, '--var', 'AUTH_SECRET:test-secret-test-secret'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(base + '/api/gym').then((r) => r.ok, () => false)) break;
    if (i > 120 || child.exitCode !== null) throw new Error('Server did not start:\n' + log);
    await new Promise((r) => setTimeout(r, 250));
  }
  const call = async (path, { method, body, headers = {} } = {}) => {
    const r = await fetch(base + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { ...(body || method ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
    const t = await r.text();
    let data = t;
    try { data = JSON.parse(t); } catch {}
    return { status: r.status, data, headers: r.headers };
  };
  const login = await call('/api/admin/login', { body: { password: PASSWORD } });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const admin = (path, o = {}) => call('/api/admin' + path, { ...o, headers: { Cookie: cookie } });
  const member = async (phone, pin) => {
    const { data } = await call('/api/login', { body: { phone, pin } });
    const f = (path = '', o = {}) => call('/api/me' + path, { ...o, headers: { Authorization: `Bearer ${data.token}` } });
    f.token = data.token;
    return f;
  };
  // Runs the daily job as if it were 9 am on the given day.
  const cron = (day) => fetch(`${base}/cdn-cgi/handler/scheduled?cron=30+3+*+*+*&time=${Date.parse(day + 'T03:30:00Z')}`).then((r) => { if (!r.ok) throw new Error('cron ' + r.status); });
  const stop = async () => {
    const gone = new Promise((r) => child.once('exit', r));
    child.kill('SIGINT');
    await gone;
    rmSync(dir, { recursive: true, force: true });
  };
  return { base, call, admin, member, cron, stop };
}
export const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const plus = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
