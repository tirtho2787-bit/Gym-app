// Checks each exercise through a whole rep: nothing out of reach, nothing under the floor, no sudden jumps.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXERCISES, moment, wrongPose } from './src/exercises.js';
import { solve } from './src/rig.js';
for (const ex of EXERCISES) for (const w of [0, .5, 1]) test(`${ex.name}, ${w * 100}% wrong`, () => {
  let before;
  for (let i = 0; i <= 40; i++) {
    const { bones, info } = solve(wrongPose(ex, i / 40, w)), at = `at ${i / 40}`;
    assert.ok(info.miss < .012, `${at}: a hand or foot is ${(info.miss * 100).toFixed(1)} cm out of reach`);
    for (const [n, b] of Object.entries(bones)) {
      assert.ok([...b.pos.toArray(), ...b.rot.toArray()].every(Number.isFinite), n);
      assert.ok(b.pos.y > .04, `${at}: ${n} is under the floor (${b.pos.y.toFixed(3)})`);
      if (before) { assert.ok(b.pos.distanceTo(before[n].pos) < .08, `${at}: ${n} jumps`); assert.ok(b.rot.angleTo(before[n].rot) < .5, `${at}: ${n} spins ${b.rot.angleTo(before[n].rot).toFixed(2)}`); }
    }
    for (const s of 'LR') if (ex.gear === 'barbell') assert.ok(info.grip[s].y > .2, 'the plates would go through the floor');
    before = bones;
  }
});

test('the wrong way comes first, then the right way, with no jump between them', () => {
  for (const ex of EXERCISES) {
    const len = (ex.down + ex.up + .6) * 4, half = len / 2;
    assert.ok(moment(ex, .1).bad && moment(ex, half - .1).bad && !moment(ex, half + .1).bad && !moment(ex, len - .1).bad, ex.name);
    let before;
    for (let t = 0; t < len * 1.2; t += 1 / 60) {
      const m = moment(ex, t), { bones } = solve(wrongPose(ex, m.k, m.w));
      if (before) for (const n in bones) assert.ok(bones[n].pos.distanceTo(before[n].pos) < .06, `${ex.name}: ${n} jumps at ${t.toFixed(2)} s`);
      before = bones;
    }
  }
});
