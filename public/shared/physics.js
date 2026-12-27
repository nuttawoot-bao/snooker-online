import {
  BALL_R,
  BAULK,
  CORNER,
  D_RADIUS,
  MIDDLE,
  POCKETS,
  SPOTS,
  TABLE_H,
  TABLE_W,
} from './constants.js';

// หน่วย: มม. วินาที
// สปินเก็บเป็นความเร็วผิวลูก: (px, py) คือสปินตาม/ถอย เท่ากับ (vx, vy) เมื่อลูกกลิ้งสนิท
// และ side คือไซด์ (บวก = ไซด์ขวาของคนแทง)
export const FPS = 60;
const STEPS_PER_FRAME = 16;
const DT = 1 / (FPS * STEPS_PER_FRAME);
const MAX_FRAMES = FPS * 40;
const G = 9810;
const MU_SLIDE = 0.2;
export const ROLL_DECEL = 0.0125 * G;
const SIDE_DECEL = 420;
const STOP_SPEED = 5;
const BALL_RESTITUTION = 0.95;
const BALL_FRICTION = 0.05;
const CUSHION_FRICTION = 0.14;
const MAX_TIP_OFFSET = 0.5;
const D = BALL_R * 2;

const MIN_SHOT = 150;
const MAX_SHOT = 5800;
const POWER_CURVE = 1.7;

const JAWS = buildJaws();

export function shotSpeed(power) {
  return MIN_SHOT + clamp(power, 0, 1) ** POWER_CURVE * (MAX_SHOT - MIN_SHOT);
}

export function powerForSpeed(speed) {
  return clamp((speed - MIN_SHOT) / (MAX_SHOT - MIN_SHOT), 0, 1) ** (1 / POWER_CURVE);
}

export function cloneBalls(balls) {
  return balls.map((b) => ({ ...b }));
}

export function createRack() {
  const balls = [];
  balls.push(makeBall('cue', 'cue', BAULK - D_RADIUS * 0.35, TABLE_H / 2 + 70));

  for (const kind of ['yellow', 'green', 'brown', 'blue', 'pink', 'black']) {
    balls.push(makeBall(kind, kind, SPOTS[kind].x, SPOTS[kind].y));
  }

  const gap = D + 0.2;
  const rowGap = gap * (Math.sqrt(3) / 2);
  const apexX = SPOTS.pink.x + D + 1;
  let n = 0;
  for (let row = 0; row < 5; row += 1) {
    for (let i = 0; i <= row; i += 1) {
      const x = apexX + row * rowGap;
      const y = TABLE_H / 2 + (i - row / 2) * gap;
      balls.push(makeBall(`red${n}`, 'red', x, y));
      n += 1;
    }
  }
  return balls;
}

export function makeBall(id, kind, x, y) {
  return { id, kind, x, y, vx: 0, vy: 0, px: 0, py: 0, side: 0, potted: false };
}

export function livingBalls(balls) {
  return balls.filter((b) => !b.potted);
}

export function cueBall(balls) {
  return balls.find((b) => b.id === 'cue');
}

function strike(balls, shot) {
  for (const ball of balls) halt(ball);
  const cue = cueBall(balls);
  if (!cue || cue.potted) return;
  const speed = shotSpeed(shot.power);
  const spin = 2.5 * MAX_TIP_OFFSET * speed;
  const dx = Math.cos(shot.angle);
  const dy = Math.sin(shot.angle);
  cue.vx = dx * speed;
  cue.vy = dy * speed;
  cue.px = dx * spin * clamp(shot.spinY || 0, -1, 1);
  cue.py = dy * spin * clamp(shot.spinY || 0, -1, 1);
  cue.side = spin * clamp(shot.spinX || 0, -1, 1);
}

