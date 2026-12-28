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
  const row = (k: string, v: string) => html`<dt>${k}</dt><dd>${v}</dd>`;
  return c.html(html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt ${receiptNo(p.receipt_no!)}</title>
<style>body{font:17px/1.5 system-ui,sans-serif;color:#1b2a41;background:#e6eaef;margin:0;padding:24px 16px}main{background:#fff;max-width:420px;margin:auto;padding:28px;border-top:10px solid #1f8a4c}
img{display:block;border-radius:8px;object-fit:contain;margin-bottom:12px}h1{font-size:20px;margin:0 0 20px}.a{font-size:44px;font-weight:700;margin:0}dl{display:grid;grid-template-columns:auto 1fr;gap:8px 20px;margin:20px 0 0}dt{color:#56647a}dd{margin:0;text-align:right}.v{color:#b3261e;font-weight:700}@media print{body{background:#fff;padding:0}}</style></head>
<body><main>${p.logo_key ? html`<img src="${logoUrl(p.logo_key)}" alt="" width="64" height="64">` : ''}<h1>${p.gym}</h1>${p.status === 'void' ? html`<p class="v">This payment was cancelled by the gym.</p>` : html`<p style="margin:0">Payment received</p>`}
<p class="a">${rupees(p.amount)}</p><dl>${row('Receipt', receiptNo(p.receipt_no!))}${row('Date', niceDay(p.paid_on))}${row('Member', p.name)}${row('Paid by', HOW[p.method])}
${p.utr ? row('UTR', p.utr) : ''}${p.plan_name ? row('Plan', `${p.plan_name}, ${niceDay(p.start_date)} to ${niceDay(p.end_date)}`) : ''}</dl></main></body></html>`);
}
