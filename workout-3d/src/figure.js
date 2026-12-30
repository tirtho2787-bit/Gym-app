// The 3D stage: athlete, equipment, light and camera. Used by player.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { POS, TRI } from './body.js';
import { moment, wrongPose } from './exercises.js';
import { BONES, V, solve, weights } from './rig.js';

const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
const arm = (along, front, out = 0) => [.185 + (along + out) * Math.SQRT1_2, 1.43 - (along - out) * Math.SQRT1_2, front];
// Where each muscle sits on the resting body: centre, size.
const MUSCLES = {
  Quads: [[[.108, .73, .075], [.062, .19, .06]]], Hamstrings: [[[.098, .70, -.075], [.062, .17, .05]]], Glutes: [[[.08, .92, -.115], [.095, .095, .075]]],
  'Lower back': [[[.035, 1.10, -.09], [.06, .13, .05]]], Lats: [[[.125, 1.27, -.085], [.075, .14, .08]]], 'Upper back': [[[.06, 1.40, -.11], [.12, .10, .06]]],
  Chest: [[[.08, 1.35, .10], [.095, .07, .06]]], Abs: [[[.0, 1.13, .095], [.075, .16, .05]]],
  'Front shoulders': [[[.205, 1.43, .045], [.06, .065, .05]]], 'Side shoulders': [[[.24, 1.44, -.01], [.055, .07, .06]]],
  Knees: [[[.1, .5, .03], [.075, .09, .075]]], Neck: [[[0, 1.525, -.03], [.075, .075, .08]]], Elbows: [[arm(.29, 0), [.075, .075, .07]]],
  Biceps: [[arm(.155, .035), [.075, .075, .04]]], Triceps: [[arm(.15, -.055), [.08, .08, .042]]],
};
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function makeBody(colors) {
  const g = new THREE.BufferGeometry(), raw = new Int16Array(bytes(POS)), n = raw.length / 3;
  const pos = Float32Array.from(raw, (v) => v / 32767 * 2), idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) weights(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).forEach(([b, w], k) => { idx[i * 4 + k] = b; wt[i * 4 + k] = w; });
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(wt, 4));
  g.setAttribute('rest', new THREE.BufferAttribute(pos.slice(), 3)); g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(TRI)), 1)); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ roughness: .62, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, colors);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rest; attribute float glow; varying vec3 vRest; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest; vGlow = glow;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vGlow; uniform vec3 uSkin, uHot, uShorts, uTop, uShoe, uSole;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ax = abs(vRest.x), e = fwidth(vRest.y) + .0008;
        vec3 c = mix(uSkin, uHot, smoothstep(.08, .75, vGlow));
        float hem = .69 + .03 * smoothstep(.04, .17, ax);
        float shorts = smoothstep(hem - e, hem + e, vRest.y) * (1. - smoothstep(1.005 - e, 1.005 + e, vRest.y)) * (1. - step(.24, ax));
        c = mix(c, mix(uShorts, uHot, .5 * smoothstep(.1, .8, vGlow)), shorts);
        float strap = .155 - .05 * smoothstep(1.30, 1.47, vRest.y), neck = 1.485 - .10 * (1. - smoothstep(.0, .10, ax)) * step(0., vRest.z);
        float top = smoothstep(1.005 - e, 1.005 + e, vRest.y) * (1. - smoothstep(neck - e, neck + e, vRest.y)) * (1. - smoothstep(strap - .003, strap + .003, ax - .02 * (1. - smoothstep(1.15, 1.3, vRest.y))));
        c = mix(c, mix(uTop, uHot, smoothstep(.1, .8, vGlow)), top);
        c = mix(uShoe, c, smoothstep(.105 - e, .105 + e, vRest.y));
        c = mix(uSole, c, smoothstep(.022 - e, .022 + e, vRest.y));
        diffuseColor.rgb = c;`);
  };
  const mesh = new THREE.SkinnedMesh(g, m), bones = BONES.map(() => new THREE.Bone());
  bones.forEach((b) => mesh.add(b));
  const rest = solve({ pelvis: V(0, .96, 0), lean: 0, foot: { at: V(.1, .085, -.01), out: 0, pole: V(0, 0, 1) }, hand: { grip: false, at: V(.57, 1.04, -.01), dir: V(1, -1, 0), palm: V(-1, -1, 0), pole: V(0, 0, -1) } });
  mesh.bind(new THREE.Skeleton(bones, BONES.map((b) => { const p = rest.bones[b].rest; return new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z); })), new THREE.Matrix4());
  mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, bones, light(names) {
    const glow = g.attributes.glow;
    for (let i = 0; i < n; i++) {
      const x = Math.abs(pos[i * 3]), y = pos[i * 3 + 1], z = pos[i * 3 + 2]; let v = 0;
      names.forEach((name, k) => MUSCLES[name].forEach(([c, r]) => { const d = Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]); v = Math.max(v, (1 - step(.75, 1.25, d)) * (k ? .62 : 1)); }));
      glow.setX(i, v);
    }
    glow.needsUpdate = true;
  } };
}

function makeGear() {
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9bec6, metalness: .75, roughness: .32 }), rubber = new THREE.MeshStandardMaterial({ color: 0x26272b, roughness: .7 }), pad = new THREE.MeshStandardMaterial({ color: 0x33353b, roughness: .8 }), accent = new THREE.MeshStandardMaterial({ color: 0x0071e3, roughness: .55 });
  const add = (group, geo, mat, x = 0, y = 0, z = 0, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = m.receiveShadow = true; group.add(m); return m; };
  const rod = (r, l) => new THREE.CylinderGeometry(r, r, l, 28), disc = (r, w) => { const c = w * .22, g = new THREE.LatheGeometry([[.02, -w / 2], [r - c, -w / 2], [r, -w / 2 + c], [r, w / 2 - c], [r - c, w / 2], [.02, w / 2]].map((p) => new THREE.Vector2(...p)), 48); return g; };
  const Q = Math.PI / 2, barbell = new THREE.Group();
  add(barbell, rod(.0145, 1.9), steel, 0, 0, 0, 0, Q);
  for (const s of [-1, 1]) { add(barbell, rod(.025, .36), steel, s * .77, 0, 0, 0, Q); add(barbell, disc(.215, .05), rubber, s * .64, 0, 0, 0, Q); add(barbell, disc(.15, .035), accent, s * .69, 0, 0, 0, Q); add(barbell, rod(.034, .03), steel, s * .73, 0, 0, 0, Q); }
  const dumbbell = () => { const g = new THREE.Group(); add(g, rod(.015, .16), steel); for (const s of [-1, 1]) { add(g, disc(.058, .055), rubber, 0, s * .085); add(g, disc(.047, .02), accent, 0, s * .12); } return g; };
  const bench = new THREE.Group(); add(bench, new THREE.CapsuleGeometry(.05, 1.12, 6, 20), pad, 0, .37, -.26, Q).scale.set(2.8, 1, 1); for (const z of [.18, -.68]) { add(bench, new THREE.BoxGeometry(.05, .32, .05), steel, 0, .18, z); add(bench, new THREE.BoxGeometry(.44, .035, .06), rubber, 0, .018, z); }
  const rack = new THREE.Group(); add(rack, rod(.017, 1.5), steel, 0, 2.25, 0, 0, Q); for (const s of [-1, 1]) { add(rack, new THREE.BoxGeometry(.06, 2.32, .06), pad, s * .75, 1.16, 0); add(rack, new THREE.BoxGeometry(.07, .05, .9), pad, s * .75, .025, 0); }
  return { barbell, bench, rack, dumbbells: [dumbbell(), dumbbell()] };
}

export function createStage(canvas, { still = false, top = 0, bottom = 0, onChange = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, .1, 30);
  const sky = new THREE.HemisphereLight(0xffffff, 0x8d8d98, 1.7), key = new THREE.DirectionalLight(0xffffff, 2.5), rim = new THREE.DirectionalLight(0xbfd8ff, 1.3);
  key.position.set(1.8, 4, 2.6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.bias = -.0004; key.shadow.normalBias = .012;
  Object.assign(key.shadow.camera, { left: -1.7, right: 1.7, top: 1.9, bottom: -1.7, near: .5, far: 9 }); rim.position.set(-2.5, 2.5, -3);
  scene.add(sky, key, rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 48), new THREE.ShadowMaterial({ opacity: .2 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const colors = Object.fromEntries(Object.entries({ uSkin: 0xc9ccd4, uHot: 0xff4b2b, uShorts: 0x2b2d33, uTop: 0x6d7482, uShoe: 0xf3f4f6, uSole: 0x3a3c42 }).map(([k, c]) => [k, { value: new THREE.Color(c) }]));
  const body = makeBody(colors), gear = makeGear();
  scene.add(body.mesh, gear.barbell, gear.bench, gear.rack, ...gear.dumbbells);
  const orbit = new OrbitControls(camera, canvas); orbit.enablePan = false; orbit.enableZoom = false; orbit.enableDamping = true; orbit.minPolarAngle = .5; orbit.maxPolarAngle = 1.62;

  let ex, time = 0, bad = null, last = 0, dirty = true, visible = true;
  orbit.addEventListener('change', () => { dirty = true; });
  function pose(k, w = 0) {
    const { bones, info } = solve(wrongPose(ex, k, w));
    body.bones.forEach((b, i) => { b.position.copy(bones[BONES[i]].pos); b.quaternion.copy(bones[BONES[i]].rot); });
    if (ex.gear === 'barbell') gear.barbell.position.copy(info.grip.L).add(info.grip.R).multiplyScalar(.5);
    if (ex.gear === 'dumbbells') ['L', 'R'].forEach((s, i) => { gear.dumbbells[i].position.copy(info.grip[s]); gear.dumbbells[i].quaternion.setFromUnitVectors(V(0, 1, 0), info.axis[s]); });
    dirty = true;
  }
  /** Red marks the part a mistake hurts, green marks the muscles that good form works. */
  function mark(wrong) {
    if (wrong === bad) return;
    bad = wrong; colors.uHot.value.set(bad ? 0xff2d1c : 0x22b455); body.light(bad ? [ex.wrong.spot].filter(Boolean) : ex.works); onChange(bad); dirty = true;
  }
  function frameCamera() {
    const [turn, tilt, size] = ex.view, a = turn * Math.PI / 180, t = tilt * Math.PI / 180, wide = Math.max(1, .86 / camera.aspect), d = (size * wide) / Math.tan(camera.fov * Math.PI / 360) * 1.12;
    orbit.target.set(0, ex.aim ?? size * .98, 0);
    camera.position.set(Math.sin(a) * Math.cos(t) * d, orbit.target.y + Math.sin(t) * d, Math.cos(a) * Math.cos(t) * d); orbit.update(); dirty = true;
  }
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(w, h, false); // Fit the figure between the hint and the buttons, but draw the floor across the whole view.
    const room = h - top - bottom; camera.aspect = w / room; camera.setViewOffset(w, room, 0, -top, w, h); camera.updateProjectionMatrix(); if (ex) frameCamera();
  }
  const watch = [new ResizeObserver(size), new IntersectionObserver(([e]) => { visible = e.isIntersecting; })];
  watch.forEach((o) => o.observe(canvas));
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!ex || !visible) return;
    if (!still) { time += dt; const m = moment(ex, time); mark(m.bad); pose(m.k, m.w); }
    orbit.update();
    if (dirty) { renderer.render(scene, camera); dirty = false; }
  });
  return {
    show(next) { ex = next; time = 0; bad = null; mark(!still); gear.barbell.visible = ex.gear === 'barbell'; gear.bench.visible = !!ex.bench; gear.rack.visible = ex.gear === 'rack'; gear.dumbbells.forEach((d) => { d.visible = ex.gear === 'dumbbells'; }); pose(0); size(); frameCamera(); },
    /** For still pictures: any point of the rep, with or without the mistake. */
    at(k, w = 0) { mark(w > 0); pose(k, w); },
    look(turnDeg) { ex = { ...ex, view: [turnDeg, ex.view[1], ex.view[2]] }; frameCamera(); },
    draw() { renderer.render(scene, camera); },
    stop() { renderer.setAnimationLoop(null); watch.forEach((o) => o.disconnect()); orbit.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
  };
}