export function simulateShot(balls, shot, options = {}) {
  const sim = cloneBalls(balls);
  strike(sim, shot);
  const events = {
    firstHit: null,
    potted: [],
    cuePotted: false,
    cushionAfterHit: false,
    hitAny: false,
  };
  const frames = [snapshot(sim)];
  const sounds = [];
  const maxFrames = options.maxFrames || MAX_FRAMES;

  for (let frame = 1; frame <= maxFrames; frame += 1) {
    for (let step = 0; step < STEPS_PER_FRAME; step += 1) {
      const time = (frame - 1) / FPS + step * DT;
      const live = livingBalls(sim);
      for (const ball of live) move(ball);
      collideBalls(live, (a, b, impact) => {
        if (!events.hitAny && (a.id === 'cue' || b.id === 'cue')) {
          events.firstHit = a.id === 'cue' ? b.id : a.id;
          events.hitAny = true;
        }
        if (impact > 12) sounds.push([round(time, 4), Math.round(impact), Math.round((a.x + b.x) / 2)]);
      });
      for (const ball of live) {
        if (!moving(ball)) continue;
        if (collideCushion(ball) && events.hitAny) events.cushionAfterHit = true;
      }
      dropIntoPockets(live, events);
    }
    if (options.keepFrames !== false) frames.push(snapshot(sim));
    if (options.until && events.potted.includes(options.until)) break;
    // โหมดลองแทงของ AI: เลิกทันทีที่รู้ว่าลูกเป้าไม่ลงแล้ว
    if (options.until && events.hitAny) {
      const target = sim.find((b) => b.id === options.until);
      if (events.firstHit !== options.until || !moving(target)) break;
    }
    if (sim.every((b) => b.potted || !moving(b))) break;
  }

  for (const ball of sim) halt(ball);
  separateBalls(sim);
  frames.push(snapshot(sim));
  return { balls: sim, frames, events, sounds };
}

function moving(ball) {
  return ball.vx !== 0 || ball.vy !== 0 || ball.px !== 0 || ball.py !== 0;
}

function halt(ball) {
  ball.vx = 0;
  ball.vy = 0;
  ball.px = 0;
  ball.py = 0;
  ball.side = 0;
}

function move(ball) {
  if (!moving(ball)) {
    ball.side = 0;
    return;
  }
  // ผิวลูกไถลบนผ้า -> แรงเสียดทานค่อย ๆ เปลี่ยนเป็นการกลิ้ง
  const ux = ball.vx - ball.px;
  const uy = ball.vy - ball.py;
  const slip = Math.hypot(ux, uy);
  const dv = MU_SLIDE * G * DT;
  if (slip > 3.5 * dv) {
    ball.vx -= (ux / slip) * dv;
    ball.vy -= (uy / slip) * dv;
    ball.px += (ux / slip) * dv * 2.5;
    ball.py += (uy / slip) * dv * 2.5;
  } else {
    let vx = (5 * ball.vx + 2 * ball.px) / 7;
    let vy = (5 * ball.vy + 2 * ball.py) / 7;
    const speed = Math.hypot(vx, vy);
    if (speed < STOP_SPEED) {
      halt(ball);
      return;
    }
    const scale = Math.max(0, speed - ROLL_DECEL * DT) / speed;
    vx *= scale;
    vy *= scale;
    ball.vx = vx;
    ball.vy = vy;
    ball.px = vx;
    ball.py = vy;
  }
  ball.side = Math.sign(ball.side) * Math.max(0, Math.abs(ball.side) - SIDE_DECEL * DT);
  ball.x += ball.vx * DT;
  ball.y += ball.vy * DT;
}

function collideBalls(live, onHit) {
  for (let pass = 0; pass < 3; pass += 1) {
    let touched = false;
    for (let i = 0; i < live.length; i += 1) {
      const a = live[i];
      const aMoves = moving(a);
      for (let j = i + 1; j < live.length; j += 1) {
        const b = live[j];
        if (!aMoves && !moving(b)) continue;
        const dx = b.x - a.x;
        if (dx >= D || dx <= -D) continue;
        const dy = b.y - a.y;
        if (dx * dx + dy * dy >= D * D) continue;
        touched = true;
        const impact = collidePair(a, b);
        if (impact > 0) onHit(a, b, impact);
      }
    }
    if (!touched) return;
  }
}

