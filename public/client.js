import { BALL_FILL, BALL_R, COLOUR_ORDER, POCKETS, TABLE_H, TABLE_W, THAI_BALL } from './shared/constants.js';
import { cueBall, FPS } from './shared/physics.js';
import { createRenderer } from './render3d.js';
import { hideResult, setupResult, showResult } from './result.js';
import { isMuted, playShotSounds, setMuted, stopSounds, unlockAudio } from './sound.js';

const WIDTH = 1200;
const HEIGHT = 680;
const STROKE_TIME = 0.55;
const FALL_TIME = 0.35;
const SLOW = 0.3;
const DRAG_AIM = 0.0016;
const CHARGE_TIME = 1.1;
const MIN_POWER = 0.08;
const BALL_MARK = { red: 'R', yellow: 'Y', green: 'G', brown: 'Br', blue: 'Bl', pink: 'P', black: 'Bk' };

const $ = (id) => document.getElementById(id);
const lobby = $('lobby');
const game = $('game');
const canvas = $('table');
const overlay = $('overlay');
const ctx = overlay.getContext('2d');
const statusEl = $('status');
const messageEl = $('message');
const powerTrack = $('powerTrack');
const powerCue = $('powerCue');
const spinCanvas = $('spinBall');
const spinCtx = spinCanvas.getContext('2d');

let ws;
let playerIndex = 0;
let roomCode = '';
let state = null;
let anim = null;
let lastShot = null;
let mouse = { x: TABLE_W * 0.75, y: TABLE_H / 2 };
let aimAngle = 0;
let viewMode = 'top';
let shownView = '';
let lift = 0.3;
let powerSoft = 0.48;
let spinX = 0;
let spinY = 0;
let showTrails = false;
let colourBlind = false;
let placingBalls = false;
let selectedBallId = null;
let trails = [];
let dragAim = null;
let charge = null;
let dirty = true;
let lastTick = performance.now();

const view = createRenderer(canvas);
view.setSize(WIDTH, HEIGHT);
const ratio = Math.min(window.devicePixelRatio || 1, 2);
overlay.width = WIDTH * ratio;
overlay.height = HEIGHT * ratio;
ctx.scale(ratio, ratio);

connect();
drawSpinBall();
setPower(powerSoft);
setupResult({
  onAgain: () => send({ type: 'rematch' }),
  onLobby: () => window.location.reload(),
});
window.addEventListener('resize', () => setPower(powerSoft));
window.addEventListener('pointerdown', unlockAudio);
requestAnimationFrame(loop);

$('btnMute').onclick = () => {
  setMuted(!isMuted());
  $('btnMute').textContent = isMuted() ? 'เสียง: ปิด' : 'เสียง: เปิด';
  $('btnMute').setAttribute('aria-pressed', String(isMuted()));
};
$('btnAi').onclick = () => createRoom('ai');
$('btnPractice').onclick = () => createRoom('practice');
$('btnLocal').onclick = () => createRoom('local');
$('btnCreate').onclick = () => createRoom('online');
$('joinForm').onsubmit = (e) => {
  e.preventDefault();
  send({ type: 'join', code: $('codeInput').value, name: playerName() });
};
$('btnView').onclick = () => {
  viewMode = viewMode === 'top' ? 'behind' : 'top';
  $('btnView').textContent = viewMode === 'behind' ? 'มุมมองด้านบน' : 'มุมมองด้านหลังลูก';
  renderHelp();
  dirty = true;
};
$('btnUndo').onclick = () => send({ type: 'undo' });
$('btnReplay').onclick = () => {
  if (!lastShot || anim) return;
  play({ ...lastShot, finalState: state, replay: true });
};
$('btnTrails').onclick = () => {
  showTrails = !showTrails;
  toggleLabel('btnTrails', 'เส้นทางลูก', showTrails);
  view.setTrails(showTrails ? trails : []);
};
$('btnColour').onclick = () => {
  colourBlind = !colourBlind;
  toggleLabel('btnColour', 'ป้ายสีลูก', colourBlind);
};
let showGuide = true;
$('btnGuide').onclick = () => {
  showGuide = !showGuide;
  toggleLabel('btnGuide', 'เส้นไกด์', showGuide);
};
$('btnPlace').onclick = () => {
  placingBalls = !placingBalls;
  selectedBallId = null;
  $('btnPlace').textContent = placingBalls ? 'จัดตำแหน่งลูก: เปิด' : 'จัดตำแหน่งลูก';
  messageEl.textContent = placingBalls ? 'คลิกลูก แล้วคลิกจุดบนโต๊ะเพื่อย้าย' : state?.message || '';
  dirty = true;
};
$('btnRematch').onclick = () => send({ type: 'rematch' });
$('btnLobby').onclick = () => window.location.reload();

