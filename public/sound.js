import { TABLE_W } from './shared/constants.js';

// เสียงมีเฉพาะลูกกระทบกันและลูกลงหลุม
const VOLUME = 0.9;
const LOUD_SPEED = 3200;

let ctx = null;
let master = null;
let muted = false;
let playing = [];

export function unlockAudio() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ctx = new AudioCtx();
    master = buildOutput(ctx);
    master.gain.value = muted ? 0 : VOLUME;
    loadReturnSound(ctx);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setMuted(value) {
  muted = Boolean(value);
  if (master) master.gain.value = muted ? 0 : VOLUME;
}

export function isMuted() {
  return muted;
}

export function stopSounds() {
  for (const source of playing) source.stop();
  playing = [];
}

export function soundStatus() {
  return { state: ctx?.state || 'none', muted, scheduled: playing.length };
}

// hits = ลูกกระทบกัน: [[วินาที, ความเร็ว มม./วิ, ตำแหน่ง x], ...]
// drops = ลูกลงหลุม: [[วินาที, ตำแหน่ง x], ...]
// ลูกที่ยังกลิ้งในรางจากช็อตก่อนให้ไหลต่อจนสุด ยกเว้นรีเพลย์ที่เริ่มเล่นใหม่ทั้งหมด
export async function playShotSounds({ hits, drops }, { delay = 0, speed = 1, replace = false } = {}) {
  if (replace) stopSounds();
  unlockAudio();
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  schedule(ctx, master, { hits, drops, sample: await loadReturnSound(ctx) }, start, speed);
}

function schedule(audio, output, { hits = [], drops = [], sample }, start, speed) {
  let lastTime = -1;
  let lastImpact = 0;
  for (const [time, impact, x] of hits) {
    // กระทบซ้ำในเสี้ยววินาทีเดียวกันและเบากว่า หูแยกไม่ออก
    if (time - lastTime < 0.002 && impact <= lastImpact) continue;
    lastTime = time;
    lastImpact = impact;
    voice(audio, output, clack(audio, impact), Math.min(1, impact / LOUD_SPEED) ** 0.8, x, start + time / speed);
  }
  if (!sample) return;
  for (const [time, x] of drops) {
    // รางพาลูกไปถาดใต้โต๊ะฝั่งหัว เสียงจึงเลื่อนจากหลุมไปทางซ้าย
    const when = Math.max(audio.currentTime, start + time / speed);
    voice(audio, output, sample, 0.85, x, when, { x: TABLE_W * 0.1, at: when + ROLL_AWAY });
  }
}

function voice(audio, output, buffer, level, x, when, moveTo) {
  const source = audio.createBufferSource();
  source.buffer = buffer;
  const gain = audio.createGain();
  gain.gain.value = level;
  const pan = audio.createStereoPanner();
  const side = (at) => (at / TABLE_W - 0.5) * 0.9;
  pan.pan.setValueAtTime(side(x), when);
  if (moveTo) pan.pan.linearRampToValueAtTime(side(moveTo.x), moveTo.at);
  source.connect(gain).connect(pan).connect(output);
  source.start(when);
  source.onended = () => {
    playing = playing.filter((item) => item !== source);
  };
  playing.push(source);
}

// ลงหลุม: เสียงอัดจริงของลูกตกลงรางใต้โต๊ะแล้วไหลไปชนลูกอื่น (ดูเครดิตใน README)
const RETURN_URL = '/sounds/ball-return.m4a';
const ROLL_AWAY = 1.0;
let returnSound = null;

function loadReturnSound(audio) {
  returnSound ??= fetch(RETURN_URL)
    .then((res) => res.arrayBuffer())
    .then((data) => audio.decodeAudioData(data))
    .catch(() => null);
  return returnSound;
}

// ลูกเรซินแข็งแตะกันราว 0.2-0.4 มิลลิวินาที เสียงจึงเป็น "แก๊ก" สั้นและแห้ง
// ยิ่งชนแรง ช่วงแตะยิ่งสั้น เสียงยิ่งใส
function clack(audio, impact) {
  const rate = audio.sampleRate;
  const length = Math.floor(rate * 0.03);
  const buffer = audio.createBuffer(1, length, rate);
  const out = buffer.getChannelData(0);
  const metres = Math.max(0.03, impact / 1000);
  const contact = 0.00027 * metres ** -0.2 * (0.95 + Math.random() * 0.1);
  const tune = 0.97 + Math.random() * 0.06;
  const bright = Math.min(1, metres / 2.5);
  const modes = [
    // ความถี่, การสลายตัว (วินาที), ความดัง
    [2350 * tune, 0.0011, 1],
    [3900 * tune, 0.0009, 0.65 + bright * 0.25],
    [6300 * tune, 0.0006, 0.2 + bright * 0.4],
    [1150 * tune, 0.0022, 0.28],
    [340, 0.006, 0.07],
  ];
  // แรงกดตอนแตะกัน (Hertz) เป็นตัวกระตุ้นโหมดที่หน่วงเร็วมาก
  const push = Math.max(2, Math.round(contact * rate));
  for (const [freq, decay, level] of modes) {
    const w = (2 * Math.PI * freq) / rate;
    const r = Math.exp(-1 / (decay * rate));
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < length; i += 1) {
      const force = i < push ? Math.sin((Math.PI * (i + 0.5)) / push) ** 1.5 : 0;
      const y = force * Math.sin(w) + 2 * r * Math.cos(w) * y1 - r * r * y2;
      y2 = y1;
      y1 = y;
      out[i] += y * level;
    }
  }
  let peak = 0;
  for (let i = 0; i < length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < length; i += 1) out[i] *= 0.95 / peak;
  return buffer;
}

function buildOutput(audio) {
  const input = audio.createGain();
  // คอมเพรสเซอร์ตอบสนองช้าเกินเสียงแก๊กที่ยาวไม่ถึง 10 มิลลิวินาที จึงใช้ตัดยอดแบบนุ่มแทน
  const limiter = audio.createWaveShaper();
  limiter.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 1.6) / Math.tanh(1.6));
  limiter.oversample = '2x';
  const room = audio.createConvolver();
  room.buffer = roomEcho(audio);
  const wet = audio.createGain();
  wet.gain.value = 0.16;
  input.connect(limiter);
  input.connect(room).connect(wet).connect(limiter);
  limiter.connect(audio.destination);
  return input;
}

// เสียงสะท้อนบาง ๆ ของห้องสนุกเกอร์
function roomEcho(audio) {
  const rate = audio.sampleRate;
  const length = Math.floor(rate * 0.4);
  const buffer = audio.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let soft = 0;
    for (let i = Math.floor(rate * 0.006); i < length; i += 1) {
      const t = i / rate;
      soft += ((Math.random() * 2 - 1) - soft) * (0.55 - t);
      data[i] = soft * Math.exp(-t * 15);
    }
  }
  return buffer;
}

// ใช้ตรวจรูปคลื่นโดยไม่ต้องออกลำโพง
export async function renderSounds(sounds, seconds = 1) {
  const audio = new OfflineAudioContext(2, 44100 * seconds, 44100);
  schedule(audio, buildOutput(audio), { ...sounds, sample: await loadReturnSound(audio) }, 0, 1);
  return audio.startRendering();
}
