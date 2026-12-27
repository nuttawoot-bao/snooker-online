import { BALL_R, POCKETS } from './constants.js';
import { cueBall, livingBalls, powerForSpeed, ROLL_DECEL, simulateShot } from './physics.js';

export const LEVELS = {
  rookie: { noise: 0.045, tune: false, pick: 4, safety: false },
  easy: { noise: 0.02, tune: false, pick: 2, safety: false },
  normal: { noise: 0.006, tune: true, pick: 1, safety: false },
  hard: { noise: 0.0012, tune: true, pick: 1, safety: true },
  pro: { noise: 0.0003, tune: true, pick: 1, safety: true },
};
const THINK_MS = 700;
const PRO_THINK_MS = 1500;
const TUNE_OFFSETS = [0, 0.004, -0.004, 0.009, -0.009, 0.015, -0.015];
const FINE_OFFSETS = [0.002, -0.002, 0.006, -0.006, 0.012, -0.012, 0.018, -0.018];

export function chooseAiShot(match) {
  const cue = cueBall(match.balls);
  const targets = legalTargets(match);
  const level = LEVELS[match.aiLevel] || LEVELS.normal;
  const jitter = () => (Math.random() - 0.5) * 2 * level.noise;

  const shots = targets
    .flatMap((target) => POCKETS.map((pocket) => scoreShot(match, cue, target, pocket)))
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);

  if (!shots.length) {
    if (level.safety) {
      const safe = safetyShot(match, cue, targets);
      if (safe) return { ...safe, angle: safe.angle + jitter() };
    }
    const target = targets[0] || livingBalls(match.balls).find((b) => b.kind !== 'cue');
    const angle = Math.atan2(target.y - cue.y, target.x - cue.x);
    return { angle: angle + jitter(), power: 0.45, spinX: 0, spinY: 0 };
  }

  // ระดับต่ำกว่าไม่ได้เลือกช็อตที่ดีที่สุดเสมอไป
  let shot = shots[Math.floor(Math.random() * Math.min(level.pick, shots.length))];
  if (level.tune) {
    const deadline = Date.now() + (match.aiLevel === 'pro' ? PRO_THINK_MS : THINK_MS);
    const offsets = match.aiLevel === 'pro' ? [...TUNE_OFFSETS, ...FINE_OFFSETS] : TUNE_OFFSETS;
    for (const candidate of [shot, ...shots.filter((s) => s !== shot).slice(0, 2)]) {
      const tuned = tune(match, candidate, deadline, offsets);
      if (!tuned) continue;
      shot = tuned;
      break;
    }
  }
  return { angle: shot.angle + jitter(), power: shot.power, spinX: 0, spinY: shot.spinY };
}

// ลองแทงในใจก่อน แล้วชดเชยมุมที่ลูกเบี้ยวจากแรงเสียดทาน
function tune(match, shot, deadline, offsets = TUNE_OFFSETS) {
  for (const offset of offsets) {
    if (Date.now() > deadline) return null;
    const tried = { ...shot, angle: shot.angle + offset };
    const { events } = simulateShot(match.balls, tried, { until: shot.targetId, maxFrames: 300, keepFrames: false });
    if (events.firstHit === shot.targetId && events.potted[0] === shot.targetId && !events.cuePotted) return tried;
  }
  return null;
}