function collidePair(a, b) {
  // ถอยกลับไปยังเสี้ยววินาทีที่ลูกเริ่มแตะกัน เพื่อให้มุมกระทบถูกต้องทุกความเร็ว
  const back = contactTime(b.x - a.x, b.y - a.y, b.vx - a.vx, b.vy - a.vy);
  a.x -= a.vx * back;
  a.y -= a.vy * back;
  b.x -= b.vx * back;
  b.y -= b.vy * back;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 0.001;
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = D - dist;
  if (overlap > 0) {
    a.x -= (nx * overlap) / 2;
    a.y -= (ny * overlap) / 2;
    b.x += (nx * overlap) / 2;
    b.y += (ny * overlap) / 2;
  }

  const impact = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (impact > 0) {
    const jn = ((1 + BALL_RESTITUTION) * impact) / 2;
    const tx = -ny;
    const ty = nx;
    // ผิวลูกสองใบถูกันตอนกระทบ ทำให้ลูกเป้าเบี้ยวเล็กน้อย (throw)
    const slip = (a.vx - b.vx) * tx + (a.vy - b.vy) * ty - a.side - b.side;
    const jt = clamp(slip / 7, -BALL_FRICTION * jn, BALL_FRICTION * jn);
    a.vx -= jn * nx + jt * tx;
    a.vy -= jn * ny + jt * ty;
    b.vx += jn * nx + jt * tx;
    b.vy += jn * ny + jt * ty;
    a.side += 2.5 * jt;
    b.side += 2.5 * jt;
  }

  a.x += a.vx * back;
  a.y += a.vy * back;
  b.x += b.vx * back;
  b.y += b.vy * back;
  return Math.max(0, impact);
}

function contactTime(dx, dy, wx, wy) {
  const a = wx * wx + wy * wy;
  if (a < 1) return 0;
  const b = -2 * (dx * wx + dy * wy);
  const c = dx * dx + dy * dy - D * D;
  if (c >= 0) return 0;
  const t = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return t <= DT * 1.01 ? t : 0;
}

function collideCushion(ball) {
  let hit = false;
  const { x, y } = ball;
  const alongX =
    (x >= CORNER.cut && x <= TABLE_W / 2 - MIDDLE.cut) ||
    (x >= TABLE_W / 2 + MIDDLE.cut && x <= TABLE_W - CORNER.cut);
  const alongY = y >= CORNER.cut && y <= TABLE_H - CORNER.cut;
  if (alongX && y < BALL_R) hit = bounce(ball, 0, -1, BALL_R - y) || hit;
  if (alongX && y > TABLE_H - BALL_R) hit = bounce(ball, 0, 1, y - TABLE_H + BALL_R) || hit;
  if (alongY && x < BALL_R) hit = bounce(ball, -1, 0, BALL_R - x) || hit;
  if (alongY && x > TABLE_W - BALL_R) hit = bounce(ball, 1, 0, x - TABLE_W + BALL_R) || hit;

  for (const jaw of JAWS) {
    const dx = jaw.x - ball.x;
    const dy = jaw.y - ball.y;
    const reach = jaw.r + BALL_R;
    if (Math.abs(dx) >= reach || Math.abs(dy) >= reach) continue;
    const dist = Math.hypot(dx, dy);
    if (dist >= reach || dist === 0) continue;
    hit = bounce(ball, dx / dist, dy / dist, reach - dist) || hit;
  }
  return hit;
}

// n ชี้จากลูกเข้าหาหมอน
function bounce(ball, nx, ny, depth) {
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn <= 0) {
    ball.x -= nx * depth;
    ball.y -= ny * depth;
    return false;
  }
  const back = Math.min(depth / vn, DT);
  ball.x -= ball.vx * back;
  ball.y -= ball.vy * back;

  const tx = -ny;
  const ty = nx;
  const restitution = 0.88 - 0.12 * Math.min(1, vn / 4000);
  const slip = ball.vx * tx + ball.vy * ty - ball.side;
  const limit = CUSHION_FRICTION * (1 + restitution) * vn;
  const jt = clamp(slip / 3.5, -limit, limit);
  ball.vx -= (1 + restitution) * vn * nx + jt * tx;
  ball.vy -= (1 + restitution) * vn * ny + jt * ty;
  ball.side += 2.5 * jt;
  // หมอนกดลูกไว้เหนือจุดศูนย์กลาง สปินที่พุ่งเข้าหมอนจึงเกือบหมดไป
  const pn = ball.px * nx + ball.py * ny;
  ball.px -= 1.1 * pn * nx;
  ball.py -= 1.1 * pn * ny;

  ball.x += ball.vx * back;
  ball.y += ball.vy * back;
  return true;
}

