import type { Context } from 'hono';
import { html } from 'hono/html';
import { receiptNo, type Payment } from './payments';
import { logoUrl } from './files';
import { niceDay, rupees, type Env } from './util';

const HOW: Record<string, string> = { upi: 'UPI', cash: 'Cash', card: 'Card' };

export async function receiptPage(c: Context<Env>) {
  const token = c.req.param('token') ?? '';
  const p = /^[0-9a-f]{32}$/.test(token) ? await c.env.DB.prepare(
    `SELECT p.*, m.name, g.name AS gym, g.logo_key, COALESCE(s.plan_name, '') AS plan_name, s.start_date, s.end_date FROM payments p JOIN members m ON m.id = p.member_id JOIN gyms g ON g.id = p.gym_id
     LEFT JOIN subscriptions s ON s.payment_id = p.id WHERE p.receipt_token = ?`,
  ).bind(token).first<Payment & { name: string; gym: string; logo_key: string | null; plan_name: string; start_date: string; end_date: string }>() : null;
  c.header('X-Robots-Tag', 'noindex');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'");
  if (!p) return c.html('<!doctype html><meta name="viewport" content="width=device-width"><p style="font:18px system-ui;padding:2rem">Receipt not found. Check the link.</p>', 404);
  const row = (k: string, v: string) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`;
  return c.html(html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt ${receiptNo(p.receipt_no!)}</title>
<style>:root{color-scheme:light}body{font:17px/1.4 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:#000;background:#f2f2f7;margin:0;padding:24px 16px}main{background:#fff;max-width:420px;margin:auto;padding:28px 20px 10px;border-radius:20px;text-align:center}
img{display:block;margin:0 auto 10px;border-radius:14px;object-fit:contain}h1{font-size:17px;font-weight:600;margin:0 0 18px}.s{color:#1c7a35;font-weight:600;margin:0}.a{font-size:52px;font-weight:700;letter-spacing:-.03em;margin:2px 0 22px}dl{margin:0;text-align:left}dl div{display:flex;justify-content:space-between;gap:20px;padding:13px 0;border-top:.5px solid #d5d5da}dt{color:#636368}dd{margin:0;text-align:right}.v{color:#d01c12;font-weight:600;margin:0}@media print{body{background:#fff;padding:0}}</style></head>
<body><main>${p.logo_key ? html`<img src="${logoUrl(p.logo_key)}" alt="" width="64" height="64">` : ''}<h1>${p.gym}</h1>${p.status === 'void' ? html`<p class="v">This payment was cancelled by the gym.</p>` : html`<p class="s">Payment received</p>`}
<p class="a">${rupees(p.amount)}</p><dl>${row('Receipt', receiptNo(p.receipt_no!))}${row('Date', niceDay(p.paid_on))}${row('Member', p.name)}${row('Paid by', HOW[p.method])}
${p.utr ? row('UTR', p.utr) : ''}${p.plan_name ? row('Plan', `${p.plan_name}, ${niceDay(p.start_date)} to ${niceDay(p.end_date)}`) : ''}</dl></main></body></html>`);
}
