import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { fail, type Env, type Gym } from './util';

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export const newPin = () => {
  // Rejection sampling keeps every 6-digit PIN equally likely.
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0];
    if (n < 4_294_000_000) return String(n % 1_000_000).padStart(6, '0');
  }
};
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

function secret(env: Env['Bindings']) {
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 16) return fail(500, 'Server setup is not finished: AUTH_SECRET is missing or shorter than 16 characters.');
  return env.AUTH_SECRET;
}

// Free Workers get about 10 ms of CPU, so the PBKDF2 count is low. The secret mixed in first
// is what protects 6-digit PINs if the database alone ever leaks.
const ROUNDS = 10_000;
async function derive(env: Env['Bindings'], pw: string, salt: string) {
  const mac = await crypto.subtle.importKey('raw', enc.encode(secret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const peppered = await crypto.subtle.sign('HMAC', mac, enc.encode(pw));
  const key = await crypto.subtle.importKey('raw', peppered, 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ROUNDS }, key, 256));
}
export async function hashSecret(env: Env['Bindings'], pw: string) {
  const salt = randomHex(16);
  return `${salt}:${await derive(env, pw, salt)}`;
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function checkSecret(env: Env['Bindings'], pw: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return same(await derive(env, pw, salt), hash);
}
export async function checkPlatform(env: Env['Bindings'], pw: string) {
  if (!env.PLATFORM_PASSWORD) return fail(500, 'Server setup is not finished: PLATFORM_PASSWORD is missing.');
  return same(await sha256(pw), await sha256(env.PLATFORM_PASSWORD));
}

/** Counts this try against each key and returns the counts for the last 15 minutes. */
export async function countTries(db: D1Database, keys: string[]) {
  const now = Date.now();
  const until = now + 15 * 60_000;
  const rows = await db.batch<{ count: number }>(keys.map((k) => db.prepare(
    `INSERT INTO login_attempts (key, count, resets_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET count = CASE WHEN resets_at < ?3 THEN 1 ELSE count + 1 END,
       resets_at = CASE WHEN resets_at < ?3 THEN ?2 ELSE resets_at END
     RETURNING count`).bind(k, until, now)));
  return rows.map((r) => r.results[0].count);
}
export const tooMany = () => fail(429, 'Too many tries. Wait 15 minutes, then try again.');
export const clearTries = (db: D1Database, key: string) => db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key).run();

const DAY = 86_400_000;
export type Role = 'platform' | 'admin' | 'member';
export async function startSession(db: D1Database, role: Role, gymId: number | null = null, memberId: number | null = null) {
  const token = randomHex(32);
  await db.prepare('INSERT INTO sessions (token_hash, role, gym_id, member_id, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(token), role, gymId, memberId, Date.now() + (role === 'member' ? 180 : 30) * DAY).run();
  return token;
}
// Browsers keep a secure cookie only over https (or on localhost). ALLOW_HTTP is for testing from a phone on the same Wi-Fi.
const cookie = (c: Context<Env>) => {
  const plain = c.env.ALLOW_HTTP === '1' && new URL(c.req.url).protocol === 'http:';
  return { name: plain ? 'gym-dev' : '__Host-gym', secure: !plain };
};
export const setPanelCookie = (c: Context<Env>, token: string) => {
  const { name, secure } = cookie(c);
  setCookie(c, name, token, { httpOnly: true, secure, sameSite: 'Strict', path: '/', maxAge: 30 * 86_400 });
};
export async function endPanelSession(c: Context<Env>) {
  const { name, secure } = cookie(c);
  const token = getCookie(c, name);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ? AND role <> 'member'").bind(await sha256(token)).run();
  deleteCookie(c, name, { path: '/', secure });
}

/** The panel signs in with a cookie, the member app with a bearer token. Roles never cross. The gym comes only from the session. */
export const need = (role: Role): MiddlewareHandler<Env> => async (c, next) => {
  const token = role === 'member' ? c.req.header('Authorization')?.replace(/^Bearer /, '') : getCookie(c, cookie(c).name);
  if (!token) return fail(401, 'Sign in to continue.');
  const tokenHash = await sha256(token);
  const row = await c.env.DB.prepare(
    `SELECT g.*, s.role, s.member_id, s.expires_at, m.active AS member_active FROM sessions s
     LEFT JOIN gyms g ON g.id = s.gym_id LEFT JOIN members m ON m.id = s.member_id AND m.gym_id = s.gym_id WHERE s.token_hash = ?`,
  ).bind(tokenHash).first<Gym & { role: Role; member_id: number | null; expires_at: number; member_active: number | null }>();
  if (!row || row.role !== role || row.expires_at < Date.now() || (role !== 'platform' && row.active !== 1) || (role === 'member' && row.member_active !== 1))
    return fail(401, 'Your sign-in has ended. Sign in again.');
  c.set('tokenHash', tokenHash);
  if (role !== 'platform') c.set('gym', row);
  if (row.member_id) c.set('memberId', row.member_id);
  await next();
};