function buildJaws() {
  const jaws = [];
  for (const y of [-1, 1]) {
    const cornerY = y < 0 ? -CORNER.jaw : TABLE_H + CORNER.jaw;
    const middleY = y < 0 ? -MIDDLE.jaw : TABLE_H + MIDDLE.jaw;
    jaws.push({ x: CORNER.cut, y: cornerY, r: CORNER.jaw });
    jaws.push({ x: TABLE_W - CORNER.cut, y: cornerY, r: CORNER.jaw });
    jaws.push({ x: TABLE_W / 2 - MIDDLE.cut, y: middleY, r: MIDDLE.jaw });
    jaws.push({ x: TABLE_W / 2 + MIDDLE.cut, y: middleY, r: MIDDLE.jaw });
  }
  for (const x of [-CORNER.jaw, TABLE_W + CORNER.jaw]) {
    jaws.push({ x, y: CORNER.cut, r: CORNER.jaw });
    jaws.push({ x, y: TABLE_H - CORNER.cut, r: CORNER.jaw });
  }
  return jaws;
}

function dropIntoPockets(live, events) {
  for (const ball of live) {
    if (!moving(ball)) continue;
    const inside = POCKETS.some((p) => Math.hypot(ball.x - p.x, ball.y - p.y) < p.r);
    const escaped = ball.x < -70 || ball.y < -70 || ball.x > TABLE_W + 70 || ball.y > TABLE_H + 70;
    if (!inside && !escaped) continue;
    ball.potted = true;
    halt(ball);
    if (ball.id === 'cue') events.cuePotted = true;
    else events.potted.push(ball.id);
  }
}

export function separateBalls(balls) {
  const live = livingBalls(balls);
  const min = D + 0.02;
  for (let pass = 0; pass < 10; pass += 1) {
    for (let i = 0; i < live.length; i += 1) {
      for (let j = i + 1; j < live.length; j += 1) {
        const a = live[i];
        const b = live[j];
        const dx = b.x - a.x || 0.001;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= min) continue;
        const push = (min - dist) / 2 / dist;
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
      }
    }
  }
}

function snapshot(balls) {
  return balls.map((b) => [round(b.x, 1), round(b.y, 1), b.potted ? 1 : 0]);
}

function round(n, digits) {
  const k = 10 ** digits;
  return Math.round(n * k) / k;
}

export function inBaulkD(x, y) {
  if (x > BAULK) return false;
  return Math.hypot(x - BAULK, y - TABLE_H / 2) <= D_RADIUS;
}

export function canPlaceCue(balls, x, y) {
  if (!inBaulkD(x, y)) return false;
  return livingBalls(balls).every((b) => b.id === 'cue' || Math.hypot(b.x - x, b.y - y) >= D + 0.5);
}

export function placeCue(balls, x, y) {
  const cue = cueBall(balls);
  cue.potted = false;
  cue.x = x;
  cue.y = y;
  halt(cue);
}

export function findFreeSpot(balls, preferred) {
  if (spotFree(balls, preferred.x, preferred.y)) return { ...preferred };
  const colours = ['black', 'pink', 'blue', 'brown', 'green', 'yellow'];
  for (const kind of colours) {
    const spot = SPOTS[kind];
    if (spotFree(balls, spot.x, spot.y)) return { ...spot };
  }
  for (let x = preferred.x; x < TABLE_W - BALL_R; x += 4) {
    if (spotFree(balls, x, preferred.y)) return { x, y: preferred.y };
  }
  for (let x = preferred.x; x > BALL_R; x -= 4) {
    if (spotFree(balls, x, preferred.y)) return { x, y: preferred.y };
  }
  return { x: TABLE_W / 2, y: TABLE_H / 2 };
}

function spotFree(balls, x, y) {
  return livingBalls(balls).every((b) => Math.hypot(b.x - x, b.y - y) >= D + 0.4);
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