canvas.addEventListener('pointerdown', (e) => {
  if (!state || e.button !== 0) return;
  // มุมหลังลูก: ลากเพื่อเล็งอย่างเดียว แทงด้วยการกด Space ค้าง
  if (activeView() === 'behind') {
    dragAim = { x: e.clientX };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  trackMouse(e);
  if (placingBalls && canAim()) {
    placePractice(mouse);
    return;
  }
  if (state.cueInHand && myTurn() && !anim) {
    send({ type: 'placeCue', x: mouse.x, y: mouse.y });
    return;
  }
  aimAtMouse();
  startCharge(e);
});
canvas.addEventListener('pointermove', (e) => {
  if (activeView() === 'behind') {
    if (!dragAim) return;
    const dx = e.clientX - dragAim.x;
    dragAim.x = e.clientX;
    if (canAim()) aimAngle += dx * DRAG_AIM * (e.shiftKey ? 0.2 : 1);
    dirty = true;
    return;
  }
  trackMouse(e);
  aimAtMouse();
});
canvas.addEventListener('pointerup', () => {
  dragAim = null;
  if (activeView() !== 'behind') releaseCharge();
});
canvas.addEventListener('pointercancel', () => {
  dragAim = null;
  cancelCharge();
});
canvas.addEventListener(
  'wheel',
  (e) => {
    if (activeView() !== 'behind') return;
    e.preventDefault();
    lift = clamp(lift + e.deltaY * 0.0012, 0, 1);
    dirty = true;
  },
  { passive: false },
);
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') releaseCharge();
});
window.addEventListener('blur', cancelCharge);
// ปล่อยเมาส์นอกโต๊ะก็ให้แทง ไม่ให้ค้างอยู่
window.addEventListener('pointerup', releaseCharge);
window.addEventListener('keydown', (e) => {
  if (!state || document.querySelector('dialog[open]') || /INPUT|SELECT/.test(e.target.tagName)) return;
  if (e.code === 'Escape' && charge) {
    cancelCharge();
    return;
  }
  if (e.code === 'Space' || (e.code === 'Enter' && e.target.tagName !== 'BUTTON')) {
    e.preventDefault();
    if (!e.repeat) startCharge(null);
    return;
  }
  if (e.target === powerTrack || !canAim()) return;
  const turn = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!turn) return;
  e.preventDefault();
  aimAngle += turn * (e.shiftKey ? 0.0004 : 0.003);
  dirty = true;
});

spinCanvas.addEventListener('pointerdown', (e) => {
  const rect = spinCanvas.getBoundingClientRect();
  const dx = (((e.clientX - rect.left) / rect.width) * spinCanvas.width - spinCanvas.width / 2) / 48;
  const dy = (((e.clientY - rect.top) / rect.height) * spinCanvas.height - spinCanvas.height / 2) / 48;
  const shrink = Math.min(1, 0.92 / (Math.hypot(dx, dy) || 1));
  spinX = dx * shrink;
  spinY = -dy * shrink;
  drawSpinBall();
  dirty = true;
});

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = () => {
    statusEl.textContent = 'เชื่อมต่อแล้ว เลือกโหมดเพื่อเริ่มเล่น';
  };
  ws.onclose = () => {
    statusEl.textContent = 'หลุดจากเซิร์ฟเวอร์ รีเฟรชหน้านี้';
  };
  ws.onmessage = (event) => onMessage(JSON.parse(event.data));
}

