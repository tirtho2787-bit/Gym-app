// Starts the real Worker with a fresh local D1 database for one test file.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
export const PASSWORD = 'platform-test-password';

export async function start(port) {
  const dir = mkdtempSync(join(tmpdir(), 'gym-'));
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
  execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'gym-app', '--local', '--persist-to', dir], { cwd: root, env, stdio: 'pipe' });
  const child = spawn(process.execPath, [wrangler, 'dev', '--port', String(port), '--inspector-port', String(port + 1000), '--persist-to', dir,
    '--var', `PLATFORM_PASSWORD:${PASSWORD}`, '--var', 'AUTH_SECRET:test-secret-test-secret', '--var', 'ALLOW_HTTP:0'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(base + '/api/me').then((r) => r.status === 401, () => false)) break;
    if (i > 120 || child.exitCode !== null) throw new Error('Server did not start:\n' + log);
    await new Promise((r) => setTimeout(r, 250));
  }
  const call = async (path, { method, body, headers = {} } = {}) => {
    const r = await fetch(base + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { ...(body || method ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body instanceof Uint8Array ? body : body && JSON.stringify(body) });
    const t = await r.text();
    let data = t;
    try { data = JSON.parse(t); } catch {}
    return { status: r.status, data, headers: r.headers };
  };
  const signIn = async (area, body) => {
    const r = await call(`/api/${area}/login`, { body });
    if (r.status !== 200) throw new Error(area + ' login: ' + JSON.stringify(r.data));
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const f = (path, o = {}) => call(`/api/${area}${path}`, { ...o, headers: { Cookie: cookie, ...o.headers } });
    f.cookie = cookie;
    return f;
  };
  const platform = await signIn('platform', { password: PASSWORD });
  /** Adds a gym with four plans and returns its owner's API. */
  const newGym = async (name, phone) => {
    const { data } = await platform('/gyms', { body: { name, owner_name: 'Owner', phone } });
    const owner = await signIn('admin', { phone, password: data.password });
    for (const [name, length, unit, price] of [['Monthly', 1, 'month', 1000], ['Quarterly', 3, 'month', 2700], ['Ten days', 10, 'day', 500], ['Yearly', 12, 'month', 9000]])
      await owner('/plans', { body: { name, length, unit, price } });
    return Object.assign(owner, { id: data.id, password: data.password, phone });
  };
  const admin = await newGym('Test Gym', '9800000001'); // its plans have ids 1 to 4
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
    // On Windows, ending wrangler alone would leave its worker process running.
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGINT');
    await gone;
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  return { base, call, platform, newGym, signIn, admin, member, cron, stop };
}
export const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const plus = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
