// The 3D view: the wrong way first, then the right way, over and over. The owner's panel and the member app both show this.
import { EXERCISES } from './exercises.js';
import { createStage } from './figure.js';

const CSS = `.w3{--stage:#e6e8ed;--faint:#5c5c61;position:relative;background:var(--stage);overflow:hidden}
@media(prefers-color-scheme:dark){.w3:not([data-mode=light]){--stage:#2b2c31;--faint:#b0b0b6}}
.w3[data-mode=dark]{--stage:#2b2c31;--faint:#b0b0b6}
.w3 canvas{display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab}.w3 canvas:active{cursor:grabbing}
.w3 p{position:absolute;top:12px;left:0;right:0;margin:0;text-align:center;font-size:14px;color:var(--faint);pointer-events:none;transition:opacity .4s}
.w3 div{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100% - 24px);display:flex;align-items:center;gap:9px;padding:9px 18px 9px 11px;border-radius:24px;font-size:16px;font-weight:600;line-height:1.25;color:#fff;background:#1c7a35;pointer-events:none;transition:background .25s}
.w3 div.bad{background:#c9251a}.w3 svg{width:24px;height:24px;flex:none;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}`;
const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const CROSS = icon('M6.500 6.500l11 11M17.500 6.500l-11 11'), TICK = icon('M5 12.500l4.700 4.700L19 7.500');

/** Fills `box` with the moving figure and returns a function that shuts it down. Throws where 3D is not available. */
export function mountPlayer(box, id, mode) {
  const ex = EXERCISES.find((e) => e.id === id), { bad: mistake, good } = ex.wrong;
  if (!document.getElementById('w3css')) document.head.append(Object.assign(document.createElement('style'), { id: 'w3css', textContent: CSS }));
  box.classList.add('w3'); if (mode) box.dataset.mode = mode;
  box.innerHTML = '<canvas role="img"></canvas><p>Drag to turn</p><div aria-hidden="true"></div>';
  const canvas = box.querySelector('canvas'), label = box.querySelector('div');
  canvas.setAttribute('aria-label', `3D figure doing: ${ex.name}. Wrong: ${mistake}. Right: ${good}.`);
  const say = (bad) => { label.className = bad ? 'bad' : ''; label.innerHTML = `${bad ? CROSS : TICK}<span>${bad ? 'Wrong' : 'Right'}: ${bad ? mistake : good}</span>`; };
  let stage;
  try { stage = createStage(canvas, { top: 32, bottom: 60, onChange: say }); } catch (e) { box.replaceChildren(); throw e; }
  canvas.addEventListener('pointerdown', () => { box.querySelector('p').style.opacity = 0; });
  stage.show(ex);
  return () => { stage.stop(); box.replaceChildren(); };
}