function onMessage(msg) {
  if (msg.type === 'error') {
    statusEl.textContent = msg.message;
    messageEl.textContent = msg.message;
    updateButtons();
    return;
  }
  if (msg.type === 'shot') {
    // ช็อตใหม่มาก่อนภาพช็อตเก่าจบ (เช่น แท็บถูกพักไว้)
    if (anim) state = anim.finalState;
    lastShot = { frames: msg.frames, sounds: msg.sounds, shot: msg.shot };
    lastShot.drops = dropSounds(msg.frames);
    play({ ...lastShot, finalState: msg.state, replay: false });
    return;
  }
  if (msg.code) roomCode = msg.code;
  if (typeof msg.playerIndex === 'number') playerIndex = msg.playerIndex;
  if (!msg.state) return;
  // ย้อนช็อตหรือเริ่มเฟรมใหม่ เสียงช็อตเก่าต้องหยุด
  if (anim || msg.state.shotCount < (state?.shotCount ?? 0) || msg.state.shotCount === 0) stopSounds();
  anim = null;
  if (msg.state.shotCount === 0) {
    lastShot = null;
    trails = [];
    view.setTrails([]);
  }
  setState(msg.state);
  lobby.classList.add('hidden');
  game.classList.remove('hidden');
  setPower(powerSoft);
  $('roomCode').textContent = roomCode || '-';
  $('btnPlace').classList.toggle('hidden', state.mode !== 'practice');
  $('btnGuide').classList.toggle('hidden', state.mode !== 'practice');
  statusEl.textContent = msg.waiting ? `รอคู่แข่ง · รหัสห้อง ${roomCode}` : `อยู่ในห้อง ${roomCode}`;
}

function setState(next) {
  state = next;
  renderHud();
  if (state.frameOver) showResult(state, playerIndex);
  else hideResult();
  if (viewMode === 'top') aimAtMouse();
  else if (myTurn()) aimAtNearest();
  dirty = true;
}

function play({ frames, sounds, drops: dropHits, shot, finalState, replay }) {
  const speed = replay ? SLOW : 1;
  anim = {
    frames,
    shot,
    finalState,
    replay,
    speed,
    startedAt: performance.now(),
    drops: findDrops(frames),
    length: (frames.length - 1) / FPS,
  };
  const lastDrop = Math.max(-1, ...anim.drops.filter(Boolean).map((d) => d.time));
  anim.length = Math.max(anim.length, lastDrop + FALL_TIME);
  trails = state.balls.map((ball) => ({ id: ball.id, kind: ball.kind, points: [] }));
  aimAngle = shot.angle;
  playShotSounds({ hits: sounds, drops: dropHits }, { delay: STROKE_TIME / speed, speed, replace: replay });
  updateButtons();
}

function dropSounds(frames) {
  return findDrops(frames)
    .filter(Boolean)
    .map((drop) => [drop.time, drop.x]);
}

function nearestPocketIndex(at) {
  const away = (p) => Math.hypot(p.x - at.x, p.y - at.y);
  return POCKETS.reduce((best, p, i) => (away(p) < away(POCKETS[best]) ? i : best), 0);
}

// ลูกที่ลงหลุม: จำจังหวะและความเร็วก่อนตก เพื่อให้เห็นลูกหล่นจริง
function findDrops(frames) {
  return frames[0].map((start, i) => {
    if (start[2]) return null;
    const at = frames.findIndex((frame) => frame[i][2]);
    if (at < 1) return null;
    const [x, y] = frames[at][i];
    const before = frames[Math.max(0, at - 2)][i];
    const span = Math.min(at, 2) / FPS;
    return { time: at / FPS, x, y, vx: (x - before[0]) / span, vy: (y - before[1]) / span };
  });
}

function ballsAt(time) {
  const { frames, drops } = anim;
  const position = clamp(time * FPS, 0, frames.length - 1);
  const index = Math.floor(position);
  const from = frames[index];
  const to = frames[Math.min(index + 1, frames.length - 1)];
  const mix = position - index;
  return state.balls.map((ball, i) => {
    const drop = drops[i];
    if (drop && time >= drop.time) return falling(ball, drop, time - drop.time);
    return {
      ...ball,
      x: from[i][0] + (to[i][0] - from[i][0]) * mix,
      y: from[i][1] + (to[i][1] - from[i][1]) * mix,
      potted: Boolean(from[i][2]),
    };
  });
}

function falling(ball, drop, time) {
  const pocket = POCKETS[nearestPocketIndex(drop)];
  const room = pocket.r - BALL_R;
  // ชนผนังหลุมแล้วหมดแรง ค่อย ๆ หล่นลงตรงกลาง
  const slide = 0.05 * (1 - Math.exp(-time / 0.05));
  let dx = drop.x + drop.vx * slide - pocket.x;
  let dy = drop.y + drop.vy * slide - pocket.y;
  const off = Math.hypot(dx, dy);
  const settle = Math.min(1, time / 0.08);
  const limit = Math.max(room, Math.hypot(drop.x - pocket.x, drop.y - pocket.y) * (1 - settle));
  if (off > limit) {
    dx *= limit / off;
    dy *= limit / off;
  }
  return { ...ball, x: pocket.x + dx, y: pocket.y + dy, potted: true, fall: 4.9 * time * time };
}

