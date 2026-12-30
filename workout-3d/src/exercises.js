// The 12 exercises. `pose(k)` gives the body at any point of a rep: k is 0 at the start and 1 at the far end of the movement.
// `wrong` is the usual mistake, shown first: what it is, what to do instead, the body part that suffers, how it changes the pose, and how far the rep goes.
import { V } from './rig.js';
const mix = (a, b, k) => a + (b - a) * k;
/** A smooth path through three values: start, halfway, end. */
const via = (a, m, b, k) => a * (1 - k) * (1 - 2 * k) + 4 * m * k * (1 - k) + b * k * (2 * k - 1);
const sin = (d) => Math.sin((d * Math.PI) / 180), cos = (d) => Math.cos((d * Math.PI) / 180);
const STAND = { at: V(.12, .085, -.01), out: 10 };
const UP = V(0, 1, 0), DOWN = V(0, -1, 0), FRONT = V(0, 0, 1), BACK = V(0, 0, -1);
/** Height of the deadlift bar through the lift, which keeps the arms straight. */
const BAR = [.225, .26, .305, .355, .415, .48, .555, .63, .706, .773, .82];
const upright = () => ({ pelvis: V(0, .95, 0), lean: 2, spine: 1, chest: -1, head: 0, foot: STAND });

export const EXERCISES = [
  { id: 'squat', name: 'Barbell squat', part: 'Legs', works: ['Quads', 'Glutes'], gear: 'barbell', view: [38, 8, 1.02], aim: .92, down: 1.5, up: 1.1,
    tips: ['Keep your heels on the floor.', 'Let your knees follow your toes.', 'Go down until your thighs are level.'],
    wrong: { bad: 'Knees fall inwards', good: 'Knees follow your toes', spot: 'Knees', spoil: (p, k, w) => { p.foot = { ...p.foot, pole: V(mix(.36, -.5, w * k), 0, 1) }; } },
    pose: (k) => ({ pelvis: V(0, via(.945, .73, .52, k), via(0, -.14, -.21, k)), lean: via(4, 24, 30, k), spine: via(3, 27, 35, k), chest: via(3, 29, 38, k), head: via(0, 8, 10, k),
      foot: { at: V(.17, .085, -.01), out: 18, pole: V(.36, 0, 1) }, hand: { in: 'chest', at: V(.34, 1.445, -.125), dir: V(.1, 1, .0), palm: FRONT, pole: V(.25, -1, -.35) } }) },
  { id: 'deadlift', name: 'Deadlift', part: 'Back', works: ['Hamstrings', 'Glutes', 'Lower back'], gear: 'barbell', view: [74, 8, 1.08], aim: .84, down: 1.4, up: 1.3, lift: true,
    tips: ['Keep the bar close to your legs.', 'Keep your back flat all the way.', 'Push the floor away, then stand tall.'],
    wrong: { bad: 'Rounded back', good: 'Flat back', spot: 'Lower back', spoil: (p, k, w) => { const a = w * (1 - k); p.lean -= 10 * a; p.spine += 14 * a; p.chest += 34 * a; p.head += 34 * a; p.pelvis.y += .05 * a; } },
    pose: (k) => { const at = Math.min(9, Math.floor(k * 10)), y = mix(BAR[at], BAR[at + 1], k * 10 - at); return { pelvis: V(0, via(.615, .80, .95, k), via(-.29, -.32, -.02, k)), lean: via(58, 52, 1, k), spine: via(62, 53, 0, k), chest: via(63, 52, -3, k), head: via(28, 22, 0, k),
      foot: { at: V(.12, .085, -.05), out: 10 }, hand: { at: V(.27, y, via(.105, .10, .12, k)), dir: DOWN, palm: BACK, pole: V(.5, 0, -1) } }; } },
  { id: 'bench', name: 'Bench press', part: 'Chest', works: ['Chest', 'Triceps', 'Front shoulders'], gear: 'barbell', bench: true, view: [52, 18, 1.08], aim: .62, down: 1.4, up: 1,
    tips: ['Keep your feet flat and still.', 'Touch the bar lightly to your chest.', 'Press up and slightly back.'],
    wrong: { bad: 'Hips lift off the bench', good: 'Hips stay on the bench', spot: 'Lower back', spoil: (p, k, w) => { const a = w * Math.min(1, k * 1.6); p.pelvis.y += .1 * a; p.lean -= 22 * a; p.spine -= 22 * a; } },
    pose: (k) => ({ pelvis: V(0, .535, .13), lean: -90, spine: -88, chest: -86, head: -88, foot: { at: V(.24, .085, .52), out: 14, pole: V(.2, 1, .6) },
      hand: { at: V(.37, mix(1.125, .715, k), mix(-.33, -.24, k)), dir: UP, palm: FRONT, pole: V(.9, -.9, .55) } }) },
  { id: 'press', name: 'Overhead press', part: 'Shoulders', works: ['Front shoulders', 'Side shoulders', 'Triceps'], gear: 'barbell', view: [66, 4, 1.12], aim: 1.13, down: 1.4, up: 1.1, lift: true,
    tips: ['Squeeze your glutes and brace.', 'Move your head back as the bar passes.', 'Finish with the bar over your heels.'],
    wrong: { bad: 'Leaning back', good: 'Body straight, belly tight', spot: 'Lower back', spoil: (p, k, w) => { const a = w * k; p.pelvis.z += .07 * a; p.lean -= 6 * a; p.spine -= 20 * a; p.chest -= 27 * a; p.head -= 10 * a; p.hand.at.z -= .1 * a; p.hand.at.y -= .03 * a; } },
    pose: (k) => ({ ...upright(), chest: via(-6, -7, 0, k), head: via(-6, -10, 2, k), shrug: mix(0, .035, k), hand: { at: V(.27, mix(1.46, 2.07, k), via(.15, .15, -.01, k)), dir: V(0, 1, -.05), palm: FRONT, pole: V(.35, -1, .25) } }) },
  { id: 'row', name: 'Bent-over row', part: 'Back', works: ['Upper back', 'Lats', 'Biceps'], gear: 'barbell', view: [58, 8, 1.0], aim: .78, down: 1.3, up: 1, lift: true,
    tips: ['Hold your back flat and still.', 'Pull the bar to your belly.', 'Squeeze your shoulder blades together.'],
    wrong: { bad: 'Swinging your body up', good: 'Body still, only arms move', spot: 'Lower back', spoil: (p, k, w) => { const a = w * k; p.lean -= 26 * a; p.spine -= 30 * a; p.chest -= 32 * a; p.head -= 24 * a; p.pelvis.z += .09 * a; p.pelvis.y += .05 * a; p.hand.at.y += .13 * a; p.hand.at.z += .02 * a; } },
    pose: (k) => ({ pelvis: V(0, .85, -.21), lean: 55, spine: 59, chest: 59, head: 34, foot: { at: V(.13, .085, -.02), out: 10 },
      hand: { at: V(.29, mix(.51, .80, k), mix(.22, .11, k)), dir: DOWN, palm: BACK, pole: V(.55, .6, -1) } }) },
  { id: 'pullup', name: 'Pull-up', part: 'Back', works: ['Lats', 'Upper back', 'Biceps'], gear: 'rack', view: [148, 2, 1.55], aim: 1.32, down: 1.6, up: 1.2, lift: true,
    tips: ['Start from straight arms.', 'Pull your elbows down to your ribs.', 'Lower yourself slowly, do not swing.'],
    wrong: { bad: 'Stopping halfway', good: 'Chin over the bar', spot: null, reach: .5 },
    pose: (k) => ({ pelvis: V(0, mix(1.165, 1.665, k), via(-.03, -.12, -.15, k)), lean: via(2, -5, -9, k), spine: via(1, -7, -12, k), chest: via(0, -10, -16, k), head: via(-2, -8, -12, k), shrug: mix(.05, 0, k),
      foot: { hang: true, at: V(.0, -.72, -.22), tip: 48 }, hand: { at: V(.34, 2.25, 0), dir: UP, palm: FRONT, pole: V(.6, -1, .1) } }) },
  { id: 'pushup', name: 'Push-up', part: 'Chest', works: ['Chest', 'Triceps', 'Front shoulders'], view: [58, 14, 1.06], aim: .34, down: 1.3, up: .9,
    tips: ['Keep one straight line from head to heels.', 'Point your elbows slightly back.', 'Lower until your chest is just above the floor.'],
    wrong: { bad: 'Hips drop down', good: 'One straight line', spot: 'Lower back', spoil: (p, k, w) => { const a = w * (1 - .55 * k); p.pelvis.y -= .12 * a; p.lean -= 20 * a; p.spine -= 17 * a; p.chest -= 5 * a; p.head -= 16 * a; } },
    pose: (k) => { const slope = mix(19, 4.2, k), y = .155, z = -.86, hip = .875; return { pelvis: V(0, y + hip * sin(slope), z + hip * cos(slope)), lean: 90 - slope, spine: 90 - slope, chest: 90 - slope, head: 78 - slope,
      foot: { at: V(.09, y, z), tip: 82, out: 0, pole: DOWN }, hand: { grip: false, at: V(.27, .05, .43), dir: V(-.12, 0, 1), palm: DOWN, pole: V(.8, 0, -1), curl: 0 } }; } },
  { id: 'lunge', name: 'Dumbbell lunge', part: 'Legs', works: ['Quads', 'Glutes'], gear: 'dumbbells', view: [62, 8, .98], aim: .86, down: 1.3, up: 1,
    tips: ['Take a long step.', 'Lower your back knee towards the floor.', 'Push up through your front heel.'],
    wrong: { bad: 'Leaning forward', good: 'Chest up', spot: 'Lower back', spoil: (p, k, w) => { const a = w * k; p.lean += 26 * a; p.spine += 34 * a; p.chest += 38 * a; p.head += 26 * a; p.pelvis.z -= .05 * a; p.hand.at.z += .24 * a; p.hand.at.y -= .03 * a; } },
    pose: (k) => { const y = mix(.83, .535, k); return { pelvis: V(0, y, mix(0, .02, k)), lean: 5, spine: 4, chest: 3, head: 2, footL: { at: V(.11, .085, .41), out: 4 }, footR: { at: V(.11, mix(.18, .205, k), -.45), tip: mix(42, 58, k), out: 2, pole: V(.03, -.25, 1) },
      hand: { at: V(.26, y - .155, .06), dir: DOWN, palm: V(-1, 0, 0), pole: V(.2, 0, -1) } }; } },
  { id: 'curl', name: 'Biceps curl', part: 'Arms', works: ['Biceps'], gear: 'dumbbells', view: [68, 5, .95], down: 1.3, up: .9, lift: true,
    tips: ['Keep your elbows by your sides.', 'Lift without swinging your body.', 'Lower the weight slowly.'],
    wrong: { bad: 'Swinging your back', good: 'Body still, elbows in', spot: 'Lower back', spoil: (p, k, w) => { const a = w * Math.sin(Math.PI * Math.min(1, k * .75)); p.pelvis.z += .06 * a; p.lean -= 6 * a; p.spine -= 17 * a; p.chest -= 21 * a; p.head -= 10 * a; p.hand.at.z -= .05 * a; p.hand.at.y += .03 * a; } },
    pose: (k) => { const t = mix(14, 138, k), dir = V(.06, -cos(t), sin(t)), palm = V(0, sin(t), cos(t)); return { ...upright(), hand: { grip: false, at: V(.24, 1.142, .015).addScaledVector(dir, .26), dir, palm, pole: BACK } }; } },
  { id: 'raise', name: 'Lateral raise', part: 'Shoulders', works: ['Side shoulders'], gear: 'dumbbells', view: [22, 5, 1.0], down: 1.5, up: 1, lift: true,
    tips: ['Bend your elbows a little.', 'Lift out to the side, to shoulder height.', 'Use a light weight and go slowly.'],
    wrong: { bad: 'Lifting too high', good: 'Stop at shoulder height', spot: 'Neck', reach: 1.42, spoil: (p, k, w) => { p.shrug = .045 * w * k; } },
    pose: (k) => { const t = mix(12, 86, k); return { ...upright(), hand: { grip: false, at: V(.185 + .53 * sin(t), 1.42 - .53 * cos(t), .07), dir: V(sin(t), -cos(t), .14), palm: V(-cos(t), -sin(t), 0), pole: V(0, .15, -1) } }; } },
  { id: 'triceps', name: 'Triceps extension', part: 'Arms', works: ['Triceps'], gear: 'dumbbells', view: [68, 5, 1.12], aim: 1.13, down: 1.4, up: 1,
    tips: ['Point your elbows at the ceiling.', 'Move only your forearms.', 'Do not arch your lower back.'],
    wrong: { bad: 'Elbows spread out', good: 'Elbows point up', spot: 'Elbows', spoil: (p, k, w) => { p.hand.pole.set(mix(.1, 1.6, w), .3, mix(1, .1, w)); p.hand.at.x += .06 * w * k; } },
    pose: (k) => { const t = mix(8, 118, k), dir = V(-.05, cos(t), -sin(t)); return { ...upright(), head: 5, shrug: .035, hand: { grip: false, at: V(.2, 1.745, .035).addScaledVector(dir, .258), dir, palm: V(-1, 0, 0), pole: V(.1, .3, 1) } }; } },
  { id: 'crunch', name: 'Crunch', part: 'Core', works: ['Abs'], view: [60, 16, .95], aim: .34, down: 1, up: 1.2, lift: true,
    tips: ['Keep your lower back on the floor.', 'Do not pull on your neck.', 'Breathe out as you curl up.'],
    wrong: { bad: 'Pulling your neck', good: 'Neck relaxed', spot: 'Neck', spoil: (p, k, w) => { const a = w * k; p.head += 42 * a; p.chest -= 14 * a; p.spine -= 6 * a; } },
    pose: (k) => ({ pelvis: V(0, .115, .1), lean: mix(-90, -86, k), spine: mix(-90, -72, k), chest: mix(-89, -48, k), head: mix(-86, -30, k), foot: { at: V(.13, .085, .52), out: 6, pole: V(.05, 1, .3) },
      hand: { in: 'head', grip: false, at: V(.15, 1.655, -.045), dir: V(-.55, .8, -.1), palm: V(-.8, -.55, .1), pole: V(1, .1, -.15), curl: 25 } }) },
];

