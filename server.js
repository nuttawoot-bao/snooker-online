import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { chooseAiShot } from './public/shared/ai.js';
import { cueBall, FPS, separateBalls, simulateShot } from './public/shared/physics.js';
import {
  applyShot,
  cloneMatch,
  createMatch,
  placeCueBall,
  placePracticeBall,
  publicState,
} from './public/shared/rules.js';

const PORT = Number(process.env.PORT) || 3300;
// เครื่องนี้ฟังแค่ loopback ตามกติกาโปรเจกต์ ส่วนโฮสต์อย่าง Render ตั้ง HOST=0.0.0.0
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const THREE = path.join(ROOT, 'node_modules', 'three', 'build');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.m4a': 'audio/mp4',
};

const rooms = new Map();

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end('ok');
    return;
  }
  const vendor = url.pathname.startsWith('/vendor/');
  const base = vendor ? THREE : PUBLIC;
  const name = vendor ? url.pathname.slice('/vendor/'.length) : url.pathname;
  const filePath = path.join(base, url.pathname === '/' ? 'index.html' : name);
  if (!filePath.startsWith(base + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      // ไฟล์เกมเปลี่ยนบ่อย ให้เบราว์เซอร์โหลดของใหม่ทุกครั้ง
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

wss.on('connection', (socket) => {
  socket.roomCode = null;
  socket.playerIndex = null;

  socket.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      send(socket, { type: 'error', message: 'ข้อความไม่ถูกต้อง' });
      return;
    }
    handleMessage(socket, msg);
  });

  socket.on('close', () => leaveRoom(socket));
});

function handleMessage(socket, msg) {
  if (msg.type === 'create') {
    leaveRoom(socket);
    const mode = ['ai', 'local', 'online', 'practice'].includes(msg.mode) ? msg.mode : 'ai';
    const name = cleanName(msg.name) || 'ผู้เล่น 1';
    const aiLevel = ['rookie', 'easy', 'normal', 'hard', 'pro'].includes(msg.aiLevel) ? msg.aiLevel : 'normal';
    const code = makeCode();
    const names =
      mode === 'ai' ? [name, 'คอมพิวเตอร์'] : mode === 'practice' ? [name, 'ฝึกซ้อม'] : mode === 'local' ? [name, 'ผู้เล่น 2'] : [name, null];
    const room = {
      code,
      mode,
      aiLevel,
      sockets: [socket, null],
      match: createMatch({ mode, names, aiLevel }),
      busy: false,
      undoMatch: null,
    };
    rooms.set(code, room);
    socket.roomCode = code;
    socket.playerIndex = 0;
    send(socket, {
      type: 'joined',
      code,
      playerIndex: 0,
      waiting: mode === 'online',
      state: roomState(room),
    });
    return;
  }

  if (msg.type === 'join') {
    leaveRoom(socket);
    const code = String(msg.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room || room.mode !== 'online') {
      send(socket, { type: 'error', message: 'ไม่พบห้องนี้' });
      return;
    }
    if (room.sockets[1]) {
      send(socket, { type: 'error', message: 'ห้องนี้เต็มแล้ว' });
      return;
    }
    room.sockets[1] = socket;
    room.match.names[1] = cleanName(msg.name) || 'ผู้เล่น 2';
    socket.roomCode = code;
    socket.playerIndex = 1;
    broadcast(room, {
      type: 'joined',
      code,
      waiting: false,
      state: roomState(room),
    });
    room.sockets.forEach((s, i) => {
      if (s) send(s, { type: 'seat', playerIndex: i, state: roomState(room) });
    });
    return;
  }

  const room = rooms.get(socket.roomCode);
  if (!room) {
    send(socket, { type: 'error', message: 'ยังไม่ได้อยู่ในห้อง' });
    return;
  }

  if (msg.type === 'placeCue') {
    if (!canAct(room, socket)) {
      send(socket, { type: 'error', message: 'ยังไม่ถึงตาคุณ' });
      return;
    }
    const result = placeCueBall(room.match, Number(msg.x), Number(msg.y));
    if (!result.ok) {
      send(socket, { type: 'error', message: result.error });
      return;
    }
    broadcast(room, { type: 'state', state: roomState(room) });
    return;
  }

  if (msg.type === 'placeBall') {
    if (!canAct(room, socket) || room.busy) {
      send(socket, { type: 'error', message: 'ตอนนี้จัดลูกไม่ได้' });
      return;
    }
    const result = placePracticeBall(room.match, String(msg.id || ''), Number(msg.x), Number(msg.y));
    if (!result.ok) {
      send(socket, { type: 'error', message: result.error });
      return;
    }
    broadcast(room, { type: 'state', state: roomState(room) });
    return;
  }

  if (msg.type === 'undo') {
    if (room.busy) {
      send(socket, { type: 'error', message: 'รอให้ลูกหยุดก่อนย้อนช็อต' });
      return;
    }
    if (!room.undoMatch) {
      send(socket, { type: 'error', message: 'ยังไม่มีช็อตให้ย้อน' });
      return;
    }
    if (room.mode === 'online' && socket.playerIndex !== 0) {
      send(socket, { type: 'error', message: 'ให้ผู้สร้างห้องย้อนช็อต' });
      return;
    }
    clearTimeout(room.aiTimer);
    room.match = room.undoMatch;
    room.undoMatch = null;
    room.busy = false;
    broadcast(room, { type: 'state', state: roomState(room) });
    return;
  }

  if (msg.type === 'animDone') {
    finishAnim(room);
    return;
  }

  if (msg.type === 'shot') {
    if (room.busy) {
      send(socket, { type: 'error', message: 'ลูกยังไม่หยุด' });
      return;
    }
    if (!canAct(room, socket)) {
      send(socket, { type: 'error', message: 'ยังไม่ถึงตาคุณ' });
      return;
    }
    if (!Number.isFinite(Number(msg.angle)) || !Number.isFinite(Number(msg.power))) {
      send(socket, { type: 'error', message: 'ช็อตไม่ถูกต้อง' });
      return;
    }
    playShot(room, {
      angle: Number(msg.angle),
      power: Number(msg.power),
      spinX: Number(msg.spinX) || 0,
      spinY: Number(msg.spinY) || 0,
    });
    return;
  }

  if (msg.type === 'rematch') {
    if (room.mode === 'online' && socket.playerIndex !== 0) {
      send(socket, { type: 'error', message: 'ให้ผู้สร้างห้องเริ่มเฟรมใหม่' });
      return;
    }
    clearTimeout(room.aiTimer);
    room.match = createMatch({ mode: room.mode, names: room.match.names, aiLevel: room.aiLevel });
    room.busy = false;
    room.undoMatch = null;
    broadcast(room, { type: 'state', state: roomState(room) });
  }
}

