import { html, render, useState, useEffect, useLayoutEffect, useRef, useCallback } from '/vendor/preact.js';
import qrcode from '/vendor/qrcode.js';
import ICONS from '/icons.js';
import EXERCISES from '/exercises.js';

// ---- helpers ----
const rs = (n) => '₹' + Number(n).toLocaleString('en-IN');
const DAY = 864e5;
const iso = (offset = 0) => new Date(Date.now() + 330 * 60000 + offset * DAY).toISOString().slice(0, 10);
const nice = (d) => {
  if (d === iso()) return 'Today';
  if (d === iso(-1)) return 'Yesterday';
  return new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(d.slice(0, 4) !== iso().slice(0, 4) && { year: 'numeric' }), timeZone: 'UTC' });
};
const clock = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const rno = (n) => 'R-' + String(n).padStart(4, '0');
const HOW = { upi: 'UPI', cash: 'Cash', card: 'Card' };
const go = (hash) => { location.hash = hash; };
let signedOut = () => {};
let toast = () => {};
let confirmFirst = async () => true;

async function api(path, body, method = body ? 'POST' : 'GET', area = 'admin') {
  let r;
  const file = body instanceof Blob;
  try { r = await fetch('/api/' + area + path, { method, headers: { 'Content-Type': file ? body.type : 'application/json' }, body: file ? body : body ? JSON.stringify(body) : undefined }); }
  catch { throw new Error('No connection. Check the internet and try again.'); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') signedOut();
  if (!r.ok) throw new Error(data.error ?? 'Something went wrong. Try again.');
  return data;
}
const post = (path, body = {}) => api(path, body, 'POST');
const seller = (path, body, method) => api(path, body, method, 'platform');

/** Shrinks a chosen picture on this device, so uploads are quick and storage stays small. */
async function shrink(file, square) {
  let pic;
  try { pic = await createImageBitmap(file); } catch { throw new Error('This file is not a picture that can be opened. Choose a JPG or PNG.'); }
  const { width: w, height: h } = pic, side = Math.min(w, h), k = Math.min(1, 512 / (square ? side : Math.max(w, h)));
  const c = document.createElement('canvas');
  c.width = Math.round((square ? side : w) * k); c.height = Math.round((square ? side : h) * k);
  const from = square ? [(w - side) / 2, (h - side) / 2, side, side] : [0, 0, w, h];
  c.getContext('2d').drawImage(pic, ...from, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, 'image/webp', 0.88));
}
function Upload({ path, square, done, children, ...rest }) {
  const [busy, set] = useState(false);
  const pick = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    set(true);
    try { await api(path, await shrink(file, square), 'PUT'); await done(); } catch (x) { toast(x.message); }
    set(false);
  };
  return html`<label ...${rest}>${busy ? 'Saving…' : children}<input class="file" type="file" accept="image/*" disabled=${busy} onChange=${pick} /></label>`;
}
function useData(path) {
  const [s, set] = useState({});
  const load = useCallback(() => api(path).then((data) => set({ data }), (e) => set((o) => ({ ...o, error: e.message }))), [path]);
  useEffect(() => { set({}); load(); }, [load]);
  return { ...s, load };
}
const act = (run, done) => async () => { try { await run(); if (done) toast(done); } catch (e) { toast(e.message); } };
const ask = (title, text, yes, run, done) => async () => { if (await confirmFirst({ title, text, yes })) await act(run, done)(); };

// ---- building blocks ----
const Icon = ({ n, c = '' }) => html`<svg class=${'i ' + c} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONS[n] }}></svg>`;
const Chev = () => html`<${Icon} n="next" c="chev" />`;
const Badge = ({ n, color }) => html`<span class="badge" style=${`background:${color}`}><${Icon} n=${n} /></span>`;
const Wait = ({ s, children }) => (s.data ? children(s.data) : s.error
  ? html`<div class="err" role="alert">${s.error}</div><button class="btn soft" onClick=${s.load}>Try again</button>` : html`<p class="empty">Loading…</p>`);
const Group = ({ title, side, foot, children }) => html`<section class="group">${title && html`<header><h2>${title}</h2>${side}</header>`}<div class="list">${children}</div>${foot && html`<footer>${foot}</footer>`}</section>`;

/** Large title that shrinks into the top bar on scroll. */
function Page({ title, over, back, action, wide, bare, children }) {
  const mark = useRef(), [stuck, setStuck] = useState(false);
  useEffect(() => { const o = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting), { rootMargin: '-50px 0px 0px' }); o.observe(mark.current); return () => o.disconnect(); }, []);
  return html`<main class=${wide ? 'wide' : ''}><div class=${'bar ' + (stuck ? 'stuck' : '')}><span>${back && html`<a class="bare back" href=${back[0]}><${Icon} n="back" />${back[1]}</a>`}</span><b aria-hidden="true">${title}</b><span>${action}</span></div>
    <div class="body">${bare ? html`<div ref=${mark} style="height:1px"></div>` : html`<div class="title" ref=${mark}>${over && html`<p class="second sm" style="font-weight:600">${over}</p>`}<h1>${title}</h1></div>`}${children}</div></main>`;
}
const AddButton = ({ label, onClick }) => html`<button class="bare" aria-label=${label} title=${label} onClick=${onClick}><${Icon} n="plus" /></button>`;
const Seg = ({ items, value, set, label }) => html`<div class="seg" role="group" aria-label=${label}>${items.map(([k, l]) => html`<button type="button" key=${k} aria-pressed=${value === k} onClick=${() => set(k)}>${l}</button>`)}</div>`;

function useDialog(close) {
  const ref = useRef();
  // Close it before it leaves the page, so focus goes back to the button that opened it.
  useLayoutEffect(() => { const d = ref.current; d.showModal(); return () => d.open && d.close(); }, []);
  return { ref, onCancel: (e) => { e.preventDefault(); close(); } };
}
/** A sheet. With `save` it is a form with Cancel on the left and the action on the right. */
function Sheet({ title, close, save, onSave, children }) {
  const d = useDialog(close);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    setBusy(true); setErr('');
    try { await onSave(v); } catch (x) { setErr(x.message); d.ref.current?.scrollTo(0, 0); }
    setBusy(false);
  };
  const inner = html`<div class="sheethead"><button type="button" class="bare" onClick=${close}>${save ? 'Cancel' : ''}</button><b>${title}</b>${save ? html`<button class="bare bold" disabled=${busy}>${save}</button>` : html`<button type="button" class="bare bold" onClick=${close}>Done</button>`}</div>
    <div class="sheetbody">${err && html`<div class="err" role="alert">${err}</div>`}${children}</div>`;
  return html`<dialog ref=${d.ref} onCancel=${d.onCancel} aria-label=${title} onClick=${(e) => e.target === d.ref.current && !save && close()}>${save ? html`<form onSubmit=${submit}>${inner}</form>` : inner}</dialog>`;
}
function Alert({ title, text, yes, answer }) {
  const d = useDialog(() => answer(false));
  return html`<dialog class="alert" role="alertdialog" ref=${d.ref} onCancel=${d.onCancel} aria-label=${title}><div class="txt"><b>${title}</b><span class="sm">${text}</span></div>
    <div class="two"><button onClick=${() => answer(false)}>Cancel</button><button onClick=${() => answer(true)}>${yes}</button></div></dialog>`;
}
const Field = ({ label, children }) => html`<label class="field"><span>${label}</span>${children}</label>`;
const Notes = ({ value = '', hint }) => html`<label class="field tall"><span class="second sm">${hint}</span><textarea name="notes" rows="2" maxlength="500" defaultValue=${value}></textarea></label>`;
const Method = () => html`<${Field} label="Paid by"><select name="method"><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select><//>`;