function loop(now) {
  const dt = Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;
  if (state) draw(now, dt);
  requestAnimationFrame(loop);
}

function draw(now, dt) {
  let balls = state.balls;
  let cue = null;
  if (anim) {
    const time = ((now - anim.startedAt) / 1000) * anim.speed - STROKE_TIME;
    balls = ballsAt(time);
    cue = strokeCue(time);
    recordTrails(balls, time);
    dirty = true;
    if (time >= anim.length) {
      finish();
      balls = state.balls;
      cue = null;
    }
  }
  if (!anim && canAim() && !placingBalls) {
    const white = cueBall(state.balls);
    // ยิ่งกดค้างนาน คิวยิ่งดึงถอยหลัง
    cue = { x: white.x, y: white.y, angle: aimAngle, gap: 0.015 + (charge ? chargePower() : 0) * 0.3, spinX, spinY };
  }

  updateCamera();
  const moving = view.moveCamera(dt);
  if (!dirty && !moving) return;
  dirty = false;
  view.setBalls(balls);
  view.setCue(cue);
  view.setSelection(state.balls.find((ball) => ball.id === selectedBallId));
  view.setDHighlight(!anim && state.cueInHand && myTurn());
  view.render();
  drawOverlay(balls);
}

// ดึงคิวถอยหลังตามแรง แล้วแทงให้ถึงลูกพอดีที่เวลา 0
function strokeCue(time) {
  const { shot, frames } = anim;
  const white = state.balls.findIndex((ball) => ball.id === 'cue');
  const [x, y] = frames[0][white];
  const rest = 0.012 + shot.power * 0.09;
  const pulled = rest + 0.03 + shot.power * 0.16;
  let gap;
  if (time < -0.13) {
    const t = (time + STROKE_TIME) / (STROKE_TIME - 0.13);
    gap = rest + (pulled - rest) * (1 - Math.cos(Math.PI * t)) * 0.5;
  } else if (time < 0) {
    gap = pulled * (1 - ((time + 0.13) / 0.13) ** 2);
  } else if (time < 0.35) {
    gap = -(0.01 + shot.power * 0.05) * Math.min(1, time / 0.06);
  } else {
    return null;
  }
  return { x, y, angle: shot.angle, gap, spinX: shot.spinX, spinY: shot.spinY };
}

function finish() {
  const { finalState, replay } = anim;
  anim = null;
  cancelCharge();
  if (showTrails) view.setTrails(trails);
  setState(finalState);
  if (!replay) send({ type: 'animDone' });
}

function recordTrails(balls, time) {
  if (time < 0) return;
  balls.forEach((ball, i) => {
    const { points } = trails[i];
    const last = points[points.length - 1];
    if (ball.potted || (last && Math.hypot(last.x - ball.x, last.y - ball.y) < 6)) return;
    points.push({ x: ball.x, y: ball.y });
  });
  if (showTrails) view.setTrails(trails);
}

// วางลูกบนโต๊ะต้องเห็นทั้งโต๊ะ จึงสลับเป็นมุมบนให้เอง
function activeView() {
  if (viewMode === 'top' || placingBalls) return 'top';
  if (!anim && state?.cueInHand && myTurn()) return 'top';
  return 'behind';
}

function updateCamera() {
  const wanted = activeView();
  const changed = wanted !== shownView;
  shownView = wanted;
  if (wanted === 'top') {
    drawCharge();
    if (!changed) return;
    view.topCamera();
    canvas.style.cursor = 'none';
    dirty = true;
    return;
  }
  // ระหว่างลูกวิ่ง กล้องอยู่กับที่เหมือนคนยืนมองหลังแทง
  const white = anim ? { x: anim.frames[0][0][0], y: anim.frames[0][0][1] } : cueBall(state.balls);
  if (white && !(white.potted && !anim)) view.behindCamera(white.x, white.y, aimAngle, lift, charge ? chargePower() * 0.3 : 0);
  drawCharge();
  if (!changed) return;
  view.snapCamera();
  canvas.style.cursor = 'grab';
  dirty = true;
}