// ไม่มีลูกให้แทงลง: แทงบางให้โดนลูกที่ต้องแทง แล้วให้ลูกขาวไปหยุดหลังลูกอื่น
function safetyShot(match, cue, targets) {
  const live = livingBalls(match.balls);
  let best = null;
  for (const target of targets) {
    for (const cut of [0.55, -0.55, 0.75, -0.75, 0.35, -0.35]) {
      const base = Math.atan2(target.y - cue.y, target.x - cue.x);
      const angle = base + cut * 0.5;
      for (const power of [0.22, 0.32]) {
        const { balls, events } = simulateShot(match.balls, { angle, power, spinX: 0, spinY: -0.3 }, { maxFrames: 600, keepFrames: false });
        if (events.firstHit !== target.id || events.cuePotted || events.potted.length) continue;
        const end = cueBall(balls);
        // คะแนนจากระยะลูกขาวถึงลูกที่คู่แข่งต้องแทง และมีลูกอื่นบังหรือไม่
        const next = targets.includes(target) && match.ballOn === 'red' ? live.filter((b) => b.kind !== 'red' && b.kind !== 'cue') : targets;
        const nearest = Math.min(...next.map((b) => Math.hypot(b.x - end.x, b.y - end.y)));
        const hidden = next.every((b) => pathBlocked({ balls }, end, b, ['cue', b.id]));
        const score = nearest + (hidden ? 800 : 0);
        if (!best || score > best.score) best = { angle, power, spinX: 0, spinY: -0.3, score };
      }
    }
  }
  return best;
}

function legalTargets(match) {
  const live = livingBalls(match.balls).filter((b) => b.kind !== 'cue');
  if (match.ballOn === 'red') return live.filter((b) => b.kind === 'red');
  if (match.ballOn === 'colour') return live.filter((b) => b.kind !== 'red');
  return live.filter((b) => b.kind === match.ballOn);
}

function scoreShot(match, cue, target, pocket) {
  const toPocketX = pocket.aimX - target.x;
  const toPocketY = pocket.aimY - target.y;
  const pocketDist = Math.hypot(toPocketX, toPocketY) || 1;
  const nx = toPocketX / pocketDist;
  const ny = toPocketY / pocketDist;
  const ghost = { x: target.x - nx * BALL_R * 2, y: target.y - ny * BALL_R * 2 };
  const aimX = ghost.x - cue.x;
  const aimY = ghost.y - cue.y;
  const cueDist = Math.hypot(aimX, aimY) || 1;
  const cos = (aimX * nx + aimY * ny) / cueDist;
  if (cos < 0.25) return null;
  // ลูกเลียบหมอนเข้าหลุมกลางไม่ได้
  if (pocket.kind === 'middle' && Math.abs(ny) < 0.5) return null;

  let score = 1000 - cueDist * 0.12 - pocketDist * 0.18 - (1 - cos) * 420;
  if (pathBlocked(match, cue, ghost, [cue.id, target.id])) score -= 400;
  if (pathBlocked(match, target, { x: pocket.aimX, y: pocket.aimY }, [cue.id, target.id])) score -= 500;

  // ไล่ความเร็วย้อนกลับจากปากหลุม: ลูกที่เพิ่งถูกชนเสียความเร็ว 2/7 ก่อนจะกลิ้งสนิท
  const atPocket = 700;
  const objectSpeed = 1.4 * Math.sqrt(atPocket ** 2 + 2 * ROLL_DECEL * pocketDist);
  const impactSpeed = objectSpeed / (0.975 * cos);
  const cueSpeed = 1.15 * Math.sqrt(impactSpeed ** 2 + 2 * ROLL_DECEL * cueDist);
  return {
    angle: Math.atan2(aimY, aimX),
    power: clamp(powerForSpeed(cueSpeed), 0.3, 0.9),
    spinY: cos < 0.9 ? 0 : -0.25,
    score,
    targetId: target.id,
  };
}

function pathBlocked(match, from, to, ignoreIds) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  for (const ball of livingBalls(match.balls)) {
    if (ignoreIds.includes(ball.id)) continue;
    const t = ((ball.x - from.x) * dx + (ball.y - from.y) * dy) / (len * len);
    if (t <= 0.05 || t >= 0.95) continue;
    const px = from.x + dx * t;
    const py = from.y + dy * t;
    if (Math.hypot(ball.x - px, ball.y - py) < BALL_R * 2.05) return true;
  }
  return false;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