/** The pose with the mistake mixed in. `w` is how much of it: 0 is good form, 1 is the full mistake. */
export function wrongPose(ex, k, w) {
  const p = ex.pose(k * mix(1, ex.wrong.reach ?? 1, w));
  ex.wrong.spoil?.(p, k, w);
  return p;
}

/** Where in the rep we are after `t` seconds: down, a short stop, up, a short stop. */
export function rep(ex, t) {
  const ease = (x) => .5 - Math.cos(Math.PI * x) / 2, first = ex.lift ? ex.up : ex.down, second = ex.lift ? ex.down : ex.up, a = .25, b = .35;
  const len = first + second + a + b, s = t % len;
  return s < first ? ease(s / first) : s < first + a ? 1 : s < first + a + second ? 1 - ease((s - first - a) / second) : 0;
}

export const REPS = 2; // of each kind, wrong first
/** The whole loop: the wrong way, then the right way. The mistake fades in and out while the figure is at the start of a rep. */
export function moment(ex, t) {
  const len = ex.down + ex.up + .6, half = len * REPS, s = t % (half * 2), bad = s < half, fade = (x) => Math.min(1, Math.max(0, x / .4));
  return { bad, k: rep(ex, s), w: bad ? fade(s) * fade(half - s) : 0 };
}
