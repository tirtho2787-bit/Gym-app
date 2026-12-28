// Used only in the preview page: the visitor is always the demo owner, because a page cannot read its own sign-in cookie.
import type { MiddlewareHandler } from 'hono';
import { need as realNeed } from '../src/auth';
import type { Env } from '../src/util';
export * from '../src/auth';
export const need = (role: 'admin' | 'member'): MiddlewareHandler<Env> =>
  role === 'member' ? realNeed(role) : async (c, next) => { c.set('tokenHash', 'preview'); await next(); };
