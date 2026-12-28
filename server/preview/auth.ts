// Used only in the preview page: the visitor is always the demo owner, because a page cannot read its own sign-in cookie.
import type { MiddlewareHandler } from 'hono';
import { need as realNeed, type Role } from '../src/auth';
import type { Env, Gym } from '../src/util';
export * from '../src/auth';
export const need = (role: Role): MiddlewareHandler<Env> =>
  role === 'member' ? realNeed(role) : async (c, next) => {
    c.set('tokenHash', 'preview');
    if (role === 'admin') c.set('gym', (await c.env.DB.prepare('SELECT * FROM gyms WHERE owner_phone = ?').bind((c.env as unknown as { PREVIEW_OWNER: string }).PREVIEW_OWNER).first<Gym>())!);
    await next();
  };