function drawOverlay(balls) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  if (colourBlind) {
    ctx.font = '600 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ball of balls) {
      if (ball.potted || !BALL_MARK[ball.kind]) continue;
      const at = view.toScreen(ball.x, ball.y);
      if (!at) continue;
      ctx.fillStyle = ball.kind === 'yellow' || ball.kind === 'pink' ? '#1a1a1a' : '#ffffff';
      ctx.fillText(BALL_MARK[ball.kind], at.x * WIDTH, at.y * HEIGHT);
    }
  }
  if (state.mode === 'practice' && showGuide && !anim && canAim() && !placingBalls) drawGuide();
  if (activeView() === 'top') drawCrosshair();
}

// เส้นไกด์ในโหมดฝึกซ้อม: ทางลูกขาว ตำแหน่งตอนกระทบ ทางลูกเป้า และทางลูกขาวหลังชน
function drawGuide() {
  const cue = cueBall(state.balls);
  const dx = Math.cos(aimAngle);
  const dy = Math.sin(aimAngle);
  const hit = firstBallOnLine(cue, dx, dy);
  const reach = hit ? hit.dist : distanceToCushion(cue, dx, dy);
  const ghost = { x: cue.x + dx * reach, y: cue.y + dy * reach };
  guideLine(cue, ghost, 'rgba(255,255,255,0.85)', [10, 8]);
  if (!hit) return;

  guideCircle(ghost, 'rgba(255,255,255,0.9)');
  const nx = (hit.ball.x - ghost.x) / (BALL_R * 2);
  const ny = (hit.ball.y - ghost.y) / (BALL_R * 2);
  const objectLength = Math.min(700, distanceToCushion(hit.ball, nx, ny));
  guideLine(hit.ball, { x: hit.ball.x + nx * objectLength, y: hit.ball.y + ny * objectLength }, 'rgba(255,214,90,0.95)');
  // ลูกขาวแบบไม่ใส่สปินจะแยกออกไปเกือบตั้งฉากกับทางลูกเป้า
  let tx = dx - (dx * nx + dy * ny) * nx;
  let ty = dy - (dx * nx + dy * ny) * ny;
  const len = Math.hypot(tx, ty);
  if (len < 0.05) return;
  tx /= len;
  ty /= len;
  guideLine(ghost, { x: ghost.x + tx * 350, y: ghost.y + ty * 350 }, 'rgba(140,210,255,0.9)', [6, 6]);
}

function firstBallOnLine(cue, dx, dy) {
  let best = null;
  for (const ball of state.balls) {
    if (ball.potted || ball.id === 'cue') continue;
    const fx = ball.x - cue.x;
    const fy = ball.y - cue.y;
    const along = fx * dx + fy * dy;
    const off = Math.abs(fx * dy - fy * dx);
    if (along <= 0 || off >= BALL_R * 2) continue;
    const dist = along - Math.sqrt((BALL_R * 2) ** 2 - off * off);
    if (dist > 0 && (!best || dist < best.dist)) best = { ball, dist };
  }
  return best;
}

function distanceToCushion(from, dx, dy) {
  const tx = dx > 0 ? (TABLE_W - BALL_R - from.x) / dx : dx < 0 ? (BALL_R - from.x) / dx : Infinity;
  const ty = dy > 0 ? (TABLE_H - BALL_R - from.y) / dy : dy < 0 ? (BALL_R - from.y) / dy : Infinity;
  return Math.max(0, Math.min(tx, ty));
}

function guideLine(a, b, colour, dash = []) {
  const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 40));
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.setLineDash(dash);
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const at = view.toScreen(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    if (!at) continue;
    if (i === 0) ctx.moveTo(at.x * WIDTH, at.y * HEIGHT);
    else ctx.lineTo(at.x * WIDTH, at.y * HEIGHT);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

function guideCircle(at, colour) {
  const centre = view.toScreen(at.x, at.y);
  const edge = view.toScreen(at.x + BALL_R, at.y);
  if (!centre || !edge) return;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(centre.x * WIDTH, centre.y * HEIGHT, Math.max(3, Math.hypot((edge.x - centre.x) * WIDTH, (edge.y - centre.y) * HEIGHT)), 0, Math.PI * 2);
  ctx.stroke();
}

function drawCrosshair() {
  const at = view.toScreen(mouse.x, mouse.y);
  if (!at) return;
  const x = at.x * WIDTH;
  const y = at.y * HEIGHT;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x - 12, y);
  ctx.lineTo(x + 12, y);
  ctx.moveTo(x, y - 12);
  ctx.lineTo(x, y + 12);
  ctx.moveTo(x + 8, y);
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.stroke();
}

