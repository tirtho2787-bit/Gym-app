import type { Context } from 'hono';
import { randomHex } from './auth';
import { fail, type Env } from './util';

const MAX = 500_000; // the panel shrinks pictures before sending, so real uploads are far smaller

// The type is read from the bytes, never from what the sender claims. SVG is left out because it can carry scripts.
function pictureType(b: Uint8Array) {
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return fail(400, 'Choose a JPG, PNG or WebP picture.');
}

/** Stores the uploaded picture and returns its key. */
export async function savePicture(c: Context<Env>, kind: 'logo' | 'photo') {
  if (Number(c.req.header('Content-Length') ?? 0) > MAX) fail(400, 'This picture is too large.');
  const data = await c.req.arrayBuffer();
  if (data.byteLength > MAX) fail(400, 'This picture is too large.');
  const contentType = pictureType(new Uint8Array(data));
  const key = `${kind}/${c.get('gym').id}/${randomHex(16)}`;
  await c.env.FILES.put(key, data, { httpMetadata: { contentType } });
  return key;
}
export async function sendPicture(c: Context<Env>, key: string | null | undefined, cache: string) {
  const f = key ? await c.env.FILES.get(key) : null;
  if (!f) return fail(404, 'Picture not found.');
  return c.body(f.body, 200, {
    'Content-Type': f.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff',
  });
}
/** Logos are public, because the member app shows them. Member photos never go through here. */
export const logoFile = (c: Context<Env>) =>
  sendPicture(c, `logo/${c.req.param('gym')}/${c.req.param('file')}`, 'public, max-age=31536000, immutable');
export const logoUrl = (key: string | null) => (key ? '/' + key : null);
