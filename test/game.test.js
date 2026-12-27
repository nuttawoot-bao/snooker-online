import test from 'node:test';
import assert from 'node:assert/strict';
import { createRack, simulateShot } from '../public/shared/physics.js';
import { applyShot, createMatch, placePracticeBall } from '../public/shared/rules.js';

test('rack has cue, 15 reds and 6 colours', () => {
  const balls = createRack();
  assert.equal(balls.length, 22);
  assert.equal(balls.filter((b) => b.kind === 'red').length, 15);
});

test('break shot moves the cue ball and eventually stops', () => {
  const balls = createRack();
  const result = simulateShot(balls, { angle: 0, power: 0.7, spinX: 0, spinY: 0 });
  assert.ok(result.frames.length > 5);
  assert.equal(result.events.hitAny, true);
  assert.ok(result.balls.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)));
});

test('legal miss switches turn and keeps red on', () => {
  const match = createMatch({ mode: 'local', names: ['A', 'B'] });
  const red = match.balls.find((b) => b.kind === 'red');
  const result = applyShot(match, {
    firstHit: red.id,
    hitAny: true,
    potted: [],
    cuePotted: false,
  });
  assert.equal(result.continueTurn, false);
  assert.equal(match.current, 1);
  assert.equal(match.ballOn, 'red');
});

test('potting a red scores 1 and colour is on', () => {
  const match = createMatch({ mode: 'local', names: ['A', 'B'] });
  const red = match.balls.find((b) => b.kind === 'red');
  red.potted = true;
  const result = applyShot(match, {
    firstHit: red.id,
    hitAny: true,
    potted: [red.id],
    cuePotted: false,
  });
  assert.equal(result.scored, 1);
  assert.equal(match.scores[0], 1);
  assert.equal(match.ballOn, 'colour');
  assert.equal(match.current, 0);
});

test('practice mode can move a ball onto free cloth', () => {
  const match = createMatch({ mode: 'practice', names: ['A', 'ฝึกซ้อม'] });
  const result = placePracticeBall(match, 'blue', 1200, 400);
  assert.equal(result.ok, true);
  const blue = match.balls.find((b) => b.id === 'blue');
  assert.equal(blue.x, 1200);
  assert.equal(blue.y, 400);
});

function nearEnd({ ballOn, down, scores }) {
  const match = createMatch({ mode: 'local', names: ['A', 'B'] });
  match.redsLeft = 0;
  match.ballOn = ballOn;
  match.phase = ballOn === 'colour' ? 'reds' : 'clearance';
  match.scores = scores;
  for (const ball of match.balls) if (ball.kind === 'red' || down.includes(ball.kind)) ball.potted = true;
  return match;
}
const pot = (match, id, cuePotted = false) => {
  match.balls.find((b) => b.id === id).potted = true;
  if (cuePotted) match.balls.find((b) => b.id === 'cue').potted = true;
  return applyShot(match, { firstHit: id, hitAny: true, potted: [id], cuePotted });
};
const BEFORE_BLACK = ['yellow', 'green', 'brown', 'blue', 'pink'];

test('missing the colour after the last red moves on to yellow', () => {
  const match = nearEnd({ ballOn: 'colour', down: [], scores: [10, 5] });
  applyShot(match, { firstHit: 'blue', hitAny: true, potted: [], cuePotted: false });
  assert.equal(match.phase, 'clearance');
  assert.equal(match.ballOn, 'yellow');
});

test('potting the final black ends the frame with a winner', () => {
  const match = nearEnd({ ballOn: 'black', down: BEFORE_BLACK, scores: [60, 40] });
  pot(match, 'black');
  assert.equal(match.frameOver, true);
  assert.equal(match.winner, 0);
  assert.deepEqual(match.scores, [67, 40]);
  assert.equal(match.bestBreaks[0], 7);
});

test('a foul on the final black gives 7 and ends the frame', () => {
  const match = nearEnd({ ballOn: 'black', down: BEFORE_BLACK, scores: [45, 40] });
  pot(match, 'black', true);
  assert.equal(match.frameOver, true);
  assert.equal(match.winner, 1);
  assert.deepEqual(match.scores, [45, 47]);
});

test('a tie puts the black back on its spot', () => {
  const match = nearEnd({ ballOn: 'black', down: BEFORE_BLACK, scores: [40, 47] });
  pot(match, 'black');
  assert.equal(match.frameOver, false);
  assert.equal(match.ballOn, 'black');
  assert.equal(match.balls.find((b) => b.id === 'black').potted, false);
});

test('hitting the black first when red is on costs 7', () => {
  const match = createMatch({ mode: 'local', names: ['A', 'B'] });
  applyShot(match, { firstHit: 'black', hitAny: true, potted: [], cuePotted: false });
  assert.equal(match.scores[1], 7);
});