const length = (p) => (p.unit === 'month' && p.length % 12 === 0 ? `${p.length / 12} ${p.length === 12 ? 'year' : 'years'}` : `${p.length} ${p.unit}${p.length === 1 ? '' : 's'}`);
const Logo = ({ src, name }) => (src ? html`<img class="logo" src=${src} alt="" />` : html`<span class="logo" aria-hidden="true">${initials(name)}</span>`);

// ---- members, shown the same way everywhere ----
const initials = (name) => name.trim().split(/\s+/).map((w) => [...w][0]).slice(0, 2).join('').toUpperCase();
const Circle = ({ part }) => html`<svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19.5" />${part > 0 && html`<circle cx="22" cy="22" r="19.5" pathLength="100" stroke-dasharray=${`${Math.max(2, part * 100)} 200`} />`}</svg>`;
function Ring({ m, big }) {
  const total = m.end_date ? (Date.parse(m.end_date) - Date.parse(m.start_date)) / DAY + 1 : 1;
  const part = m.end_date && m.days_left >= 0 ? Math.min(1, (m.days_left + 1) / total) : 0;
  return html`<div class=${`ring ${m.status} ${big ? 'big' : ''}`} aria-hidden="true"><${Circle} part=${part} />${m.photo_key ? html`<img alt="" src=${`/api/admin/members/${m.id}/photo?v=${m.photo_key.slice(-8)}`} />` : initials(m.name)}</div>`;
}
const planLine = (m) => m.status === 'none' ? 'No plan' : m.days_left < 0 ? `${m.plan_name} ended ${nice(m.end_date)}` : m.days_left === 0 ? `${m.plan_name} ends today` : `${m.plan_name}, ${m.days_left} ${m.days_left === 1 ? 'day' : 'days'} left`;
const MemberRow = ({ m, note, end }) => html`<a class="row av" href=${'#members-' + m.id}><${Ring} m=${m} /><div class="who"><b>${m.name}</b><span class=${m.status === 'expired' ? 'red' : ''}>${note ?? planLine(m)}</span></div>
  ${end ?? (m.active === 0 ? html`<span class="end">Off</span>` : m.due > 0 && html`<span class="end red num">${rs(m.due)}</span>`)}<${Chev} /></a>`;

const PendingRow = ({ p, reload }) => {
  const [open, setOpen] = useState(false);
  const run = (what, msg) => act(async () => { await post(`/payments/${p.id}/${what}`); setOpen(false); await reload(); }, msg);
  return html`<div class="row ic"><${Badge} n="money" color="#248a3d" /><button class="who" onClick=${() => setOpen(true)}><b>${p.name}</b><span class="num">${rs(p.amount)} by UPI, ${nice(p.paid_on).toLowerCase() === "today" ? "today" : nice(p.paid_on)}</span></button><button class="pill go" onClick=${() => setOpen(true)}>Review</button></div>
    ${open && html`<${Sheet} title="UPI payment" close=${() => setOpen(false)}><div class="amount num">${rs(p.amount)}</div>
      <${Group} foot="Look for this UTR in your bank or UPI app before you confirm."><div class="row"><span class="plain">From</span><span class="end">${p.name}</span></div><div class="row"><span class="plain">For</span><span class="end">${p.purpose === 'renewal' ? `${p.plan_name} renewal` : 'Fees due'}</span></div>
      <div class="row"><span class="plain">UTR</span><span class="end num">${p.utr}</span></div><div class="row"><span class="plain">Sent</span><span class="end">${nice(p.paid_on)}</span></div><//>
      <button class="btn" onClick=${run('confirm', 'Confirmed, receipt sent')}>Confirm payment</button><button class="btn soft" style="margin-top:10px;color:var(--red)" onClick=${run('reject', 'Member told it was not found')}>Payment not found</button><//>`}`;
};
const PayRow = ({ p, reload, name }) => {
  const [open, setOpen] = useState(false);
  const state = { pending: 'To confirm', rejected: 'Not found', void: 'Cancelled' }[p.status];
  const line = `${nice(p.paid_on)}, ${HOW[p.method]}`;
  return html`<button class="row" onClick=${() => setOpen(true)}><div class="who"><b>${name ? p.name : line}</b><span>${name ? line : state ?? rno(p.receipt_no)}</span></div><span class=${'end num ' + (state ? '' : 'green')} style="font-weight:600">${state && name ? state : rs(p.amount)}</span><${Chev} /></button>
    ${open && html`<${Sheet} title="Payment" close=${() => setOpen(false)}><div class="amount num">${rs(p.amount)}</div><${Group}><div class="row"><span class="plain">Status</span><span class="end">${state ?? 'Received'}</span></div><div class="row"><span class="plain">Date</span><span class="end">${nice(p.paid_on)}</span></div>
      <div class="row"><span class="plain">Paid by</span><span class="end">${HOW[p.method]}</span></div>${p.utr && html`<div class="row"><span class="plain">UTR</span><span class="end num">${p.utr}</span></div>`}${p.receipt_no && html`<div class="row"><span class="plain">Receipt</span><span class="end num">${rno(p.receipt_no)}</span></div>`}<//>
      ${p.status === 'confirmed' && html`<${Group} foot="Cancelling makes the amount due again. The receipt is marked as cancelled."><a class="row act" target="_blank" rel="noopener" href=${'/r/' + p.receipt_token}>View receipt</a>
        <button class="row act red" onClick=${ask('Cancel payment?', `${rs(p.amount)} becomes due again.`, 'Cancel it', async () => { await post(`/payments/${p.id}/void`); setOpen(false); await reload(); }, 'Payment cancelled')}>Cancel payment</button><//>`}<//>`}`;
};

