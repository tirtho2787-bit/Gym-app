// Puts the athlete in a pose. A pose says where the hips, hands and feet are; the elbows and knees are worked out from that,
// so hands stay on the bar and feet stay on the floor.
import { Matrix4, Quaternion, Vector3 } from 'three';

export const V = (x, y, z) => new Vector3(x, y, z);
const S = Math.SQRT1_2;
export const REST = {
  pelvis: V(0, .96, 0), spine: V(0, 1.08, 0), chest: V(0, 1.22, -.01), head: V(0, 1.5, -.01),
  shoulder: V(.185, 1.43, -.01), armDir: V(S, -S, 0), palm: V(-S, -S, 0), hip: V(.095, .93, 0), knee: V(.1, .505, .01), ankle: V(.1, .085, -.01),
};
export const UPPER = .29, FORE = .26, THIGH = REST.hip.distanceTo(REST.knee), SHIN = REST.knee.distanceTo(REST.ankle), GRIP = .095;
export const BONES = ['pelvis', 'spine', 'chest', 'head', ...['L', 'R'].flatMap((s) => ['armTop', 'armLow', 'foreTop', 'foreLow', 'hand', 'fingers', 'thigh', 'shin', 'foot'].map((b) => b + s))];
const flip = (v, side) => V(v.x * side, v.y, v.z);
const rad = (d) => (d * Math.PI) / 180;
const pitch = (deg) => new Quaternion().setFromAxisAngle(V(1, 0, 0), rad(deg));

/** The turn that takes one direction and its side reference to another. */
const basis = (dir, ref) => { const x = dir.clone().normalize(), z = ref.clone().addScaledVector(x, -ref.dot(x)).normalize(); return new Matrix4().makeBasis(x, z.clone().cross(x), z); };
const turn = (d0, r0, d1, r1) => new Quaternion().setFromRotationMatrix(basis(d1, r1).multiply(basis(d0, r0).invert()));

/** Where the elbow or knee goes. `miss` is how far the target is out of reach. */
export function bend(root, target, pole, a, b) {
  const d = target.clone().sub(root), far = d.length(), len = Math.min(Math.max(far, Math.abs(a - b) + .001), a + b - .0005);
  d.divideScalar(far || 1);
  const along = (a * a - b * b + len * len) / (2 * len), up = Math.sqrt(Math.max(0, a * a - along * along));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return { mid: root.clone().addScaledVector(d, along).addScaledVector(p, up), end: root.clone().addScaledVector(d, len), pole: p, miss: Math.abs(far - len) };
}

