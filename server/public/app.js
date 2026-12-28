import { html, render, useState, useEffect, useLayoutEffect, useRef, useCallback } from '/vendor/preact.js';
import qrcode from '/vendor/qrcode.js';

// ---- helpers ----
const rs = (n) => '₹' + Number(n).toLocaleString('en-IN');
const nice = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const clock = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const rno = (n) => 'R-' + String(n).padStart(4, '0');
const HOW = { upi: 'UPI', cash: 'Cash', card: 'Card' };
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
async function shrink(file, { square }) {
  let pic;
  try { pic = await createImageBitmap(file); } catch { throw new Error('This file is not a picture that can be opened. Choose a JPG or PNG.'); }
  const { width: w, height: h } = pic, side = Math.min(w, h), k = Math.min(1, 512 / (square ? side : Math.max(w, h)));
  const c = document.createElement('canvas');
  c.width = Math.round((square ? side : w) * k); c.height = Math.round((square ? side : h) * k);
  const from = square ? [(w - side) / 2, (h - side) / 2, side, side] : [0, 0, w, h];
  c.getContext('2d').drawImage(pic, ...from, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, 'image/webp', 0.88));
}
function Upload({ path, square, children, done }) {
  const [busy, set] = useState(false);
  const pick = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    set(true);
    try { await api(path, await shrink(file, { square }), 'PUT'); await done(); } catch (x) { toast(x.message); }
    set(false);
  };
  return html`<label class="btn quiet upload">${busy ? 'Saving…' : children}<input type="file" accept="image/*" disabled=${busy} onChange=${pick} /></label>`;
}

function useData(path) {
  const [s, set] = useState({});
  const load = useCallback(() => api(path).then((data) => set({ data }), (e) => set((o) => ({ ...o, error: e.message }))), [path]);
  useEffect(() => { set({}); load(); }, [load]);
  return { ...s, load };
}
const Wait = ({ s, children }) => (s.data ? children(s.data) : s.error
  ? html`<div class="err" role="alert">${s.error}</div><p style="margin-top:12px"><button onClick=${s.load}>Try again</button></p>`
  : html`<p class="soft">Loading…</p>`);

/** Runs an action once at a time, then shows the result. */
function Act({ run, done, children, ask, ...rest }) {
  const [busy, set] = useState(false);
  const go = async () => {
    if (ask && !(await confirmFirst(ask))) return;
    set(true);
    try { await run(); if (done) toast(done); } catch (e) { toast(e.message); }
    set(false);
  };
  return html`<button type="button" disabled=${busy} onClick=${go} ...${rest}>${children}</button>`;
}
function Form({ onSave, label, children, ...rest }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    setBusy(true); setErr('');
    try { await onSave(v); } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return html`<form onSubmit=${submit} ...${rest}>${children}${err && html`<div class="err" role="alert">${err}</div>`}<button disabled=${busy}>${label}</button></form>`;
}
function Dialog({ title, close, children, closeLabel = 'Close' }) {
  const ref = useRef();
  // Close it before it leaves the page, so focus goes back to the button that opened it.
  useLayoutEffect(() => { const d = ref.current; d.showModal(); return () => d.open && d.close(); }, []);
  return html`<dialog ref=${ref} onClose=${close} onClick=${(e) => e.target === ref.current && close()} aria-label=${title}>
    <h2>${title}</h2>${children}<p style="margin-top:10px"><button type="button" class="quiet" style="width:100%" onClick=${close}>${closeLabel}</button></p></dialog>`;
}

function Confirm({ text, answer }) {
  return html`<${Dialog} title="Are you sure?" close=${() => answer(false)} closeLabel="Go back"><p style="margin-bottom:14px">${text}</p><button type="button" style="width:100%" onClick=${() => answer(true)}>Yes, continue</button><//>`;
}

// ---- shared pieces ----
const Plate = ({ m, big }) => html`<div class=${`plate ${m.status} ${big ? 'big' : ''}`} aria-hidden="true">${m.days_left === null ? '–' : m.days_left < 0 ? '0' : m.days_left > 999 ? '999' : m.days_left}</div>`;
const planLine = (m) => m.status === 'none' ? 'No plan yet' : m.days_left < 0 ? `${m.plan_name} plan ended ${nice(m.end_date)}`
  : m.days_left === 0 ? `${m.plan_name} plan ends today` : `${m.plan_name} plan, ${m.days_left} ${m.days_left === 1 ? 'day' : 'days'} left`;
