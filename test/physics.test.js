import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL_R, POCKETS, TABLE_H, TABLE_W } from '../public/shared/constants.js';
import { createRack, makeBall, simulateShot } from '../public/shared/physics.js';

const DEG = 180 / Math.PI;
const near = (got, want, tolerance, label) =>
  assert.ok(Math.abs(got - want) <= tolerance, `${label}: got ${got.toFixed(2)}, want ${want} ±${tolerance}`);

function cutShot(cut, power, spinY = 0, gap = 500) {
  const c = cut / DEG;
  const cue = makeBall('cue', 'cue', 1000, TABLE_H / 2);
  const obj = makeBall('blue', 'blue', 1000 + gap + 2 * BALL_R * Math.cos(c), TABLE_H / 2 - 2 * BALL_R * Math.sin(c));
  const result = simulateShot([cue, obj], { angle: 0, power, spinX: 0, spinY });
  const at = result.frames.findIndex((f) => Math.hypot(f[1][0] - obj.x, f[1][1] - obj.y) > 60);
  const f = result.frames[at];
  return { angle: Math.atan2(obj.y - f[1][1], f[1][0] - obj.x) * DEG, result, obj };
}

test('object ball leaves along the line of centres at every power', () => {
  for (const power of [0.3, 0.6, 1]) {
    for (const cut of [0, 15, 30, 45, 60]) {
      // แรงเสียดทานระหว่างลูกเบี้ยวได้จริงไม่เกิน ~3 องศา
      near(cutShot(cut, power).angle, cut, 3, `power ${power} cut ${cut}`);
    }
  }
});

test('straight shots: stun stops, follow runs on, screw comes back', () => {
  const travel = (spinY) => {
    // วัด 0.7 วินาทีหลังกระทบ ก่อนลูกเป้าเด้งกลับมาชน
    const { result } = cutShot(0, 0.6, spinY, 200);
    return result.frames[50][0][0] - 1200;
  };
  assert.ok(travel(1) > 300, 'follow');
  assert.ok(travel(-1) < -150, 'screw');
  assert.ok(Math.abs(travel(-0.15)) < 250, 'stun');
});

test('rolling half-ball hit deflects the cue ball about 34 degrees', () => {
  const { result } = cutShot(30, 0.35, 0.8, 500);
  const last = result.frames.findIndex((f) => f[0][0] > 2100);
  const a = result.frames[last - 6][0];
  const b = result.frames[last][0];
  near(Math.atan2(b[1] - a[1], b[0] - a[0]) * DEG, 33.7, 5, 'cue ball deflection');
});

test('plain ball comes off the cushion near the mirror angle', () => {
  const cue = makeBall('cue', 'cue', 400, 900);
  const result = simulateShot([cue], { angle: -45 / DEG, power: 0.5, spinX: 0, spinY: 0 });
  const turn = result.frames.findIndex((f, i) => i > 0 && f[0][1] > result.frames[i - 1][0][1]);
  const a = result.frames[turn + 20][0];
  const b = result.frames[turn + 40][0];
  near(Math.atan2(b[1] - a[1], b[0] - a[0]) * DEG, 45, 9, 'rebound');
});

test('right-hand side throws the ball to the right off a cushion', () => {
  const drift = (spinX) => {
    const cue = makeBall('cue', 'cue', 2600, 600);
    const { frames } = simulateShot([cue], { angle: 0, power: 0.5, spinX, spinY: 0 });
    return frames[Math.min(frames.length - 1, 110)][0][1] - 600;
  };
  assert.ok(drift(1) > 60, 'right side');
  assert.ok(drift(-1) < -60, 'left side');
  near(drift(0), 0, 1, 'no side');
});

test('balls aimed at the pocket mouth drop, balls off line rattle out', () => {
  for (const pocket of POCKETS) {
    const cx = TABLE_W / 2 + (pocket.kind === 'middle' ? 60 : 0);
    const angle = Math.atan2(pocket.aimY - TABLE_H / 2, pocket.aimX - cx);
    const shoot = (offset) =>
      simulateShot([makeBall('cue', 'cue', cx, TABLE_H / 2)], { angle: angle + offset, power: 0.5 }).events.cuePotted;
    assert.equal(shoot(0), true, `${pocket.kind} centre`);
  }
  const wide = simulateShot([makeBall('cue', 'cue', 1000, 600)], {
    angle: Math.atan2(-600 + 26, -1000 + 95),
    power: 0.45,
  });
  assert.notEqual(wide.frames[40][0][2], 1, 'hits the jaw instead of dropping cleanly');
});

test('a ball rolling along the cushion passes the middle pocket', () => {
  const cue = makeBall('cue', 'cue', 1000, BALL_R + 0.5);
  const { frames } = simulateShot([cue], { angle: 0, power: 0.35 });
  const past = frames.find((f) => f[0][0] > TABLE_W / 2 + 150);
  assert.ok(past && !past[0][2]);
});

test('hard break keeps every ball on the table or in a pocket', () => {
  for (let i = 0; i < 6; i += 1) {
    const { balls, events } = simulateShot(createRack(), { angle: -0.03 + i * 0.006, power: 1 });
    for (const b of balls) {
      if (b.potted) continue;
      assert.ok(b.x > 0 && b.x < TABLE_W && b.y > 0 && b.y < TABLE_H, `${b.id} at ${b.x},${b.y}`);
    }
    assert.ok(events.hitAny);
  }
});