function trackMouse(event) {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  const y = 1 - ((event.clientY - rect.top) / rect.height) * 2;
  mouse = view.toTable(x, y) || mouse;
  dirty = true;
}

function aimAtMouse() {
  if (!canAim() || activeView() !== 'top') return;
  const white = cueBall(state.balls);
  const dx = mouse.x - white.x;
  const dy = mouse.y - white.y;
  if (Math.hypot(dx, dy) > 4) aimAngle = Math.atan2(dy, dx);
}

// มุมหลังลูก: เริ่มตาใหม่โดยหันไปหาลูกที่ต้องแทงใบใกล้สุด
function aimAtNearest() {
  const white = cueBall(state.balls);
  if (!canAim()) return;
  const wanted = state.ballOn === 'colour' ? COLOUR_ORDER : [state.ballOn];
  const distance = (ball) => Math.hypot(ball.x - white.x, ball.y - white.y);
  const target = state.balls
    .filter((ball) => !ball.potted && wanted.includes(ball.kind))
    .sort((a, b) => distance(a) - distance(b))[0];
  if (target) aimAngle = Math.atan2(target.y - white.y, target.x - white.x);
}

// ลูกที่กติกาให้แทงก่อนได้ในตานี้
function ballsOn() {
  if (!state || state.frameOver) return [];
  const live = state.balls.filter((ball) => !ball.potted);
  if (state.ballOn === 'red') return live.filter((ball) => ball.kind === 'red');
  if (state.ballOn === 'colour') return live.filter((ball) => COLOUR_ORDER.includes(ball.kind));
  return live.filter((ball) => ball.kind === state.ballOn);
}

function canAim() {
  if (!state || anim || !myTurn() || state.cueInHand || state.frameOver) return false;
  const white = cueBall(state.balls);
  return Boolean(white && !white.potted);
}

function placePractice(pos) {
  if (!selectedBallId) {
    const ball = state.balls.find((b) => !b.potted && Math.hypot(b.x - pos.x, b.y - pos.y) <= BALL_R * 1.6);
    messageEl.textContent = ball ? `เลือก${THAI_BALL[ball.kind]}แล้ว คลิกจุดใหม่บนโต๊ะ` : 'คลิกลูกที่ต้องการย้ายก่อน';
    selectedBallId = ball?.id || null;
    dirty = true;
    return;
  }
  send({ type: 'placeBall', id: selectedBallId, x: pos.x, y: pos.y });
  selectedBallId = null;
}

// กดค้างเพื่อสะสมแรง หลอดข้างโต๊ะเต็มขึ้นเรื่อย ๆ ปล่อยแล้วแทง
function startCharge(event) {
  if (!state || charge) return;
  const problem = shotProblem();
  if (problem) {
    messageEl.textContent = problem;
    return;
  }
  unlockAudio();
  charge = { startedAt: performance.now() };
  if (event) canvas.setPointerCapture(event.pointerId);
  $('charge').classList.remove('hidden');
  dirty = true;
}

function chargePower() {
  if (!charge) return 0;
  const t = Math.min(1, (performance.now() - charge.startedAt) / 1000 / CHARGE_TIME);
  return MIN_POWER + (1 - MIN_POWER) * t;
}

function releaseCharge() {
  if (!charge) return;
  const power = chargePower();
  cancelCharge();
  if (!shotProblem()) send({ type: 'shot', angle: aimAngle, power, spinX, spinY });
}

function cancelCharge() {
  charge = null;
  $('charge').classList.add('hidden');
  setPower(powerSoft);
  dirty = true;
}

function drawCharge() {
  if (!charge) return;
  const power = chargePower();
  $('chargeFill').style.height = `${power * 100}%`;
  // แถบคิวด้านล่างเลื่อนตามแรงที่สะสม
  powerCue.style.left = `${(1 - power) * Math.max(0, powerTrack.clientWidth - 92)}px`;
  $('powerReadout').textContent = `แรง ${Math.round(power * 100)}%`;
  dirty = true;
}

