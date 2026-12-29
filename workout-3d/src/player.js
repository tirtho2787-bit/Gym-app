// The 3D view with its buttons. The owner's panel and the member app both show this.
import { EXERCISES } from './exercises.js';
import { createStage } from './figure.js';

const CSS = `.w3{--stage:#e6e8ed;--pill:#fff;--text:#0066d6;--on:#000;--onText:#fff;--faint:#5c5c61;position:relative;background:var(--stage);overflow:hidden;font-size:15px}
@media(prefers-color-scheme:dark){.w3:not([data-mode=light]){--stage:#2b2c31;--pill:#17171a;--text:#6db4ff;--on:#fff;--onText:#000;--faint:#b0b0b6}}
.w3[data-mode=dark]{--stage:#2b2c31;--pill:#17171a;--text:#6db4ff;--on:#fff;--onText:#000;--faint:#b0b0b6}
.w3 canvas{display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab}.w3 canvas:active{cursor:grabbing}
.w3 p{position:absolute;top:12px;left:0;right:0;margin:0;text-align:center;font-size:14px;color:var(--faint);pointer-events:none;transition:opacity .4s}
.w3 div{position:absolute;inset:auto 12px 12px;display:flex;justify-content:space-between;align-items:center;pointer-events:none}
.w3 button{pointer-events:auto;font:inherit;font-weight:600;text-align:center;border:0;cursor:pointer;min-width:74px;min-height:44px;padding:0 14px;border-radius:22px;background:var(--pill);color:var(--text);-webkit-tap-highlight-color:transparent}
.w3 button[aria-pressed=true]{background:var(--on);color:var(--onText)}
.w3 button.play{min-width:50px;width:50px;height:50px;padding:0;border-radius:50%;background:#0071e3;color:#fff;display:grid;place-items:center}.w3 svg{width:23px;height:23px;fill:currentColor}
.w3 button:focus-visible{outline:3px solid var(--text);outline-offset:2px}`;
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/></svg>';
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.300v13.400c0 .9 1 1.400 1.700.9l9.600-6.700c.6-.4.6-1.400 0-1.800L9.700 4.400C9 3.900 8 4.400 8 5.300z"/></svg>';

/** Fills `box` with the moving figure and returns a function that shuts it down. Throws where 3D is not available. */
export function mountPlayer(box, id, mode) {
  const ex = EXERCISES.find((e) => e.id === id);
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, slow = false;
  if (!document.getElementById('w3css')) document.head.append(Object.assign(document.createElement('style'), { id: 'w3css', textContent: CSS }));
  box.classList.add('w3'); if (mode) box.dataset.mode = mode;
  box.innerHTML = '<canvas role="img"></canvas><p>Drag to turn</p><div><button type="button" class="slow">Slow</button><button type="button" class="play"></button><button type="button" class="reset">Reset</button></div>';
  const at = (s) => box.querySelector(s), canvas = at('canvas');
  canvas.setAttribute('aria-label', `3D figure doing: ${ex.name}`);
  let stage;
  try { stage = createStage(canvas, { still: !playing, top: 32, bottom: 62 }); } catch (e) { box.replaceChildren(); throw e; }
  const draw = () => { at('.play').innerHTML = playing ? PAUSE : PLAY; at('.play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); at('.slow').setAttribute('aria-pressed', slow); };
  at('.play').onclick = () => { playing = !playing; stage.play(playing); draw(); };
  at('.slow').onclick = () => { slow = !slow; stage.speed(slow ? 0.4 : 1); draw(); };
  at('.reset').onclick = () => stage.turn();
  canvas.addEventListener('pointerdown', () => { at('p').style.opacity = 0; });
  stage.show(ex); draw();
  return () => { stage.stop(); box.replaceChildren(); };
}