const Photo = ({ m, big }) => m.photo_key && html`<img class=${'photo' + (big ? ' big' : '')} alt=${big ? 'Photo of ' + m.name : ''} src=${`/api/admin/members/${m.id}/photo?v=${m.photo_key.slice(-8)}`} />`;
const length = (p) => `${p.length} ${p.unit}${p.length === 1 ? '' : 's'}`;
const MemberRow = ({ m, note }) => html`<a class="row" href=${'#members-' + m.id}><${Plate} m=${m} /><${Photo} m=${m} />
  <div class="who"><b>${m.name}</b><span class=${m.status === 'expired' ? 'bad' : ''}>${note ?? planLine(m)}</span></div>
  ${m.active === 0 ? html`<span class="soft">Off</span>` : m.due > 0 && html`<span class="bad">${rs(m.due)} due</span>`}</a>`;

const PendingRow = ({ p, reload }) => html`<div class="row" style="flex-wrap:wrap"><div class="who" style="flex-basis:220px"><b>${p.name} paid ${rs(p.amount)}</b>
    <span>${p.purpose === 'renewal' ? `Renewing: ${p.plan_name}` : 'Clearing dues'}. UTR ${p.utr}, ${nice(p.paid_on)}</span></div>
  <div class="acts"><${Act} run=${() => post(`/payments/${p.id}/confirm`).then(reload)} done="Confirmed. Receipt sent to the member's app.">Confirm<//>
  <${Act} class="danger" ask=${`Tell ${p.name} this payment was not found?`} run=${() => post(`/payments/${p.id}/reject`).then(reload)} done="Marked as not found">Not found<//></div></div>`;

const Section = ({ title, side, children }) => html`<section class="sheet"><header><h2>${title}</h2>${side}</header>${children}</section>`;

// ---- Today ----
/** The gym's members as a loaded barbell. Each plate is a group; its width grows with the count and it opens that list. */
const LOAD = [['active', 'On a plan'], ['expiring', 'Ending soon'], ['expired', 'Ended'], ['none', 'No plan']];
const Barbell = ({ counts }) => html`<div class="barbell"><i class="bar" aria-hidden="true"></i>${LOAD.filter(([k]) => counts[k]).map(([k, label]) => html`
  <a key=${k} class=${k} style=${{ flexGrow: Math.sqrt(counts[k]) }} href=${'#members-' + k}><b>${counts[k]}</b><span>${label}</span></a>`)}<i class="collar" aria-hidden="true"></i></div>`;

const STEPS = [['plans', 'Add your plans and prices'], ['upi', 'Add your UPI ID so members can pay in the app'], ['logo', 'Add your logo'], ['rules', 'Write your gym rules']];
const Setup = ({ done }) => STEPS.some(([k]) => !done[k]) && html`<${Section} title="Set up your gym" side=${html`<a href="#more">Open settings</a>`}><ul class="steps">${STEPS.map(([k, label]) => html`<li key=${k} class=${done[k] ? 'ok' : ''}>${done[k] ? icon('M5 12l5 5 9-10') : icon('M12 5v14M5 12h14')}<span>${label}${done[k] ? ' (done)' : ''}</span></li>`)}</ul><//>`;

function Today() {
  const s = useData('/home');
  return html`<${Wait} s=${s}>${(d) => html`
    <div class="hero"><div class="top"><h1>Today</h1><span>${nice(d.today)}</span></div>
      ${LOAD.some(([k]) => d.counts[k]) ? html`<${Barbell} counts=${d.counts} />` : html`<p class="empty">Add your first member and they show here.</p>`}
    <div class="money"><div><div class="num">${rs(d.collected_this_month)}</div><span>collected this month</span></div>
      <div><div class="num">${rs(d.due_total)}</div><span>still to collect</span></div></div></div>
    <${Setup} done=${d.setup} />
    ${d.pending.length > 0 && html`<${Section} title="UPI payments to confirm"><p class="pad soft">Check that the money is in your bank or UPI app before you confirm.</p>${d.pending.map((p) => html`<${PendingRow} key=${p.id} p=${p} reload=${s.load} />`)}<//>`}
    ${d.whatsapp.length > 0 && html`<${Section} title="Still unpaid, send a WhatsApp"><p class="pad soft">App reminders have not worked for these members.</p>
      ${d.whatsapp.map((m) => html`<div class="row" key=${m.id}><${Plate} m=${m} /><div class="who"><b><a href=${'#members-' + m.id}>${m.name}</a></b>
        <span>${m.due ? `${rs(m.due)} due` : planLine(m)}. ${m.has_app ? `Reminded since ${nice(m.reminded_on)}` : 'Has not signed in to the app'}</span></div>
        <a class="btn" target="_blank" rel="noopener" href=${m.wa_url} onClick=${() => post(`/members/${m.id}/whatsapp`).then(() => setTimeout(s.load, 800), (e) => toast(e.message))}>WhatsApp</a></div>`)}<//>`}
    ${d.follow_ups.length > 0 && html`<${Section} title="Enquiries to follow up" side=${html`<a href="#enquiries">All enquiries</a>`}>${d.follow_ups.map((e) => html`<div class="row" key=${e.id}><div class="who"><b>${e.name}</b><span>${e.notes || 'No notes'}</span></div><a class="btn quiet" href=${'tel:+91' + e.phone}>Call</a></div>`)}<//>`}
    <${Section} title=${`Checked in today: ${d.checkins.length}`}>${d.checkins.length ? d.checkins.map((m) => html`<${MemberRow} key=${m.id} m=${m} note=${m.status === 'expired' ? `${clock(m.at)}, plan has ended` : clock(m.at)} />`)
      : html`<p class="pad soft">No one yet. Members scan the QR poster at the door. <a href="#more-door">Print the poster</a></p>`}<//>
    <${Section} title="Plans ending within 7 days">${d.expiring.length ? d.expiring.map((m) => html`<${MemberRow} key=${m.id} m=${m} />`) : html`<p class="pad soft">None this week.</p>`}<//>`}<//>`;
}