function shotProblem() {
  if (anim) return 'รอให้ลูกหยุดก่อน แล้วค่อยแทง';
  if (state.frameOver) return 'เฟรมจบแล้ว กดเฟรมใหม่เพื่อเล่นต่อ';
  if (!myTurn()) return 'ยังไม่ถึงตาคุณ';
  if (placingBalls) return 'ปิดโหมดจัดตำแหน่งลูกก่อนแทง';
  if (state.cueInHand) return 'คลิกวางลูกขาวในครึ่งวงกลมก่อน';
  return canAim() ? '' : 'ยังไม่มีลูกขาวให้แทง';
}

function myTurn() {
  if (!state) return false;
  if (state.mode === 'local' || state.mode === 'practice') return true;
  if (state.mode === 'ai') return state.current === 0;
  return state.current === playerIndex;
}

function renderHud() {
  for (const i of [0, 1]) {
    $(`name${i}`).textContent = state.names[i] || 'รอคู่แข่ง';
    $(`score${i}`).textContent = state.scores[i];
    $(`p${i}`).classList.toggle('active', state.current === i);
  }
  $('ballOn').textContent = state.ballOn === 'colour' ? 'สีใดก็ได้' : THAI_BALL[state.ballOn] || '-';
  $('ballOnBalls').replaceChildren(
    ...[...new Set(ballsOn().map((ball) => ball.kind))].map((kind) => {
      const icon = document.createElement('i');
      icon.style.background = BALL_FILL[kind];
      icon.title = THAI_BALL[kind];
      return icon;
    }),
  );
  $('breakScore').textContent = state.breakScore;
  $('redsLeft').textContent = state.redsLeft;
  messageEl.textContent = state.message || '';
  updateButtons();
}

function updateButtons() {
  $('btnUndo').disabled = Boolean(anim) || !state?.canUndo;
  $('btnReplay').disabled = Boolean(anim) || !lastShot;
}

function renderHelp() {
  $('help').textContent =
    viewMode === 'top'
      ? 'เลื่อนครอสแฮร์ไปทางที่ต้องการ · กดเมาส์ค้างเพื่อสะสมแรง ปล่อยเพื่อแทง · กด Space ค้างก็ได้ · ลูกศรซ้ายขวาปรับมุมละเอียด · กด Esc ยกเลิก'
      : 'ลากซ้ายขวาบนโต๊ะเพื่อหันเล็ง · เล็งเสร็จแล้วกด Space ค้างเพื่อสะสมแรง ปล่อยเพื่อแทง · ลูกศรซ้ายขวาปรับละเอียด · เลื่อนล้อเมาส์เพื่อยกหรือก้มกล้อง';
}

function toggleLabel(id, label, on) {
  $(id).textContent = `${label}: ${on ? 'เปิด' : 'ปิด'}`;
  $(id).setAttribute('aria-pressed', String(on));
  dirty = true;
}

function createRoom(mode) {
  send({ type: 'create', mode, name: playerName(), aiLevel: $('aiLevel').value });
}

function playerName() {
  return $('nameInput').value.trim() || 'ผู้เล่น 1';
}

function send(payload) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(payload));
}

function setPower(value) {
  powerSoft = clamp(value, 0, 1);
  powerCue.style.left = `${powerSoft * Math.max(0, powerTrack.clientWidth - 92)}px`;
  $('powerReadout').textContent = powerSoft < 0.28 ? 'แรง' : powerSoft > 0.72 ? 'เบา' : 'กลาง';
  dirty = true;
}

function drawSpinBall() {
  const cx = spinCanvas.width / 2;
  const cy = spinCanvas.height / 2;
  spinCtx.clearRect(0, 0, spinCanvas.width, spinCanvas.height);
  const shine = spinCtx.createRadialGradient(cx - 14, cy - 16, 8, cx, cy, 52);
  shine.addColorStop(0, '#ffffff');
  shine.addColorStop(0.35, '#f4f0e4');
  shine.addColorStop(1, '#b9b3a4');
  spinCtx.beginPath();
  spinCtx.fillStyle = shine;
  spinCtx.arc(cx, cy, 52, 0, Math.PI * 2);
  spinCtx.fill();
  const mx = cx + spinX * 48;
  const my = cy - spinY * 48;
  spinCtx.strokeStyle = '#c81e32';
  spinCtx.lineWidth = 2;
  spinCtx.beginPath();
  spinCtx.moveTo(mx - 10, my);
  spinCtx.lineTo(mx + 10, my);
  spinCtx.moveTo(mx, my - 10);
  spinCtx.lineTo(mx, my + 10);
  spinCtx.stroke();
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