// ---- Today ----
const STEPS = [['plans', 'Add your plans and prices', '#more-plans'], ['upi', 'Add your UPI ID', '#more'], ['logo', 'Add your logo', '#more'], ['rules', 'Write your gym rules', '#more']];
const Setup = ({ done }) => STEPS.some(([k]) => !done[k]) && html`<${Group} title="Set up your gym">${STEPS.map(([k, label, to]) => html`<a class="row" key=${k} href=${to}><span class=${done[k] ? 'green' : 'second'}><${Icon} n=${done[k] ? 'done' : 'plus'} /></span><span class=${'plain ' + (done[k] ? 'second' : '')}>${label}${done[k] ? ', done' : ''}</span><${Chev} /></a>`)}<//>`;
function Today({ gym }) {
  const s = useData('/home');
  const over = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });
  return html`<${Page} title="Today" over=${over} wide action=${html`<a class="bare onlyphone" href="#more" aria-label=${gym.name + ', settings'}><${Logo} src=${gym.logo} name=${gym.name} /></a>`}><${Wait} s=${s}>${(d) => {
    const all = d.collected_this_month + d.due_total, part = all ? d.collected_this_month / all : 0;
    const jobs = d.pending.length + d.whatsapp.length + d.follow_ups.length;
    return html`<${Setup} done=${d.setup} /><div class="hero"><div class="ring" aria-hidden="true"><${Circle} part=${part} />${Math.round(part * 100)}%</div><dl><div><dt>Collected this month</dt><dd class="num">${rs(d.collected_this_month)}</dd></div><div><dt>Still to collect</dt><dd class="num">${rs(d.due_total)}</dd></div></dl></div>
    <div class="tiles"><a class="tile" href="#members-due"><${Badge} n="money" color="#d70015" /><strong class="num">${d.due_count}</strong><span>Fees due</span></a>
      <a class="tile" href="#members-expiring"><${Badge} n="timer" color="#c25e00" /><strong class="num">${d.counts.expiring}</strong><span>Ending soon</span></a>
      <a class="tile" href="#members-expired"><${Badge} n="x" color="#636366" /><strong class="num">${d.counts.expired}</strong><span>Ended</span></a>
      <a class="tile" href="#members"><${Badge} n="members" color="#0071e3" /><strong class="num">${d.counts.active + d.counts.expiring}</strong><span>On a plan</span></a></div>
    <div class="cols"><div>
      ${d.pending.length > 0 && html`<${Group} title="Payments to confirm">${d.pending.map((p) => html`<${PendingRow} key=${p.id} p=${p} reload=${s.load} />`)}<//>`}
      ${d.whatsapp.length > 0 && html`<${Group} title="Send a WhatsApp" foot="App reminders have not worked for these members.">${d.whatsapp.map((m) => html`<div class="row av" key=${m.id}><${Ring} m=${m} /><a class="who" style="color:inherit" href=${'#members-' + m.id}><b>${m.name}</b><span>${m.due ? `${rs(m.due)} due` : planLine(m)}</span></a>
        <a class="pill" target="_blank" rel="noopener" href=${m.wa_url} aria-label=${`WhatsApp ${m.name}`} onClick=${() => post(`/members/${m.id}/whatsapp`).then(() => setTimeout(s.load, 800), (e) => toast(e.message))}>Message</a></div>`)}<//>`}
      ${d.follow_ups.length > 0 && html`<${Group} title="Call back" side=${html`<a href="#enquiries">All enquiries</a>`}>${d.follow_ups.map((e) => html`<div class="row ic" key=${e.id}><${Badge} n="enquiries" color="#5856d6" /><div class="who"><b>${e.name}</b><span>${e.notes || 'Asked about prices'}</span></div><a class="pill" href=${'tel:+91' + e.phone} aria-label=${`Call ${e.name}`}>Call</a></div>`)}<//>`}
      ${!jobs && html`<${Group} title="To do"><p class="empty">All done for now.</p><//>`}</div>
    <div><${Group} title="Checked in" side=${html`<span class="second num">${d.checkins.length}</span>`}>${d.checkins.map((m) => html`<${MemberRow} key=${m.id} m=${m} note=${m.status === 'expired' ? 'Plan has ended' : m.due ? `${rs(m.due)} due` : planLine(m)} end=${html`<span class="end num sm">${clock(m.at)}</span>`} />`)}
      ${!d.checkins.length && html`<p class="empty">No one yet today. Members scan the poster at your door.<br /><a href="#more-door">Get the poster</a></p>`}<//></div></div>`;
  }}<//><//>`;
}