// ---- Members ----
const FILTERS = [['all', 'All', (m) => m.active], ['due', 'Fees due', (m) => m.active && m.due > 0], ['expiring', 'Ending soon', (m) => m.active && m.status === 'expiring'], ['expired', 'Ended', (m) => m.active && m.status === 'expired'], ['active', 'On a plan', (m) => m.active && m.status === 'active'], ['none', 'No plan', (m) => m.active && m.status === 'none'], ['off', 'Turned off', (m) => !m.active]];
function Members({ show }) {
  const s = useData('/members');
  const [q, setQ] = useState(''), [f, setF] = useState(FILTERS.some((x) => x[0] === show) ? show : 'all'), [adding, setAdding] = useState(false);
  const chips = useRef();
  useEffect(() => { chips.current?.querySelector('[aria-pressed=true]').scrollIntoView({ block: 'nearest', inline: 'center' }); }, [f, !s.data]);
  return html`<div class="top"><h1>Members</h1><button onClick=${() => setAdding(true)}>Add member</button></div>
    <p style="margin-bottom:12px"><input type="search" aria-label="Search by name or mobile" placeholder="Search by name or mobile" value=${q} onInput=${(e) => setQ(e.target.value)} /></p>
    <${Wait} s=${s}>${(all) => {
      const test = FILTERS.find((x) => x[0] === f)[2], k = q.trim().toLowerCase();
      const list = all.filter((m) => test(m) && (!k || m.name.toLowerCase().includes(k) || m.phone.includes(k)));
      return html`<div class="chips" ref=${chips}>${FILTERS.map(([id, label, t]) => html`<button key=${id} aria-pressed=${f === id} onClick=${() => setF(id)}>${label} ${all.filter(t).length}</button>`)}</div>
        <div class="sheet">${list.map((m) => html`<${MemberRow} key=${m.id} m=${m} />`)}${!list.length && html`<p class="pad soft" style="padding-top:16px">${all.length ? 'No members match.' : 'Add your first member to get started.'}</p>`}</div>`;
    }}<//>${adding && html`<${AddMember} close=${() => setAdding(false)} />`}`;
}

function PlanFields({ plans, optional, start }) {
  const live = plans.filter((p) => p.active);
  if (!live.length && !optional) return html`<div class="err">You have no plans yet. Add one in <a href="#more">Settings</a> first.</div>`;
  const [id, setId] = useState(optional ? '' : String(live[0]?.id ?? '')), [price, setPrice] = useState(optional ? '' : live[0]?.price ?? '');
  const pick = (v) => { setId(v); setPrice(live.find((p) => String(p.id) === v)?.price ?? ''); };
  return html`<label>Plan<select name="plan_id" value=${id} onChange=${(e) => pick(e.target.value)}>${optional && html`<option value="">No plan yet</option>`}${live.map((p) => html`<option key=${p.id} value=${p.id}>${p.name}, ${rs(p.price)}</option>`)}</select></label>
    ${id && html`<div class="two"><label>Price<input name="price" inputmode="numeric" value=${price} onInput=${(e) => setPrice(e.target.value)} /></label>
      <label>Starts on<input name="start_date" type="date" defaultValue=${start} /></label></div>
      <div class="two"><label>Paid now<input name="paid" inputmode="numeric" placeholder="0" /></label><${Method} /></div>`}`;
}
const Method = () => html`<label>Paid by<select name="method"><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select></label>`;
const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

