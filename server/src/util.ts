import { HTTPException } from 'hono/http-exception';

export type Env = {
  /** ALLOW_HTTP is only for trying the panel from a phone on the same Wi-Fi. Never set it online. */
  Bindings: { DB: D1Database; FILES: R2Bucket; ASSETS: Fetcher; PLATFORM_PASSWORD?: string; AUTH_SECRET?: string; ALLOW_HTTP?: string };
  Variables: { gym: Gym; memberId: number; tokenHash: string };
};
export type Gym = {
  id: number; name: string; owner_name: string; owner_phone: string; password_hash: string; active: number; logo_key: string | null; rules: string;
  upi_id: string; upi_name: string; whatsapp_after_days: number; block_expired: number; door_code: string;
};
export type Unit = 'day' | 'month';

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 429 | 500, message: string): never => {
  throw new HTTPException(status, { message });
};

// India has one time zone and no daylight saving, so a fixed offset is exact.
export const dayIST = (ms = Date.now()) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);
export const nowISO = () => new Date().toISOString();

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Last day covered by a plan. 1 Jan + 10 days ends 10 Jan. 1 Jan + 1 month ends 31 Jan; 31 Jan + 1 month ends on the last day of February. */
export function planEnd(start: string, length: number, unit: Unit) {
  if (unit === 'day') return addDays(start, length - 1);
  const months = length;
  const [y, m, d] = start.split('-').map(Number);
  const lastOfTarget = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  if (d > lastOfTarget) return new Date(Date.UTC(y, m - 1 + months, lastOfTarget)).toISOString().slice(0, 10);
  return new Date(Date.UTC(y, m - 1 + months, d - 1)).toISOString().slice(0, 10);
}

export type Summary = {
  id: number; gym_id: number; name: string; phone: string; joined_on: string; active: number; notes: string; photo_key: string | null;
  sub_id: number | null; plan_id: number | null; plan_name: string | null; start_date: string | null; end_date: string | null;
  balance: number; pending: number;
};
export const planStatus = (end: string | null, today: string) => {
  if (!end) return 'none';
  const left = daysBetween(today, end);
  return left < 0 ? 'expired' : left <= 7 ? 'expiring' : 'active';
};
export const present = (s: Summary, today: string) => ({
  ...s,
  due: Math.max(0, s.balance),
  status: planStatus(s.end_date, today),
  days_left: s.end_date ? daysBetween(today, s.end_date) : null,
});

// ---- input checks: everything from a request body goes through one of these ----
export async function body(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return fail(400, 'Send a JSON object.');
  return b as Record<string, unknown>;
}
export function text(v: unknown, label: string, { max = 80, optional = false } = {}): string {
  const s = v == null ? '' : typeof v === 'string' ? v.trim() : fail(400, `${label} must be text.`);
  if (!s && !optional) fail(400, `Enter ${label.toLowerCase()}.`);
  if (s.length > max) fail(400, `${label} can be at most ${max} characters.`);
  return s;
}
export function int(v: unknown, label: string, min: number, max: number): number {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) return fail(400, `${label} must be a whole number from ${min} to ${max}.`);
  return n;
}
export function phone(v: unknown): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) fail(400, 'Enter a 10-digit Indian mobile number.');
  return d;
}
export function day(v: unknown, label: string): string {
  const s = String(v ?? '');
  const t = Date.parse(s + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) fail(400, `${label} is not a valid date.`);
  return s;
}
export const method = (v: unknown): 'cash' | 'upi' | 'card' =>
  v === 'cash' || v === 'upi' || v === 'card' ? v : fail(400, 'Choose cash, UPI or card.');
export const idParam = (v: string) => (/^\d{1,12}$/.test(v) ? Number(v) : fail(404, 'Not found.'));

export const rupees = (n: number) => '₹' + n.toLocaleString('en-IN');
export const niceDay = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const waLink = (ph: string, msg: string) => `https://wa.me/91${ph}?text=${encodeURIComponent(msg)}`;