/** Returns where each bone is, plus the hands' grip points for the equipment. */
export function solve(pose) {
  const out = {}, info = { miss: 0, grip: {}, axis: {} };
  const put = (name, pos, rot, rest) => { out[name] = { pos, rot, rest }; };
  const p = pose.pelvis, qp = pitch(pose.lean), qs = pitch(pose.spine ?? pose.lean), qc = pitch(pose.chest ?? pose.spine ?? pose.lean), qh = pitch(pose.head ?? 0);
  const child = (at, q, from, to) => at.clone().add(to.clone().sub(from).applyQuaternion(q));
  const spine = child(p, qp, REST.pelvis, REST.spine), chest = child(spine, qs, REST.spine, REST.chest), head = child(chest, qc, REST.chest, REST.head);
  put('pelvis', p, qp, REST.pelvis); put('spine', spine, qs, REST.spine); put('chest', chest, qc, REST.chest); put('head', head, qh, REST.head);
  const frames = { chest: [chest, qc, REST.chest], head: [head, qh, REST.head] };
  info.frame = (name, at) => child(frames[name][0], frames[name][1], frames[name][2], at);
  info.turnOf = (name, v) => v.clone().applyQuaternion(frames[name][1]);
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    // arm
    const h = pose['hand' + s] ?? pose.hand, sh0 = flip(REST.shoulder, side), d0 = flip(REST.armDir, side), palm0 = flip(REST.palm, side), back = V(0, 0, -1);
    const local = (v) => (h.in ? info.turnOf(h.in, flip(v, side)) : flip(v, side));
    const dir = local(h.dir).normalize(), palm = local(h.palm);
    const at = h.in ? info.frame(h.in, flip(h.at, side)) : flip(h.at, side);
    const target = h.grip === false ? at : at.clone().addScaledVector(dir, -GRIP).addScaledVector(palm.clone().normalize(), -.022);
    const shoulder = child(chest, qc, REST.chest, sh0).add(V(0, pose.shrug ?? 0, 0));
    const arm = bend(shoulder, target, local(h.pole), UPPER, FORE);
    info.miss = Math.max(info.miss, arm.miss);
    const up = arm.mid.clone().sub(shoulder).normalize(), fore = arm.end.clone().sub(arm.mid).normalize();
    const el0 = sh0.clone().addScaledVector(d0, UPPER), wr0 = el0.clone().addScaledVector(d0, FORE);
    const full = turn(d0, back, up, arm.pole), swing = new Quaternion().setFromUnitVectors(d0.clone().applyQuaternion(qc), up).multiply(qc);
    // The top of the arm keeps the chest's roll and the elbow end takes the elbow's, which spreads the twist.
    put('armTop' + s, shoulder, swing.clone().slerp(full, .3), sh0); put('armLow' + s, shoulder, full, sh0);
    const qHand = turn(d0, palm0, dir, palm), qFore = turn(d0, back, fore, arm.pole.clone().addScaledVector(fore, -arm.pole.dot(fore)).lengthSq() > 1e-4 ? arm.pole : back);
    const roll = new Quaternion().setFromUnitVectors(dir, fore).multiply(qHand);
    put('foreTop' + s, arm.mid, qFore, el0); put('foreLow' + s, arm.mid, qFore.clone().slerp(roll, .75), el0);
    put('hand' + s, arm.end, qHand, wr0);
    const kn0 = wr0.clone().addScaledVector(d0, .095), kn = child(arm.end, qHand, wr0, kn0), axis = dir.clone().cross(palm).normalize();
    put('fingers' + s, kn, new Quaternion().setFromAxisAngle(axis, rad(h.curl ?? 105)).multiply(qHand), kn0);
    info.grip[s] = arm.end.clone().addScaledVector(dir, GRIP).addScaledVector(palm.clone().normalize(), .022); info.axis[s] = axis;
    // leg
    const f = pose['foot' + s] ?? pose.foot, hip0 = flip(REST.hip, side), kne0 = flip(REST.knee, side), an0 = flip(REST.ankle, side);
    const hip = child(p, qp, REST.pelvis, hip0), ankle = f.hang ? hip.clone().add(flip(f.at, side)) : flip(f.at, side);
    const leg = bend(hip, ankle, flip(f.pole ?? V(.12, 0, 1), side), THIGH, SHIN);
    info.miss = Math.max(info.miss, leg.miss);
    const fwd = V(0, 0, 1);
    put('thigh' + s, hip, turn(kne0.clone().sub(hip0), fwd, leg.mid.clone().sub(hip), leg.pole), hip0);
    put('shin' + s, leg.mid, turn(an0.clone().sub(kne0), fwd, leg.end.clone().sub(leg.mid), leg.pole), kne0);
    put('foot' + s, leg.end, new Quaternion().setFromAxisAngle(V(0, 1, 0), rad((f.out ?? 8) * side)).multiply(pitch(f.tip ?? 0)), an0);
    info['knee' + s] = leg.mid; info['elbow' + s] = arm.mid; info['ankle' + s] = leg.end; info['shoulder' + s] = shoulder;
  }
  return { bones: out, info };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Which bones move a point of the resting body, as [bone index, share] pairs. */
export function weights(x, y, z) {
  const w = new Map(), add = (n, v) => v > 1e-4 && w.set(n, (w.get(n) ?? 0) + v);
  const s = x >= 0 ? 'L' : 'R', ax = Math.abs(x);
  const rx = ax - REST.shoulder.x, ry = y - REST.shoulder.y, along = (rx - ry) * S, off = Math.hypot((rx + ry) * S, z + .01);
  const arm = smooth(-.045, .06, along) * (1 - smooth(.075, .115, off + Math.max(0, .04 - along) * .5)) + (along > .3 && y < 1.3 && ax > .32 ? 1 : 0);
  const a = Math.min(1, arm);
  if (a > 0) {
    const e = smooth(UPPER - .045, UPPER + .045, along), h = smooth(UPPER + FORE - .025, UPPER + FORE + .02, along), k = smooth(UPPER + FORE + .08, UPPER + FORE + .105, along);
    const low = smooth(.02, UPPER * .75, along), tw = smooth(UPPER + .05, UPPER + FORE - .02, along);
    add('armTop' + s, a * (1 - e) * (1 - low)); add('armLow' + s, a * (1 - e) * low);
    add('foreTop' + s, a * e * (1 - h) * (1 - tw)); add('foreLow' + s, a * e * (1 - h) * tw);
    add('hand' + s, a * h * (1 - k)); add('fingers' + s, a * h * k);
  }
  const rest = 1 - a, leg = 1 - smooth(.84, .985, y);
  const mid = smooth(-.02, .02, x);
  for (const [t, share] of [['L', mid], ['R', 1 - mid]]) {
    const l = rest * leg * share;
    if (l <= 0) continue;
    const k = 1 - smooth(.455, .555, y), f = 1 - smooth(.07, .12, y);
    add('thigh' + t, l * (1 - k)); add('shin' + t, l * k * (1 - f)); add('foot' + t, l * k * f);
  }
  const body = rest * (1 - leg), sp = smooth(1.0, 1.12, y), ch = smooth(1.12, 1.28, y), hd = smooth(1.47, 1.58, y);
  add('pelvis', body * (1 - sp)); add('spine', body * sp * (1 - ch)); add('chest', body * ch * (1 - hd)); add('head', body * hd);
  const top = [...w].sort((p, q) => q[1] - p[1]).slice(0, 4), sum = top.reduce((n, p) => n + p[1], 0);
  return top.map(([n, v]) => [BONES.indexOf(n), v / sum]);
}