function PinBox({ r, name }) {
  return html`<p>${name} signs in to the app with their mobile number and this PIN. It is shown only once.</p><p class="pin">${r.pin}</p>
    <a class="btn" style="width:100%" target="_blank" rel="noopener" href=${r.wa_url}>Send on WhatsApp</a>`;
}
function AddMember({ close, from }) {
  const plans = useData('/plans');
  const [made, setMade] = useState(null);
  const end = () => { close(); if (made) location.hash = '#members-' + made.id; };
  return html`<${Dialog} title=${made ? `${made.name} is added` : 'Add member'} close=${end}>${made ? html`<${PinBox} r=${made} name=${made.name} />`
    : html`<${Wait} s=${plans}>${(p) => html`<${Form} label="Add member" onSave=${async (v) => setMade({ ...(await post('/members', { ...v, enquiry_id: from?.id })), name: v.name })}>
      <label>Name<input name="name" required maxlength="80" autocomplete="off" defaultValue=${from?.name ?? ''} /></label>
      <label>Mobile number<input name="phone" type="tel" required autocomplete="off" defaultValue=${from?.phone ?? ''} /></label>
      <${PlanFields} plans=${p} optional start=${todayIST()} /><label>Notes <small>only you see these</small><textarea name="notes" rows="2" maxlength="500"></textarea></label><//>`}<//>`}<//>`;
}