// ---- Members ----
const FILTERS = [['all', 'All', (m) => m.active], ['due', 'Due', (m) => m.active && m.due > 0], ['expiring', 'Ending', (m) => m.active && m.status === 'expiring'], ['expired', 'Ended', (m) => m.active && m.status === 'expired'], ['none', 'No plan', (m) => m.active && m.status === 'none'], ['off', 'Off', (m) => !m.active]];
function Members({ filter }) {
  const s = useData('/members');
  const [q, setQ] = useState(''), [adding, setAdding] = useState(false);
  const f = FILTERS.some((x) => x[0] === filter) ? filter : 'all';
  return html`<${Page} title="Members" action=${html`<${AddButton} label="Add member" onClick=${() => setAdding(true)} />`}>
    <label class="search"><${Icon} n="search" /><input type="search" aria-label="Search members" placeholder="Name or mobile number" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
    <${Seg} label="Show" items=${FILTERS} value=${f} set=${(k) => go(k === 'all' ? 'members' : 'members-' + k)} />
    <${Wait} s=${s}>${(all) => {
      const k = q.trim().toLowerCase(), list = all.filter((m) => FILTERS.find((x) => x[0] === f)[2](m) && (!k || m.name.toLowerCase().includes(k) || m.phone.includes(k)));
      return html`<${Group} foot=${list.length ? `${list.length} ${list.length === 1 ? 'member' : 'members'}` : ''}>${list.map((m) => html`<${MemberRow} key=${m.id} m=${m} />`)}${!list.length && html`<p class="empty">${all.length ? 'No members here.' : 'Tap + to add your first member.'}</p>`}<//>`;
    }}<//>${adding && html`<${AddMember} close=${() => setAdding(false)} />`}<//>`;
}
function PlanFields({ plans, optional, start }) {
  const live = plans.filter((p) => p.active);
  if (!live.length && !optional) return html`<div class="err">You have no plans yet. Add one in <a href="#more-plans">Plans and prices</a> first.</div>`;
  const [id, setId] = useState(optional ? '' : String(live[0]?.id ?? '')), [price, setPrice] = useState(optional ? '' : live[0]?.price ?? '');
  const pick = (v) => { setId(v); setPrice(live.find((p) => String(p.id) === v)?.price ?? ''); };
  return html`<${Group}><${Field} label="Plan"><select name="plan_id" value=${id} onChange=${(e) => pick(e.target.value)}>${optional && html`<option value="">None yet</option>`}${live.map((p) => html`<option key=${p.id} value=${p.id}>${p.name}</option>`)}</select><//>
    ${id && html`<${Field} label="Price (₹)"><input name="price" inputmode="numeric" value=${price} onInput=${(e) => setPrice(e.target.value)} /><//><${Field} label="Starts"><input name="start_date" type="date" defaultValue=${start} /><//>`}<//>
    ${id && html`<${Group} foot="Leave the amount empty if nothing is paid yet. The rest shows as due."><${Field} label="Paid now (₹)"><input name="paid" inputmode="numeric" placeholder="0" /><//><${Method} /><//>`}`;
}
const PinSheet = ({ r, name, close }) => html`<${Sheet} title="App sign-in" close=${close}><p class="second" style="text-align:center">${name} signs in to the app with their mobile number and this PIN. You will not see it again.</p><div class="pin">${r.pin}</div><a class="btn" target="_blank" rel="noopener" href=${r.wa_url}>Send on WhatsApp</a><//>`;
function AddMember({ close, from }) {
  const plans = useData('/plans'), [made, setMade] = useState(null);
  if (made) return html`<${PinSheet} key="pin" r=${made} name=${made.name} close=${() => { close(); go('members-' + made.id); }} />`;
  return html`<${Sheet} key="form" title="New member" save="Add" close=${close} onSave=${async (v) => setMade({ ...(await post('/members', { ...v, enquiry_id: from?.id })), name: v.name })}>
    <${Group}><${Field} label="Name"><input name="name" required maxlength="80" autocomplete="off" placeholder="Required" defaultValue=${from?.name ?? ''} /><//><${Field} label="Mobile"><input name="phone" type="tel" required autocomplete="off" placeholder="Required" defaultValue=${from?.phone ?? ''} /><//><//>
    <${Wait} s=${plans}>${(p) => html`<${PlanFields} plans=${p} optional start=${iso()} />`}<//><${Group}><${Notes} hint="Notes, only you see these" /><//><//>`;
}
function Member({ id }) {
  const s = useData('/members/' + id), plans = useData('/plans'), workouts = useData('/workouts');
  const [open, setOpen] = useState(''), [pin, setPin] = useState(null);
  const shut = () => setOpen('');
  const done = async (msg) => { shut(); toast(msg); await s.load(); };
  return html`<${Page} bare title=${s.data?.name ?? ''} back=${['#members', 'Members']} action=${s.data && html`<button class="bare" onClick=${() => setOpen('edit')}>Edit</button>`}><${Wait} s=${s}>${(m) => {
    const here = m.checkins[0]?.day === iso();
    return html`<div class="person"><${Ring} m=${m} big /><h1>${m.name}</h1><p class=${{ expired: 'red', expiring: 'orange' }[m.status] ?? 'second'}>${planLine(m)}</p></div>
    <div class="quick"><a href=${'tel:+91' + m.phone}><${Icon} n="phone" />Call</a><a target="_blank" rel="noopener" href=${'https://wa.me/91' + m.phone}><${Icon} n="chat" />WhatsApp</a>
      <button disabled=${here} onClick=${act(() => post(`/members/${id}/checkin`).then(s.load), `${m.name} is checked in`)}><${Icon} n=${here ? 'done' : 'checkin'} />${here ? 'Here today' : 'Check in'}</button><button onClick=${() => setOpen('plan')}><${Icon} n="plans" />${m.status === 'none' ? 'Add plan' : 'Renew'}</button></div>
    <div class="due"><div><span class="second sm">${m.due ? 'Fees due' : 'Fees'}</span><strong class="num">${m.due ? rs(m.due) : 'All paid'}</strong></div>${m.due > 0 && html`<button class="btn" onClick=${() => setOpen('pay')}>Take payment</button>`}</div>
    <${Group} title="Workout"><button class="row" onClick=${() => setOpen('workout')}><div class="who"><b>${m.workout?.name ?? 'No workout yet'}</b><span>${m.workout ? m.workout.days.map((d) => d.name).join(', ') : 'Choose one to show in their app'}</span></div><${Chev} /></button><//>
    ${m.notes && html`<${Group} title="Notes"><div class="row"><span class="plain">${m.notes}</span></div><//>`}
    <${Group} title="Plans">${m.subscriptions.map((x) => html`<button class="row" key=${x.id} disabled=${!!x.cancelled} onClick=${ask('Remove plan?', `${x.plan_name}, ${rs(x.price)}. Its price will no longer count as due.`, 'Remove', () => post(`/subscriptions/${x.id}/cancel`).then(s.load), 'Plan removed')}><div class="who"><b>${x.plan_name}</b><span>${nice(x.start_date)} to ${nice(x.end_date)}</span></div><span class="end num">${x.cancelled ? 'Removed' : rs(x.price)}</span></button>`)}${!m.subscriptions.length && html`<p class="empty">No plan yet.</p>`}<//>
    <${Group} title="Payments">${m.payments.map((p) => html`<${PayRow} key=${p.id} p=${p} reload=${s.load} />`)}${!m.payments.length && html`<p class="empty">No payments yet.</p>`}<//>
    <${Group} title="Visits" side=${html`<span class="second num">${m.checkins.length >= 60 ? '60+' : m.checkins.length}</span>`}>${m.checkins.slice(0, 5).map((x) => html`<div class="row" key=${x.day}><span class="plain">${nice(x.day)}</span><span class="end num">${clock(x.at)}</span></div>`)}${!m.checkins.length && html`<p class="empty">No visits yet.</p>`}<//>
    ${m.reminders.length > 0 && html`<${Group} title="Sent to their app">${m.reminders.slice(0, 5).map((r, i) => html`<div class="row" key=${i}><span class="plain">${r.title}</span><span class="end">${nice(r.day)}</span></div>`)}<//>`}
    ${open === 'pay' && html`<${Sheet} title="Take payment" save="Save" close=${shut} onSave=${(v) => post(`/members/${id}/payments`, v).then(() => done('Payment saved, receipt sent'))}>
      <div class="amount"><span>₹</span><input class="num" name="amount" inputmode="numeric" required aria-label="Amount in rupees" defaultValue=${m.due} /></div><${Group} foot=${`${m.name} owes ${rs(m.due)}. You can take part of it now.`}><${Method} /><//><//>`}
    ${open === 'plan' && html`<${Sheet} title=${m.status === 'none' ? 'Add plan' : 'Renew plan'} save="Save" close=${shut} onSave=${(v) => post(`/members/${id}/subscriptions`, v).then(() => done('Plan saved'))}><${Wait} s=${plans}>${(p) => html`<${PlanFields} plans=${p} start=${m.days_left >= 0 && m.end_date ? new Date(Date.parse(m.end_date) + DAY).toISOString().slice(0, 10) : iso()} />`}<//><//>`}
    ${open === 'workout' && html`<${Sheet} title="Workout" close=${shut}><${Wait} s=${workouts}>${(all) => { const give = (w) => () => api(`/members/${id}/workout`, { workout_id: w?.id ?? null }, 'PUT').then(() => done(w ? 'Workout saved, it is in their app' : 'Workout removed'), (e) => toast(e.message));
      return html`${all.length > 0 && html`<${Group}>${all.map((w) => html`<button class="row" key=${w.id} aria-pressed=${w.id === m.workout?.id} onClick=${give(w)}><div class="who"><b>${w.name}</b><span>${w.days.map((d) => d.name).join(', ')}</span></div>${w.id === m.workout?.id && html`<span class="green"><${Icon} n="done" /></span>`}</button>`)}<//>`}
      <${Group} foot=${all.length ? '' : 'You have no workouts yet. Make one, then give it to your members.'}><a class="row act" href="#more-workouts">${all.length ? 'Edit workouts' : 'Make a workout'}</a>${m.workout && html`<button class="row act red" onClick=${give(null)}>Remove from ${m.name}</button>`}<//>`; }}<//><//>`}
    ${open === 'edit' && html`<${Sheet} title="Edit member" save="Save" close=${shut} onSave=${(v) => api('/members/' + id, v, 'PATCH').then(() => done('Changes saved'))}>
      <${Group}><${Field} label="Name"><input name="name" required defaultValue=${m.name} /><//><${Field} label="Mobile"><input name="phone" type="tel" required defaultValue=${m.phone} /><//><//><${Group}><${Notes} value=${m.notes} hint="Notes, only you see these" /><//><${Group}><${Upload} class="row act" path=${`/members/${id}/photo`} square done=${() => done('Photo saved')}>${m.photo_key ? 'Change photo' : 'Add photo'}<//><//>
      <${Group} foot="Members who are turned off are signed out and get no reminders."><button type="button" class="row act" onClick=${ask('Make a new PIN?', 'The old PIN stops working and the member is signed out.', 'New PIN', async () => { const r = await post(`/members/${id}/pin`); shut(); setPin(r); })}>New app PIN</button>
        <button type="button" class=${'row act ' + (m.active ? 'red' : '')} onClick=${() => api('/members/' + id, { active: !m.active }, 'PATCH').then(() => done(m.active ? 'Member turned off' : 'Member turned on'), (e) => toast(e.message))}>${m.active ? 'Turn off member' : 'Turn on member'}</button><//><//>`}
    ${pin && html`<${PinSheet} r=${pin} name=${m.name} close=${() => setPin(null)} />`}`;
  }}<//><//>`;
}

// ---- Payments ----
function Money() {
  const [month, setMonth] = useState(iso().slice(0, 7));
  const s = useData('/payments?month=' + month);
  const step = (n) => { const [y, m] = month.split('-').map(Number); setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };
  const label = new Date(month + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return html`<${Page} title="Payments"><div class="due" style="padding:10px 8px"><button class="bare" aria-label="Month before" onClick=${() => step(-1)}><${Icon} n="back" /></button>
      <div style="text-align:center"><span class="second sm">${label}</span><strong class="num">${s.data ? rs(s.data.payments.filter((p) => p.status === 'confirmed').reduce((a, p) => a + p.amount, 0)) : ' '}</strong></div>
      <button class="bare" aria-label="Month after" disabled=${month >= iso().slice(0, 7)} onClick=${() => step(1)}><${Icon} n="next" /></button></div>
    <${Wait} s=${s}>${(d) => {
      const days = [...new Set(d.payments.map((p) => p.paid_on))];
      return html`${d.pending.length > 0 && html`<${Group} title="To confirm">${d.pending.map((p) => html`<${PendingRow} key=${p.id} p=${p} reload=${s.load} />`)}<//>`}
        ${days.map((day) => html`<${Group} key=${day} title=${nice(day)}>${d.payments.filter((p) => p.paid_on === day).map((p) => html`<${PayRow} key=${p.id} p=${p} name reload=${s.load} />`)}<//>`)}${!days.length && html`<${Group}><p class="empty">No payments in ${label}.</p><//>`}`;
    }}<//><//>`;
}

// ---- Enquiries ----
function Enquiries() {
  const s = useData('/enquiries'), plans = useData('/plans');
  const [edit, setEdit] = useState(null), [view, setView] = useState(null), [join, setJoin] = useState(null), [f, setF] = useState('open');
  const save = async (v) => { await (edit.id ? api('/enquiries/' + edit.id, { ...v, status: edit.status }, 'PATCH') : post('/enquiries', v)); setEdit(null); toast('Enquiry saved'); s.load(); };
  const mark = (e, status, msg) => act(async () => { await api('/enquiries/' + e.id, { ...e, status }, 'PATCH'); setView(null); await s.load(); }, msg);
  const about = (e) => [e.plan_name, e.quoted != null && rs(e.quoted)].filter(Boolean).join(', ') || 'Asked about prices';
  return html`<${Page} title="Enquiries" action=${html`<${AddButton} label="Add enquiry" onClick=${() => setEdit({})} />`}>
    <${Seg} label="Show" items=${[['open', 'Open'], ['joined', 'Joined'], ['lost', 'Not joining']]} value=${f} set=${setF} />
    <${Wait} s=${s}>${(all) => { const list = all.filter((e) => e.status === f); return html`<${Group}>${list.map((e) => html`<button class="row" key=${e.id} onClick=${() => setView(e)}><div class="who"><b>${e.name}</b><span>${about(e)}</span></div>
      ${f === 'open' && e.follow_up_on && html`<span class=${'end sm ' + (e.follow_up_on < iso() ? 'red' : e.follow_up_on === iso() ? 'orange' : '')}>${nice(e.follow_up_on)}</span>`}<${Chev} /></button>`)}
      ${!list.length && html`<p class="empty">${f === 'open' ? 'When someone walks in to ask about prices, tap + so you can call them back.' : 'None yet.'}</p>`}<//>`; }}<//>
    ${view && html`<${Sheet} title=${view.name} close=${() => setView(null)}><div class="quick" style="grid-template-columns:1fr 1fr 1fr;margin-bottom:18px"><a href=${'tel:+91' + view.phone}><${Icon} n="phone" />Call</a><a target="_blank" rel="noopener" href=${'https://wa.me/91' + view.phone}><${Icon} n="chat" />WhatsApp</a><button onClick=${() => { setEdit(view); setView(null); }}><${Icon} n="edit" />Edit</button></div>
      <${Group}><div class="row"><span class="plain">Mobile</span><span class="end num">${view.phone}</span></div><div class="row"><span class="plain">Asked about</span><span class="end">${about(view)}</span></div>${view.follow_up_on && html`<div class="row"><span class="plain">Call back</span><span class="end">${nice(view.follow_up_on)}</span></div>`}${view.notes && html`<div class="row"><span class="plain">${view.notes}</span></div>`}<//>
      ${view.status === 'open' ? html`<button class="btn" onClick=${() => { setJoin(view); setView(null); }}>Add as member</button><button class="btn soft" style="margin-top:10px" onClick=${mark(view, 'lost', 'Moved to Not joining')}>Not joining</button>`
        : view.status === 'lost' ? html`<button class="btn soft" onClick=${mark(view, 'open', 'Enquiry reopened')}>Reopen enquiry</button>` : view.member_id && html`<a class="btn soft" href=${'#members-' + view.member_id}>Open member</a>`}<//>`}
    ${edit && html`<${Sheet} title=${edit.id ? 'Edit enquiry' : 'New enquiry'} save=${edit.id ? 'Save' : 'Add'} close=${() => setEdit(null)} onSave=${save}>
      <${Group}><${Field} label="Name"><input name="name" required maxlength="80" autocomplete="off" placeholder="Required" defaultValue=${edit.name ?? ''} /><//><${Field} label="Mobile"><input name="phone" type="tel" autocomplete="off" required placeholder="Required" defaultValue=${edit.phone ?? ''} /><//><//>
      <${Group}><${Field} label="Plan"><select name="plan_id"><option value="">Not sure</option>${(plans.data ?? []).filter((p) => p.active || p.id === edit.plan_id).map((p) => html`<option key=${p.id} value=${p.id} selected=${p.id === edit.plan_id}>${p.name}</option>`)}</select><//><${Field} label="Price quoted (₹)"><input name="quoted" inputmode="numeric" defaultValue=${edit.quoted ?? ''} /><//>
        <${Field} label="Call back on"><input name="follow_up_on" type="date" defaultValue=${edit.id ? edit.follow_up_on ?? '' : iso(2)} /><//><//><${Group}><${Notes} value=${edit.notes ?? ''} hint="Notes" /><//><//>`}
    ${join && html`<${AddMember} from=${join} close=${() => { setJoin(null); s.load(); }} />`}<//>`;
}

// ---- Settings ----
const SettingsRow = ({ to, n, color, label, end, onClick }) => html`<a class="row ic" href=${to} onClick=${onClick}><${Badge} n=${n} color=${color} /><span class="plain">${label}</span>${end && html`<span class="end">${end}</span>`}<${Chev} /></a>`;
function More({ gymChanged }) {
  const s = useData('/settings');
  const [open, setOpen] = useState('');
  const pick = (k) => (e) => { e.preventDefault(); setOpen(k); };
  const remind = act(async () => { const r = await post('/reminders/run'); toast(r.sent ? `${r.sent} ${r.sent === 1 ? 'reminder' : 'reminders'} sent` : 'No new reminders to send'); });
  return html`<${Page} title="Settings"><${Wait} s=${s}>${(v) => { const save = (x) => api('/settings', { ...v, ...x }, 'PATCH').then(async () => { setOpen(''); toast('Settings saved'); gymChanged(); await s.load(); }); return html`
    <${Group}><a class="row gymrow" href="#more" onClick=${pick('gym')}><${Logo} src=${v.logo} name=${v.name} /><div class="who"><b>${v.name}</b><span>${v.logo ? 'Name and logo' : 'Add your logo'}</span></div><${Chev} /></a><//>
    <${Group} foot=${v.block_expired ? 'Members without a running plan cannot check in.' : 'Members can check in even after their plan ends. You see it on Today.'}><${SettingsRow} to="#more" n="rules" color="#5856d6" label="Gym rules" end=${v.rules ? '' : 'None yet'} onClick=${pick('rules')} />
      <label class="row ic"><${Badge} n="lock" color="#d70015" /><span class="plain">Stop entry without a plan</span><input class="switch" type="checkbox" role="switch" checked=${v.block_expired} onChange=${(e) => save({ block_expired: e.target.checked }).catch((x) => { toast(x.message); s.load(); })} /></label><//>
    <${Group}><${SettingsRow} to="#more" n="money" color="#248a3d" label="UPI ID" end=${v.upi_id || 'Not set'} onClick=${pick('upi')} />
      <${SettingsRow} to="#more-plans" n="plans" color="#c25e00" label="Plans and prices" /><${SettingsRow} to="#more-workouts" n="workout" color="#c2185b" label="Workouts" /><${SettingsRow} to="#more-door" n="qr" color="#3a3a3c" label="Door QR poster" /><//>
    <${Group} foot=${`App reminders go out every day at 9 am. WhatsApp is suggested after ${v.whatsapp_after_days} ${v.whatsapp_after_days === 1 ? 'day' : 'days'} without payment.`}><${SettingsRow} to="#more" n="chat" color="#248a3d" label="Suggest WhatsApp after" end=${`${v.whatsapp_after_days} ${v.whatsapp_after_days === 1 ? 'day' : 'days'}`} onClick=${pick('days')} /><button class="row ic act" onClick=${remind}><${Badge} n="bell" color="#d70015" />Send app reminders now</button><//>
    <${Group}><${SettingsRow} to="#more" n="lock" color="#636366" label="Change password" onClick=${pick('password')} /><button class="row ic act red" onClick=${act(async () => { await post('/logout'); signedOut(); })}><${Badge} n="out" color="#d70015" />Sign out</button><//>
    ${open === 'gym' && html`<${Sheet} title="Name and logo" save="Save" close=${() => setOpen('')} onSave=${save}><div class="pickgym"><${Logo} src=${v.logo} name=${v.name} /><${Upload} class="pill" path="/settings/logo" done=${async () => { await s.load(); gymChanged(); toast('Logo saved'); }}>${v.logo ? 'Change logo' : 'Add logo'}<//></div>
      <${Group} foot="Members see your name and logo in the app and on receipts."><${Field} label="Gym name"><input name="name" required maxlength="50" defaultValue=${v.name} /><//><//><//>`}
    ${open === 'rules' && html`<${Sheet} title="Gym rules" save="Save" close=${() => setOpen('')} onSave=${save}><${Group} foot="One rule on each line. Members see them in the app."><label class="field tall"><textarea aria-label="Gym rules" name="rules" rows="9" maxlength="3000" defaultValue=${v.rules}></textarea></label><//><//>`}
    ${open === 'upi' && html`<${Sheet} title="UPI" save="Save" close=${() => setOpen('')} onSave=${save}><${Group} foot="Member fees go straight to this UPI ID. Check it carefully."><${Field} label="UPI ID"><input name="upi_id" placeholder="name@bank" autocapitalize="off" defaultValue=${v.upi_id} /><//><${Field} label="Account name"><input name="upi_name" maxlength="50" defaultValue=${v.upi_name} /><//><//><//>`}
    ${open === 'days' && html`<${Sheet} title="WhatsApp" save="Save" close=${() => setOpen('')} onSave=${save}><${Group} foot="App reminders are free, so they go first. If the member still has not paid, you are asked to send a WhatsApp."><${Field} label="Days before WhatsApp"><input name="whatsapp_after_days" type="number" min="1" max="30" required defaultValue=${v.whatsapp_after_days} /><//><//><//>`}
    ${open === 'password' && html`<${Sheet} title="Change password" save="Change" close=${() => setOpen('')} onSave=${async (x) => { await post('/settings/password', x); setOpen(''); toast('Password changed'); }}><${Group} foot="At least 10 characters. Other devices are signed out."><${Field} label="Current"><input name="current" type="password" required autocomplete="current-password" /><//><${Field} label="New"><input name="next" type="password" required minlength="10" autocomplete="new-password" /><//><//><//>`}`; }}<//><//>`;
}
function Plans() {
  const s = useData('/plans'), [plan, setPlan] = useState(null);
  const save = async (v) => { const b = { ...v, length: Number(v.length), active: !plan.id || v.active === 'on' }; await (plan.id ? api('/plans/' + plan.id, b, 'PATCH') : post('/plans', b)); setPlan(null); toast('Plan saved'); s.load(); };
  return html`<${Page} title="Plans" back=${['#more', 'Settings']} action=${html`<${AddButton} label="Add plan" onClick=${() => setPlan({})} />`}><${Wait} s=${s}>${(l) => html`<${Group} foot="Changing a price does not affect plans members already have.">${l.map((p) => html`<button class="row" key=${p.id} onClick=${() => setPlan(p)}><div class="who"><b>${p.name}</b><span>${length(p)}${p.active ? '' : ', not offered'}</span></div><span class="end num">${rs(p.price)}</span><${Chev} /></button>`)}<//>`}<//>
    ${plan && html`<${Sheet} title=${plan.id ? 'Edit plan' : 'New plan'} save="Save" close=${() => setPlan(null)} onSave=${save}><${Group}><${Field} label="Name"><input name="name" required maxlength="40" placeholder="Required" defaultValue=${plan.name ?? ''} /><//><${Field} label="Length"><input name="length" type="number" min="1" max="1825" required defaultValue=${plan.length ?? 1} /><//><${Field} label="Counted in"><select name="unit"><option value="month" selected=${plan.unit !== 'day'}>Months</option><option value="day" selected=${plan.unit === 'day'}>Days</option></select><//><${Field} label="Price (₹)"><input name="price" inputmode="numeric" required placeholder="Required" defaultValue=${plan.price ?? ''} /><//><//>
      ${plan.id && html`<${Group}><${Field} label="Offer this plan"><input class="switch" type="checkbox" role="switch" name="active" defaultChecked=${!!plan.active} /><//><//>`}<//>`}<//>`;
}

// ---- Workouts ----
const exercise = (id) => EXERCISES.find((e) => e.id === id);
const Pic = ({ id }) => html`<span class="pic" aria-hidden="true">${id ? html`<img src=${exercise(id).pic} alt="" loading="lazy" />` : html`<${Icon} n="workout" />`}</span>`;
/** The moving 3D figure. Its code is only fetched when someone opens an exercise. */
function Player({ id }) {
  const box = useRef(), [bad, setBad] = useState(false);
  useEffect(() => {
    let stop, gone = false;
    import('/workout3d.js').then((m) => { if (!gone) stop = m.mountPlayer(box.current, id); }).catch(() => setBad(true));
    return () => { gone = true; stop?.(); };
  }, [id]);
  return html`${bad && html`<div class="err" role="alert">The animation could not open. Check the internet, or try the latest Chrome or Safari.</div>`}<div class="player" hidden=${bad} ref=${box}></div>`;
}
const ExerciseSheet = ({ e, close }) => html`<${Sheet} title=${e.name} close=${close}><${Player} id=${e.id} /><p class="works">${e.works.join(', ')}</p><${Group}>${e.tips.map((t) => html`<div class="row" key=${t}><span class="plain">${t}</span></div>`)}<//><//>`;
const PARTS = ['All', ...new Set(EXERCISES.map((e) => e.part))];
function Library({ onPick, end }) {
  const [part, setPart] = useState('All');
  return html`<${Seg} label="Body part" items=${PARTS.map((p) => [p, p])} value=${part} set=${setPart} /><${Group}>${EXERCISES.filter((e) => part === 'All' || e.part === part).map((e) => html`<button type="button" class="row px" key=${e.id} onClick=${() => onPick(e)}><${Pic} id=${e.id} /><div class="who"><b>${e.name}</b><span>${e.works.join(', ')}</span></div>${end}</button>`)}<//>`;
}
function Exercises() {
  const [e, setE] = useState(null);
  return html`<${Page} title="Exercises" back=${['#more-workouts', 'Workouts']}><${Library} onPick=${setE} end=${html`<${Chev} />`} />${e && html`<${ExerciseSheet} key=${e.id} e=${e} close=${() => setE(null)} />`}<//>`;
}
function PickExercise({ add, close }) {
  const [own, setOwn] = useState('');
  const addOwn = () => own.trim() && add({ name: own.trim(), sets: 1, reps: '10 min' });
  return html`<${Sheet} title="Add exercise" close=${close}><${Library} onPick=${(e) => add({ ex: e.id, name: e.name, sets: 3, reps: '10' })} end=${html`<span class="tint"><${Icon} n="plus" /></span>`} />
    <${Group} title="Something else" foot="For a machine or cardio that is not in the list. It has no animation."><${Field} label="Name"><input maxlength="40" placeholder="Treadmill run" value=${own} onInput=${(e) => setOwn(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && addOwn()} /><//><button type="button" class="row act" disabled=${!own.trim()} onClick=${addOwn}>Add this</button><//><//>`;
}
function EditWorkout({ w, close, saved }) {
  const [days, setDays] = useState(() => w.days ?? [{ name: 'Day 1', items: [] }]), [pick, setPick] = useState(null);
  const change = (d, f) => setDays((all) => all.map((x, i) => (i === d ? f(x) : x)));
  const item = (d, n, v) => change(d, (x) => ({ ...x, items: x.items.map((y, i) => (i === n ? { ...y, ...v } : y)) }));
  const save = async (v) => {
    const b = { name: v.workout, days: days.map((d) => ({ name: d.name, items: d.items.map((i) => ({ ...(i.ex ? { ex: i.ex } : { name: i.name }), sets: i.sets, reps: i.reps })) })) };
    const empty = days.find((d) => !d.items.length);
    if (empty) throw new Error(`Add an exercise to ${empty.name || 'each day'}, or remove the day.`);
    await (w.id ? api('/workouts/' + w.id, b, 'PATCH') : post('/workouts', b)); saved('Workout saved');
  };
  const members = `${w.members} ${w.members === 1 ? 'member' : 'members'}`;
  return html`<${Sheet} title=${w.id ? 'Edit workout' : 'New workout'} save="Save" close=${close} onSave=${save}><${Group} foot=${w.members ? `${members} will see the changes in the app.` : ''}><${Field} label="Name"><input name="workout" required maxlength="40" placeholder="Required" defaultValue=${w.name ?? ''} /><//><//>
    ${days.map((d, n) => html`<${Group} key=${n}><div class="field dayname"><input aria-label=${`Name of day ${n + 1}`} required maxlength="30" value=${d.name} onInput=${(e) => change(n, (x) => ({ ...x, name: e.target.value }))} />${days.length > 1 && html`<button type="button" class="bare red" onClick=${() => setDays(days.filter((_, i) => i !== n))}>Remove day</button>`}</div>
      ${d.items.map((x, i) => html`<div class="row px item" key=${i}><${Pic} id=${x.ex} /><div class="who"><b>${x.name}</b><div class="sets"><input type="number" min="1" max="10" required aria-label=${`Sets of ${x.name}`} value=${x.sets} onInput=${(e) => item(n, i, { sets: e.target.value })} /><span>${Number(x.sets) === 1 ? 'set' : 'sets'} of</span><input class="reps" required maxlength="12" aria-label=${`Reps of ${x.name}`} value=${x.reps} onInput=${(e) => item(n, i, { reps: e.target.value })} /></div></div>
        <button type="button" class="bare second" aria-label=${`Remove ${x.name}`} onClick=${() => change(n, (y) => ({ ...y, items: y.items.filter((_, k) => k !== i) }))}><${Icon} n="x" /></button></div>`)}
      <button type="button" class="row act" onClick=${() => setPick(n)}>Add exercise</button><//>`)}
    <${Group}>${days.length < 7 && html`<button type="button" class="row act" onClick=${() => setDays([...days, { name: `Day ${days.length + 1}`, items: [] }])}>Add another day</button>`}
      ${w.id && html`<button type="button" class="row act red" onClick=${ask('Delete this workout?', w.members ? `${members} will have no workout in the app.` : 'No members use it.', 'Delete', async () => { await api('/workouts/' + w.id, undefined, 'DELETE'); saved('Workout deleted'); })}>Delete workout</button>`}<//><//>
    ${pick !== null && html`<${PickExercise} close=${() => setPick(null)} add=${(x) => { change(pick, (d) => ({ ...d, items: [...d.items, x] })); setPick(null); }} />`}`;
}
function Workouts() {
  const s = useData('/workouts'), [w, setW] = useState(null);
  return html`<${Page} title="Workouts" back=${['#more', 'Settings']} action=${html`<${AddButton} label="New workout" onClick=${() => setW({})} />`}><${Wait} s=${s}>${(all) => html`<${Group} foot=${all.length ? "Open a member and tap Workout to give them one of these." : ''}>${all.map((x) => html`<button class="row" key=${x.id} onClick=${() => setW(x)}><div class="who"><b>${x.name}</b><span>${x.days.map((d) => d.name).join(', ')}</span></div><span class="end num">${x.members} ${x.members === 1 ? 'member' : 'members'}</span><${Chev} /></button>`)}${!all.length && html`<p class="empty">Tap + to make your first workout.</p>`}<//>
    <${Group}><a class="row px" href="#more-exercises"><${Pic} id="squat" /><div class="who"><b>Exercises in 3D</b><span>${EXERCISES.length} exercises with tips</span></div><${Chev} /></a><//>`}<//>
    ${w && html`<${EditWorkout} key=${w.id ?? 'new'} w=${w} close=${() => setW(null)} saved=${(m) => { setW(null); toast(m); s.load(); }} />`}<//>`;
}
function Door() {
  const s = useData('/settings');
  const svg = (code) => { const q = qrcode(0, 'M'); q.addData('GYMDOOR:' + code); q.make(); return q.createSvgTag({ scalable: true, margin: 0 }); };
  return html`<${Page} title="Door poster" back=${['#more', 'Settings']}><${Wait} s=${s}>${(v) => html`<div class="poster">${v.logo && html`<img src=${v.logo} alt="" />`}<h2>${v.name}</h2><p>Scan with the gym app to check in</p><div dangerouslySetInnerHTML=${{ __html: svg(v.door_code) }}></div></div>
    <div class="noprint"><button class="btn" style="margin-bottom:18px" onClick=${() => print()}>Print poster</button><${Group} foot="Do this if someone checks in from home with a photo of the poster."><button class="row act red" onClick=${ask('Make a new code?', 'The poster on your door stops working until you print this one again.', 'New code', () => post('/settings/door-code').then(s.load), 'New code made, print it again')}>Make a new code</button><//></div>`}<//><//>`;
}

// ---- frame ----
const TABS = [['today', 'Today'], ['members', 'Members'], ['money', 'Payments'], ['enquiries', 'Enquiries'], ['more', 'Settings']];
function Login({ ok, sell }) {
  const signIn = (v) => (sell ? seller('/login', v) : post('/login', v));
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await signIn(Object.fromEntries(new FormData(e.target))); await ok(); } catch (x) { setErr(x.message); } setBusy(false); };
  return html`<div class="login"><img src="/icon-192.png" alt="" /><h1>Gym desk</h1><p class="second">${sell ? 'Seller sign-in' : 'Sign in as the owner'}</p><form onSubmit=${submit}>${err && html`<div key="err" class="err" role="alert">${err}</div>`}<div key="fields" class="list">${!sell && html`<${Field} label="Mobile"><input name="phone" type="tel" required autofocus autocomplete="username" placeholder="10 digits" /><//>`}<${Field} label="Password"><input name="password" type="password" required autocomplete="current-password" placeholder="Required" /><//></div><button class="btn" disabled=${busy}>Sign in</button></form>${sell && html`<p style="margin-top:18px"><a href="#today">I own a gym</a></p>`}</div>`;
}

// ---- Seller: whoever sells the software adds gyms here, at #platform ----
function Platform() {
  const [s, set] = useState({}), [out, setOut] = useState(false), [adding, setAdding] = useState(false), [view, setView] = useState(null), [made, setMade] = useState(null);
  const load = () => seller('/gyms').then((data) => { set({ data }); setOut(false); return data; }, (e) => { if (/sign/i.test(e.message)) setOut(true); else set({ error: e.message }); });
  useEffect(() => { load(); }, []);
  if (out) return html`<${Login} sell ok=${load} />`;
  const members = (g) => `${g.members} ${g.members === 1 ? 'member' : 'members'}`;
  return html`<${Page} title="Gyms" action=${html`<${AddButton} label="Add gym" onClick=${() => setAdding(true)} />`}>
    <${Wait} s=${{ ...s, load }}>${(gyms) => html`<${Group} foot="You see only counts here, never a gym's members.">${gyms.map((g) => html`<button class="row gymrow" key=${g.id} onClick=${() => setView(g)}><${Logo} src=${g.logo_key && '/' + g.logo_key} name=${g.name} /><div class="who"><b>${g.name}</b><span>${g.owner_name}, ${members(g)}</span></div>${!g.active && html`<span class="end">Off</span>`}<${Chev} /></button>`)}
      ${!gyms.length && html`<p class="empty">Tap + to add the first gym you have sold to.</p>`}<//>`}<//>
    <${Group}><button class="row act red" onClick=${act(async () => { await seller('/logout', {}); setOut(true); })}>Sign out</button><//>
    ${adding && html`<${Sheet} title="New gym" save="Add" close=${() => setAdding(false)} onSave=${async (v) => { const r = await seller('/gyms', v); setAdding(false); setMade({ ...r, name: v.name }); load(); }}>
      <${Group}><${Field} label="Gym name"><input name="name" required maxlength="50" placeholder="Required" /><//><//><${Group} foot="The owner signs in with this number."><${Field} label="Owner"><input name="owner_name" required maxlength="80" placeholder="Required" /><//><${Field} label="Mobile"><input name="phone" type="tel" required placeholder="10 digits" /><//><//><//>`}
    ${view && html`<${Sheet} title=${view.name} close=${() => setView(null)}><${Group}><div class="row"><span class="plain">Owner</span><span class="end">${view.owner_name}</span></div><div class="row"><span class="plain">Mobile</span><span class="end num">${view.owner_phone}</span></div><div class="row"><span class="plain">Members</span><span class="end num">${view.members}</span></div><div class="row"><span class="plain">Added</span><span class="end">${nice(view.created_on)}</span></div><//>
      <${Group} foot="While a gym is off, its owner and members cannot sign in. Nothing is deleted."><button class="row act" onClick=${ask('Make a new password?', `The old password for ${view.name} stops working.`, 'New password', async () => { const r = await seller(`/gyms/${view.id}/password`, {}); setMade({ ...r, name: view.name }); setView(null); })}>New owner password</button>
      ${view.active ? html`<button class="row act red" onClick=${ask(`Turn ${view.name} off?`, 'Its owner and members cannot sign in until you turn it on again.', 'Turn off', async () => { await seller('/gyms/' + view.id, { active: false }, 'PATCH'); setView(null); await load(); }, 'Gym turned off')}>Turn off gym</button>`
        : html`<button class="row act" onClick=${act(async () => { await seller('/gyms/' + view.id, { active: true }, 'PATCH'); setView(null); await load(); }, 'Gym turned on')}>Turn on gym</button>`}<//><//>`}
    ${made && html`<${Sheet} title=${made.name} close=${() => setMade(null)}><p class="second" style="text-align:center">The owner signs in with their mobile number and this password. You will not see it again.</p><div class="pin" style="font-size:34px">${made.password}</div><a class="btn" target="_blank" rel="noopener" href=${made.wa_url}>Send on WhatsApp</a><//>`}<//>`;
}
function App() {
  const [state, setState] = useState('load'), [hash, setHash] = useState(location.hash), [msg, setMsg] = useState(''), [gym, setGym] = useState({}), [question, setQuestion] = useState(null);
  confirmFirst = (q) => new Promise((r) => setQuestion({ ...q, answer: (yes) => { setQuestion(null); r(yes); } }));
  signedOut = () => setState('out');
  toast = (m) => { setMsg(m); clearTimeout(toast.t); toast.t = setTimeout(() => setMsg(''), 3500); };
  const loadGym = () => api('/settings').then((s) => { setGym(s); setState('in'); }, () => setState((x) => (x === 'load' ? 'offline' : x)));
  useEffect(() => { loadGym(); let was = location.hash; const f = () => { setHash(location.hash); if (!/^#members(-[a-z]+)?$/.test(was) || !/^#members(-[a-z]+)?$/.test(location.hash)) scrollTo(0, 0); was = location.hash; }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const extras = html`${question && html`<${Alert} ...${question} />`}${msg && html`<div class="toast" role="status" popover="manual" ref=${(el) => el?.isConnected && !el.matches(':popover-open') && el.showPopover()}>${msg}</div>`}`;
  if (hash === '#platform') return html`<${Platform} />${extras}`;
  if (state === 'load') return null;
  if (state === 'offline') return html`<div class="login"><h1>No connection</h1><p class="second" style="margin-bottom:20px">The panel needs the internet to show your gym.</p><button class="btn" onClick=${loadGym}>Try again</button></div>`;
  if (state === 'out') return html`<${Login} ok=${loadGym} />`;
  const [a = '', b = ''] = hash.slice(1).split('-');
  const page = a === 'members' && /^\d+$/.test(b) ? html`<${Member} key=${b} id=${b} />` : a === 'members' ? html`<${Members} filter=${b} />` : a === 'money' ? html`<${Money} />` : a === 'enquiries' ? html`<${Enquiries} />`
    : a === 'more' && b === 'door' ? html`<${Door} />` : a === 'more' && b === 'plans' ? html`<${Plans} />` : a === 'more' && b === 'workouts' ? html`<${Workouts} />` : a === 'more' && b === 'exercises' ? html`<${Exercises} />` : a === 'more' ? html`<${More} gymChanged=${loadGym} />` : html`<${Today} gym=${gym} />`;
  const tab = TABS.some((t) => t[0] === a) ? a : 'today';
  return html`<div class="shell">${page}<nav class="tabs" aria-label="Main"><div class="brand"><${Logo} src=${gym.logo} name=${gym.name} />${gym.name}</div>${TABS.map(([k, l]) => html`<a key=${k} href=${'#' + k} aria-current=${tab === k ? 'page' : undefined}><${Icon} n=${k} />${l}</a>`)}</nav>${extras}</div>`;
}
export { App };
render(html`<${App} />`, document.getElementById('app'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}); // The panel still works without it.