function playShot(room, shot) {
  if (room.match.frameOver) return;
  if (room.match.cueInHand) {
    broadcast(room, { type: 'error', message: 'วางลูกขาวก่อนแทง' });
    return;
  }
  room.busy = true;
  room.undoMatch = cloneMatch(room.match);
  const result = simulateShot(room.match.balls, shot);
  room.match.balls = result.balls;
  applyShot(room.match, result.events);
  separateBalls(room.match.balls);
  if (room.mode === 'practice' && !room.match.frameOver) {
    room.match.current = 0;
    if (!room.match.cueInHand) {
      room.match.message = `${room.match.message} · ฝึกซ้อมต่อได้`;
    }
  }
  broadcast(room, {
    type: 'shot',
    shot: { angle: shot.angle, power: shot.power, spinX: shot.spinX, spinY: shot.spinY },
    frames: result.frames,
    sounds: result.sounds,
    events: result.events,
    state: roomState(room),
  });
  const duration = 3000 + (result.frames.length / FPS) * 1000;
  clearTimeout(room.animTimer);
  room.animTimer = setTimeout(() => finishAnim(room), duration);
}

function finishAnim(room) {
  if (!room.busy) return;
  clearTimeout(room.animTimer);
  room.busy = false;
  maybeAi(room);
}

function maybeAi(room) {
  if (room.mode !== 'ai' || room.match.frameOver || room.match.current !== 1 || room.busy) return;
  if (room.match.cueInHand) {
    autoPlaceCue(room.match);
    broadcast(room, { type: 'state', state: roomState(room) });
  }
  const shot = chooseAiShot(room.match);
  clearTimeout(room.aiTimer);
  room.aiTimer = setTimeout(() => playShot(room, shot), 500);
}

function autoPlaceCue(match) {
  const cue = cueBall(match.balls);
  const spots = [
    { x: 620, y: 889 },
    { x: 560, y: 820 },
    { x: 560, y: 960 },
    { x: 500, y: 889 },
  ];
  for (const spot of spots) {
    const placed = placeCueBall(match, spot.x, spot.y);
    if (placed.ok) return;
  }
  cue.potted = false;
}

function canAct(room, socket) {
  if (room.match.frameOver) return false;
  if (room.mode === 'online' && room.sockets.filter(Boolean).length < 2) return false;
  if (room.mode === 'local' || room.mode === 'practice') return socket.playerIndex === 0;
  if (room.mode === 'ai') return socket.playerIndex === 0 && room.match.current === 0;
  return socket.playerIndex === room.match.current;
}

function leaveRoom(socket) {
  const room = rooms.get(socket.roomCode);
  if (!room) return;
  room.sockets = room.sockets.map((s) => (s === socket ? null : s));
  socket.roomCode = null;
  socket.playerIndex = null;
  if (!room.sockets[0] && !room.sockets[1]) {
    rooms.delete(room.code);
    return;
  }
  broadcast(room, { type: 'error', message: 'คู่แข่งออกจากห้องแล้ว' });
}

function broadcast(room, payload) {
  room.sockets.forEach((s) => {
    if (s) send(s, payload);
  });
}

function roomState(room) {
  return {
    ...publicState(room.match),
    canUndo: Boolean(room.undoMatch),
  };
}

function send(socket, payload) {
  if (socket.readyState === 1) socket.send(JSON.stringify(payload));
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i += 1) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? makeCode() : code;
}

function cleanName(name) {
  return String(name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
}

server.listen(PORT, HOST, () => {
  console.log(`Snooker online: http://${HOST}:${PORT}`);
});