function Member({ id }) {
  const s = useData('/members/' + id), plans = useData('/plans');
  const [open, setOpen] = useState(''), [pin, setPin] = useState(null);
  const done = async (msg) => { setOpen(''); toast(msg); await s.load(); };
  return html`<p style="margin-bottom:10px"><a href="#members">Back to members</a></p><${Wait} s=${s}>${(m) => html`
    <div class="sheet"><div class="head"><${Plate} m=${m} big /><${Photo} m=${m} big /><div class="who"><h1>${m.name}</h1><p>${planLine(m)}</p>
      ${m.end_date && m.days_left >= 0 && html`<p class="soft">Ends ${nice(m.end_date)}</p>`}
      <p class=${m.due ? 'bad' : 'ok'}>${m.due ? `${rs(m.due)} due` : 'Nothing due'}</p></div></div>
      <div class="pad acts">${m.due > 0 && html`<button onClick=${() => setOpen('pay')}>Take payment</button>`}<button class=${m.due > 0 || m.status === 'active' ? 'quiet' : ''} onClick=${() => setOpen('plan')}>${m.status === 'none' ? 'Add plan' : 'Renew'}</button>
        <${Act} class="quiet" run=${() => post(`/members/${id}/checkin`).then(s.load)} done="Checked in">Check in<//>
        <a class="btn quiet" href=${'tel:+91' + m.phone}>Call ${m.phone}</a><${Upload} path=${`/members/${id}/photo`} square done=${() => done('Photo saved')}>${m.photo_key ? 'Change photo' : 'Add photo'}<//>
        <button class="quiet" onClick=${() => setOpen('edit')}>Edit</button></div>
      ${m.notes && html`<p class="pad soft">${m.notes}</p>`}</div>
    <${Section} title="Plans">${m.subscriptions.map((x) => html`<div class="row" key=${x.id}><div class="who"><b>${x.plan_name}, ${rs(x.price)}</b><span>${nice(x.start_date)} to ${nice(x.end_date)}</span></div>
      ${x.cancelled ? html`<span class="soft">Removed</span>` : html`<${Act} class="danger" ask="Remove this plan? Its price will no longer count as due." run=${() => post(`/subscriptions/${x.id}/cancel`).then(s.load)} done="Plan removed">Remove<//>`}</div>`)}
      ${!m.subscriptions.length && html`<p class="pad soft">No plan yet.</p>`}<//>
    <${Section} title="Payments">${m.payments.map((p) => html`<${PayRow} key=${p.id} p=${p} reload=${s.load} />`)}${!m.payments.length && html`<p class="pad soft">No payments yet.</p>`}<//>
    <${Section} title="Attendance" side=${html`<span class="soft">${m.checkins.length >= 60 ? 'Last 60 visits' : `${m.checkins.length} visits`}</span>`}>
      <p class="pad soft">${m.checkins.length ? m.checkins.slice(0, 12).map((x) => nice(x.day)).join(', ') : 'No visits yet.'}</p><//>
    <${Section} title="App reminders sent">${m.reminders.map((r, i) => html`<div class="row" key=${i}><div class="who"><b>${r.title}</b></div><span class="soft">${nice(r.day)}</span></div>`)}${!m.reminders.length && html`<p class="pad soft">None yet.</p>`}<//>
    ${open === 'pay' && html`<${Dialog} title="Take payment" close=${() => setOpen('')}><${Form} label="Save payment" onSave=${(v) => post(`/members/${id}/payments`, v).then(() => done("Payment saved. Receipt sent to the member's app."))}>
      <label>Amount<input name="amount" inputmode="numeric" required defaultValue=${m.due} /></label><${Method} /><//><//>`}
    ${open === 'plan' && html`<${Dialog} title=${m.status === 'none' ? 'Add plan' : 'Renew plan'} close=${() => setOpen('')}><${Wait} s=${plans}>${(p) => html`<${Form} label="Save plan" onSave=${(v) => post(`/members/${id}/subscriptions`, v).then(() => done('Plan saved'))}>
      <${PlanFields} plans=${p} start=${m.days_left >= 0 && m.end_date ? new Date(Date.parse(m.end_date) + 864e5).toISOString().slice(0, 10) : todayIST()} /><//>`}<//><//>`}
    ${open === 'edit' && html`<${Dialog} title="Edit member" close=${() => setOpen('')}>${pin ? html`<${PinBox} r=${pin} name=${m.name} />` : html`<${Form} label="Save changes" onSave=${(v) => api('/members/' + id, v, 'PATCH').then(() => done('Changes saved'))}>
      <label>Name<input name="name" required defaultValue=${m.name} /></label><label>Mobile number<input name="phone" type="tel" required defaultValue=${m.phone} /></label><label>Notes <small>only you see these</small><textarea name="notes" rows="2" maxlength="500" defaultValue=${m.notes}></textarea></label><//>
      <div class="acts" style="margin-top:14px"><${Act} class="quiet" ask="Make a new PIN? The old one stops working and the member is signed out." run=${async () => setPin(await post(`/members/${id}/pin`))}>New app PIN<//>
      <${Act} class="danger" ask=${m.active ? 'Turn this member off? They are signed out of the app and get no reminders.' : null} run=${() => api('/members/' + id, { active: !m.active }, 'PATCH').then(() => done(m.active ? 'Member turned off' : 'Member turned on'))}>${m.active ? 'Turn off member' : 'Turn on member'}<//></div>`}<//>`}`}<//>`;
}
const PayRow = ({ p, reload }) => html`<div class="row"><div class="who"><b>${p.name ? `${p.name}, ` : ''}${rs(p.amount)}</b><span>${HOW[p.method]}, ${nice(p.paid_on)}${p.utr ? `, UTR ${p.utr}` : ''}</span></div>
  ${p.status === 'confirmed' ? html`<div class="acts"><a class="btn quiet" target="_blank" rel="noopener" href=${'/r/' + p.receipt_token}>${rno(p.receipt_no)}</a>${reload && html`<${Act} class="danger" ask="Cancel this payment? The amount becomes due again." run=${() => post(`/payments/${p.id}/void`).then(reload)} done="Payment cancelled">Cancel<//>`}</div>`
    : html`<span class="soft">${{ pending: 'To confirm', rejected: 'Not found', void: 'Cancelled' }[p.status]}</span>`}</div>`;

// ---- Money ----
function Money() {
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const s = useData('/payments?month=' + month);
  return html`<div class="top"><h1>Payments</h1><input type="month" aria-label="Month" style="width:auto" value=${month} onChange=${(e) => e.target.value && setMonth(e.target.value)} /></div>
    <${Wait} s=${s}>${(d) => html`${d.pending.length > 0 && html`<${Section} title="UPI payments to confirm">${d.pending.map((p) => html`<${PendingRow} key=${p.id} p=${p} reload=${s.load} />`)}<//>`}
      <${Section} title=${`${rs(d.payments.filter((p) => p.status === 'confirmed').reduce((a, p) => a + p.amount, 0))} received`}>${d.payments.map((p) => html`<${PayRow} key=${p.id} p=${p} />`)}${!d.payments.length && html`<p class="pad soft">No payments this month.</p>`}<//>`}<//>`;
}

// ---- Enquiries ----
function Enquiries() {
  const s = useData('/enquiries'), plans = useData('/plans');
  const [edit, setEdit] = useState(null), [join, setJoin] = useState(null), [f, setF] = useState('open');
  const save = async (v) => { await (edit.id ? api('/enquiries/' + edit.id, { ...v, status: edit.status }, 'PATCH') : post('/enquiries', v)); setEdit(null); toast('Enquiry saved'); s.load(); };
  const mark = (e, status) => api('/enquiries/' + e.id, { ...e, status }, 'PATCH').then(s.load);
  return html`<div class="top"><h1>Enquiries</h1><button onClick=${() => setEdit({})}>Add enquiry</button></div><${Wait} s=${s}>${(all) => {
    const list = all.filter((e) => e.status === f), t = todayIST();
    return html`<div class="chips">${[['open', 'Open'], ['joined', 'Joined'], ['lost', 'Not joining']].map(([k, l]) => html`<button key=${k} aria-pressed=${f === k} onClick=${() => setF(k)}>${l} ${all.filter((e) => e.status === k).length}</button>`)}</div>
      <div class="sheet">${list.map((e) => html`<div class="row" key=${e.id} style="flex-wrap:wrap"><div class="who" style="flex-basis:240px"><b>${e.name}</b>
        <span>${e.plan_name ? `${e.plan_name}${e.quoted != null ? ` at ${rs(e.quoted)}` : ''}. ` : e.quoted != null ? `Quoted ${rs(e.quoted)}. ` : ''}${e.notes}</span>
        ${e.status === 'open' && e.follow_up_on && html`<div class=${e.follow_up_on <= t ? 'bad' : 'soft'}>Follow up ${e.follow_up_on === t ? 'today' : nice(e.follow_up_on)}</div>`}</div>
        <div class="acts">${e.status === 'open' ? html`<button onClick=${() => setJoin(e)}>Joined</button><a class="btn quiet" href=${'tel:+91' + e.phone}>Call</a><button class="quiet" onClick=${() => setEdit(e)}>Edit</button><${Act} class="danger" run=${() => mark(e, 'lost')} done="Moved to Not joining">Not joining<//>`
          : e.status === 'lost' ? html`<${Act} class="quiet" run=${() => mark(e, 'open')} done="Enquiry reopened">Reopen<//>` : e.member_id && html`<a href=${'#members-' + e.member_id}>Open member</a>`}</div></div>`)}
        ${!list.length && html`<p class="pad soft" style="padding-top:16px">${f === 'open' ? 'When someone walks in to ask about prices, add them here so you can call them back.' : 'None yet.'}</p>`}</div>`;
  }}<//>
  ${edit && html`<${Dialog} title=${edit.id ? 'Edit enquiry' : 'Add enquiry'} close=${() => setEdit(null)}><${Form} label="Save enquiry" onSave=${save}>
    <label>Name<input name="name" required maxlength="80" defaultValue=${edit.name ?? ''} /></label><label>Mobile number<input name="phone" type="tel" required defaultValue=${edit.phone ?? ''} /></label>
    <div class="two"><label>Plan asked about<select name="plan_id"><option value="">Not sure</option>${(plans.data ?? []).filter((p) => p.active || p.id === edit.plan_id).map((p) => html`<option key=${p.id} value=${p.id} selected=${p.id === edit.plan_id}>${p.name}</option>`)}</select></label>
    <label>Price quoted<input name="quoted" inputmode="numeric" defaultValue=${edit.quoted ?? ''} /></label></div>
    <label>Follow up on<input name="follow_up_on" type="date" defaultValue=${edit.id ? edit.follow_up_on ?? '' : new Date(Date.now() + 330 * 60000 + 2 * 864e5).toISOString().slice(0, 10)} /></label><label>Notes<textarea name="notes" rows="2" maxlength="500" defaultValue=${edit.notes ?? ''}></textarea></label><//><//>`}
  ${join && html`<${AddMember} from=${join} close=${() => { setJoin(null); s.load(); }} />`}`;
}

// ---- More ----
function More({ gymChanged }) {
  const s = useData('/settings'), plans = useData('/plans');
  const [plan, setPlan] = useState(null);
  return html`<div class="top"><h1>Settings</h1><a class="btn" href="#more-door">Door QR poster</a></div>
    <${Section} title="Plans and prices" side=${html`<button class="quiet" onClick=${() => setPlan({})}>Add plan</button>`}><${Wait} s=${plans}>${(l) => l.map((p) => html`<div class="row" key=${p.id}><div class="who"><b>${p.name}, ${rs(p.price)}</b><span>${length(p)}${p.active ? '' : ', not offered now'}</span></div><button class="quiet" onClick=${() => setPlan(p)}>Edit</button></div>`)}<//>${plans.data?.length === 0 && html`<p class="pad soft">Add each plan you sell, with your own price and length.</p>`}<//>
    <${Section} title="Your gym"><div class="pad"><${Wait} s=${s}>${(v) => html`<${Form} label="Save settings" onSave=${(x) => api('/settings', x, 'PATCH').then(() => { toast('Settings saved'); gymChanged(); })}>
      <div class="logo">${v.logo ? html`<img src=${v.logo} alt="Your logo" />` : html`<div class="nologo">No logo</div>`}<${Upload} path="/settings/logo" done=${async () => { await s.load(); gymChanged(); toast('Logo saved'); }}>${v.logo ? 'Change logo' : 'Add logo'}<//></div>
      <label>Gym name<input name="name" required maxlength="50" defaultValue=${v.name} /></label>
      <label>Gym rules <small>members see these in the app</small><textarea name="rules" rows="6" maxlength="3000" placeholder="One rule on each line" defaultValue=${v.rules}></textarea></label>
      <label class="check"><input type="checkbox" name="block_expired" defaultChecked=${v.block_expired} /> Stop check-in at the door when a plan has ended</label><label>UPI ID <small>fees go straight here</small><input name="upi_id" placeholder="name@bank" autocapitalize="off" defaultValue=${v.upi_id} /></label>
      <label>Name on the UPI account<input name="upi_name" maxlength="50" defaultValue=${v.upi_name} /></label><label>Suggest WhatsApp after this many days of app reminders<input name="whatsapp_after_days" type="number" min="1" max="30" defaultValue=${v.whatsapp_after_days} /></label><//>`}<//></div><//>
    <${Section} title="Change password"><div class="pad"><${Form} label="Change password" onSave=${async (v) => { await post('/settings/password', v); toast('Password changed. Other devices are signed out.'); }}>
      <label>Current password<input name="current" type="password" required autocomplete="current-password" /></label><label>New password <small>at least 10 characters</small><input name="next" type="password" required minlength="10" autocomplete="new-password" /></label><//></div><//>
    <div class="acts"><${Act} class="quiet" run=${async () => { const r = await post('/reminders/run'); toast(r.sent ? `${r.sent} reminders sent` : 'No new reminders to send'); }}>Send app reminders now<//>
      <${Act} class="danger" run=${() => post('/logout').then(() => signedOut())}>Sign out<//></div><p class="soft" style="margin-top:10px">App reminders also go out by themselves every day at 9 am.</p>
    ${plan && html`<${Dialog} title=${plan.id ? 'Edit plan' : 'Add plan'} close=${() => setPlan(null)}><${Form} label="Save plan" onSave=${async (v) => { const b = { ...v, length: Number(v.length), active: !plan.id || v.active === 'on' }; await (plan.id ? api('/plans/' + plan.id, b, 'PATCH') : post('/plans', b)); setPlan(null); toast('Plan saved'); plans.load(); }}>
      <label>Plan name<input name="name" required maxlength="40" defaultValue=${plan.name ?? ''} /></label><div class="two"><label>Length<input name="length" type="number" min="1" max="1825" required defaultValue=${plan.length ?? 1} /></label><label>Counted in<select name="unit"><option value="month" selected=${plan.unit !== 'day'}>Months</option><option value="day" selected=${plan.unit === 'day'}>Days</option></select></label></div>
      <label>Price<input name="price" inputmode="numeric" required defaultValue=${plan.price ?? ''} /></label>
      ${plan.id && html`<label class="check"><input type="checkbox" name="active" defaultChecked=${!!plan.active} /> Offer this plan</label>`}<//><//>`}`;
}
function Door() {
  const s = useData('/settings');
  const svg = (code) => { const q = qrcode(0, 'M'); q.addData('GYMDOOR:' + code); q.make(); return q.createSvgTag({ scalable: true, margin: 2 }); };
  return html`<p class="noprint" style="margin-bottom:10px"><a href="#more">Back to settings</a></p><${Wait} s=${s}>${(v) => html`<div class="sheet poster">${v.logo && html`<img src=${v.logo} alt="" />`}<h1>${v.name}</h1><p>Open the gym app and scan to check in</p><div dangerouslySetInnerHTML=${{ __html: svg(v.door_code) }}></div></div>
    <div class="acts noprint"><button onClick=${() => print()}>Print poster</button><${Act} class="danger" ask="Make a new code? The poster on your door stops working until you print this one again." run=${() => post('/settings/door-code').then(s.load)} done="New code made. Print it again.">Make a new code<//></div>
    <p class="soft noprint" style="margin-top:10px">If someone checks in from home using a photo of the poster, make a new code.</p>`}<//>`;
}

// ---- frame ----
const icon = (d) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${d} /></svg>`;
const TABS = [['', 'Today', 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4'], ['members', 'Members', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-1a6 6 0 0 1 14 0v1M17 4a4 4 0 0 1 0 7M19 15a6 6 0 0 1 3 5v1'],
  ['money', 'Payments', 'M6 4h12M6 9h12M6 4h4a4.5 4.5 0 0 1 0 9H6l8 8'], ['enquiries', 'Enquiries', 'M4 4h16v13H10l-5 4v-4H4zM8 9h8M8 13h5'], ['more', 'Settings', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4']];

const Mark = () => html`<div class="mark" aria-hidden="true"><i></i><i></i><i></i></div>`;
function Login({ ok }) {
  return html`<div class="login"><${Mark} /><h1>Owner sign-in</h1><${Form} label="Sign in" onSave=${(v) => post('/login', v).then(ok)}><label>Mobile number<input name="phone" type="tel" required autofocus autocomplete="username" /></label><label>Password<input name="password" type="password" required autocomplete="current-password" /></label><//></div>`;
}

// ---- Seller: whoever sells the software adds gyms here, at #platform ----
function Platform() {
  const [gyms, set] = useState(null), [error, setError] = useState(''), [out, setOut] = useState(false), [open, setOpen] = useState(null);
  const load = () => seller('/gyms').then((g) => { set(g); setOut(false); setError(''); }, (e) => { if (/sign/i.test(e.message)) setOut(true); else setError(e.message); });
  useEffect(() => { load(); }, []);
  if (out) return html`<div class="login"><${Mark} /><h1>Seller sign-in</h1><${Form} label="Sign in" onSave=${(v) => seller('/login', v).then(load)}><label>Password<input name="password" type="password" required autofocus autocomplete="current-password" /></label><//><p style="margin-top:16px"><a href="#today">I own a gym</a></p></div>`;
  if (error) return html`<div class="login"><div class="err" role="alert">${error}</div><p style="margin-top:12px"><button onClick=${load}>Try again</button></p></div>`;
  if (!gyms) return null;
  const Password = ({ r }) => html`<p>The owner signs in with their mobile number and this password. It is shown only once.</p><p class="pin">${r.password}</p><a class="btn" style="width:100%" target="_blank" rel="noopener" href=${r.wa_url}>Send on WhatsApp</a>`;
  return html`<main><div class="top"><h1>Gyms</h1><button onClick=${() => setOpen({})}>Add gym</button></div>
    <div class="sheet">${gyms.map((g) => html`<div class="row" key=${g.id} style="flex-wrap:wrap">${g.logo_key ? html`<img class="photo square" alt="" src=${'/' + g.logo_key} />` : html`<${Mark} />`}<div class="who" style="flex-basis:200px"><b>${g.name}</b><span>${g.owner_name}, ${g.owner_phone}. ${g.members} ${g.members === 1 ? 'member' : 'members'}, since ${nice(g.created_on)}</span></div>
      <div class="acts"><${Act} class="quiet" ask=${`Make a new password for ${g.name}? The old one stops working.`} run=${async () => setOpen({ made: await seller(`/gyms/${g.id}/password`, {}), name: g.name })}>New password<//>
      <${Act} class=${g.active ? 'danger' : 'quiet'} ask=${g.active ? `Turn ${g.name} off? Its owner and members cannot sign in until you turn it on again. Nothing is deleted.` : null} run=${() => seller('/gyms/' + g.id, { active: !g.active }, 'PATCH').then(load)} done=${g.active ? 'Gym turned off' : 'Gym turned on'}>${g.active ? 'Turn off' : 'Turn on'}<//></div></div>`)}
      ${!gyms.length && html`<p class="pad soft" style="padding-top:16px">Add the first gym you have sold to.</p>`}</div>
    <${Act} class="danger" run=${() => seller('/logout', {}).then(() => setOut(true))}>Sign out<//>
    ${open && html`<${Dialog} title=${open.made ? open.name : 'Add gym'} close=${() => { setOpen(null); load(); }}>${open.made ? html`<${Password} r=${open.made} />` : html`<${Form} label="Add gym" onSave=${async (v) => setOpen({ made: await seller('/gyms', v), name: v.name })}>
      <label>Gym name<input name="name" required maxlength="50" /></label><label>Owner name<input name="owner_name" required maxlength="80" /></label><label>Owner's mobile number<input name="phone" type="tel" required /></label><//>`}<//>`}</main>`;
}
function App() {
  const [state, setState] = useState('load'), [hash, setHash] = useState(location.hash), [msg, setMsg] = useState(''), [gym, setGym] = useState({}), [ask, setAsk] = useState(null);
  confirmFirst = (text) => new Promise((r) => setAsk({ text, answer: (yes) => { setAsk(null); r(yes); } }));
  signedOut = () => setState('out');
  toast = (m) => { setMsg(m); clearTimeout(toast.t); toast.t = setTimeout(() => setMsg(''), 4500); };
  const loadGym = () => api('/settings').then((s) => { setGym(s); setState('in'); }, () => setState((x) => (x === 'load' ? 'offline' : x)));
  useEffect(() => { loadGym(); const f = () => { setHash(location.hash); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const extras = html`${ask && html`<${Confirm} ...${ask} />`}${msg && html`<div class="toast" role="status">${msg}</div>`}`;
  if (hash === '#platform') return html`<${Platform} />${extras}`;
  if (state === 'load') return null;
  if (state === 'offline') return html`<div class="login"><h1>No connection</h1><p style="margin-bottom:16px">The panel needs the internet to show your gym.</p><button onClick=${loadGym}>Try again</button></div>`;
  if (state === 'out') return html`<${Login} ok=${loadGym} />`;
  const [first, b = ''] = hash.slice(1).split('-');
  const a = first === 'today' ? '' : first;
  const page = a === 'members' && /^\d+$/.test(b) ? html`<${Member} key=${b} id=${b} />` : a === 'members' ? html`<${Members} key=${b} show=${b} />` : a === 'money' ? html`<${Money} />` : a === 'enquiries' ? html`<${Enquiries} />`
    : a === 'more' && b === 'door' ? html`<${Door} />` : a === 'more' ? html`<${More} gymChanged=${loadGym} />` : html`<${Today} />`;
  return html`<div class="shell"><nav aria-label="Main"><div class="brand">${gym.logo && html`<img src=${gym.logo} alt="" />`}${gym.name}</div>${TABS.map(([k, l, d]) => html`<a key=${k} href=${'#' + (k || 'today')} aria-current=${a === k ? 'page' : undefined}>${icon(d)}${l}</a>`)}</nav>
    <main><div class="gymbar">${gym.logo && html`<img src=${gym.logo} alt="" />`}${gym.name}</div>${page}</main>${extras}</div>`;
}
render(html`<${App} />`, document.getElementById('app'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}); // The panel still works without it.
