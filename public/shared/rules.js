import { BALL_R, BALL_VALUE, COLOUR_ORDER, SPOTS, TABLE_H, TABLE_W, THAI_BALL } from './constants.js';
import {
  canPlaceCue,
  createRack,
  cueBall,
  findFreeSpot,
  livingBalls,
  placeCue,
} from './physics.js';

export function createMatch({ mode, names, aiLevel = 'normal' }) {
  return {
    mode,
    names,
    aiLevel,
    balls: createRack(),
    scores: [0, 0],
    current: 0,
    breakScore: 0,
    bestBreaks: [0, 0],
    redsLeft: 15,
    phase: 'reds',
    ballOn: 'red',
    nominated: null,
    cueInHand: false,
    frameOver: false,
    winner: null,
    message: 'ตาแรกแทงเปิดเฟรม · ต้องแทงแดง',
    lastFoul: null,
    shotCount: 0,
  };
}

export function cloneMatch(match) {
  return {
    ...match,
    names: [...match.names],
    scores: [...match.scores],
    bestBreaks: [...match.bestBreaks],
    balls: match.balls.map((ball) => ({ ...ball })),
  };
}

export function publicState(match) {
  return {
    mode: match.mode,
    names: match.names,
    aiLevel: match.aiLevel,
    balls: match.balls.map((b) => ({
      id: b.id,
      kind: b.kind,
      x: b.x,
      y: b.y,
      potted: b.potted,
    })),
    scores: match.scores,
    current: match.current,
    breakScore: match.breakScore,
    bestBreaks: match.bestBreaks,
    redsLeft: match.redsLeft,
    phase: match.phase,
    ballOn: match.ballOn,
    cueInHand: match.cueInHand,
    frameOver: match.frameOver,
    winner: match.winner,
    message: match.message,
    lastFoul: match.lastFoul,
    shotCount: match.shotCount,
  };
}

export function placeCueBall(match, x, y) {
  if (!match.cueInHand || match.frameOver) {
    return { ok: false, error: 'ตอนนี้วางลูกขาวไม่ได้' };
  }
  if (!canPlaceCue(match.balls, x, y)) {
    return { ok: false, error: 'วางลูกขาวได้เฉพาะในเซมิเซอร์เคิล และต้องไม่วางทับลูกอื่น' };
  }
  placeCue(match.balls, x, y);
  match.cueInHand = false;
  match.message = `${match.names[match.current]} ตาแทง · ต้องแทง${ballOnLabel(match)}`;
  return { ok: true };
}

export function placePracticeBall(match, id, x, y) {
  if (match.mode !== 'practice' || match.frameOver) {
    return { ok: false, error: 'จัดลูกได้เฉพาะโหมดฝึกซ้อม' };
  }
  const ball = match.balls.find((item) => item.id === id);
  if (!ball) return { ok: false, error: 'ไม่พบลูกนี้' };
  if (x < BALL_R || y < BALL_R || x > TABLE_W - BALL_R || y > TABLE_H - BALL_R) {
    return { ok: false, error: 'วางลูกในขอบโต๊ะ' };
  }
  const blocked = match.balls.some(
    (other) => other.id !== id && !other.potted && Math.hypot(other.x - x, other.y - y) < BALL_R * 2 + 0.5,
  );
  if (blocked) return { ok: false, error: 'วางทับลูกอื่นไม่ได้' };
  ball.potted = false;
  ball.x = x;
  ball.y = y;
  if (ball.id === 'cue') match.cueInHand = false;
  match.message = 'จัดตำแหน่งลูกแล้ว เลื่อนครอสแฮร์แล้วคลิกเพื่อแทง';
  return { ok: true };
}

export function applyShot(match, events) {
  match.shotCount += 1;
  match.lastFoul = null;
  const pottedBalls = events.potted.map((id) => match.balls.find((b) => b.id === id)).filter(Boolean);
  const first = events.firstHit ? match.balls.find((b) => b.id === events.firstHit) : null;
  const foulReasons = [];

  if (!events.hitAny) foulReasons.push('ไม่ได้โดนลูกใดเลย');
  if (events.cuePotted) foulReasons.push('ลูกขาวตกหลุม');
  if (first && !isLegalFirstHit(match, first)) {
    foulReasons.push(`แทง${THAI_BALL[first.kind]}ก่อน ทั้งที่ต้องแทง${ballOnLabel(match)}`);
  }

  const illegalPots = pottedBalls.filter((b) => !isLegalPot(match, b, first));
  if (illegalPots.length) {
    foulReasons.push(`แทง${illegalPots.map((b) => THAI_BALL[b.kind]).join(' ')}ลงหลุมผิดกติกา`);
  }

  if (foulReasons.length) {
    return settleFoul(match, pottedBalls, foulReasons, first);
  }
  if (!pottedBalls.length) {
    return settleMiss(match);
  }
  return settleLegal(match, pottedBalls, first);
}

function startClearance(match) {
  match.phase = 'clearance';
  match.ballOn = nextClearanceBall(match);
}

function addScore(match, player, points) {
  match.scores[player] += points;
  match.breakScore += points;
  match.bestBreaks[player] = Math.max(match.bestBreaks[player], match.breakScore);
}

function settleMiss(match) {
  match.breakScore = 0;
  match.current = 1 - match.current;
  if (match.phase === 'reds' && match.ballOn === 'colour') {
    if (match.redsLeft > 0) match.ballOn = 'red';
    else startClearance(match);
  }
  match.message = `ไม่ลง · ตา${match.names[match.current]} · ต้องแทง${ballOnLabel(match)}`;
  return { foul: false, scored: 0, continueTurn: false };
}

function isLegalFirstHit(match, ball) {
  if (match.ballOn === 'red') return ball.kind === 'red';
  if (match.ballOn === 'colour') return ball.kind !== 'red' && ball.kind !== 'cue';
  return ball.kind === match.ballOn;
}

function isLegalPot(match, ball, first) {
  if (ball.kind === 'cue') return false;
  if (match.ballOn === 'red') return ball.kind === 'red';
  if (match.ballOn === 'colour') {
    return ball.kind !== 'red' && first && first.kind === ball.kind;
  }
  return ball.kind === match.ballOn;
}

function settleLegal(match, pottedBalls, first) {
  let scored = 0;
  const potter = match.current;

  if (match.ballOn === 'red') {
    const reds = pottedBalls.filter((b) => b.kind === 'red');
    scored = reds.length;
    match.redsLeft -= reds.length;
    addScore(match, potter, scored);
    match.ballOn = 'colour';
    match.message = `${match.names[potter]} ได้ ${scored} · เบรก ${match.breakScore} · ต่อไปแทงสี`;
    return { foul: false, scored, continueTurn: true };
  }

  if (match.ballOn === 'colour') {
    const colour = pottedBalls.find((b) => b.kind !== 'red');
    scored = BALL_VALUE[colour.kind];
    addScore(match, potter, scored);
    respotColour(match, colour);
    if (match.redsLeft <= 0) {
      match.phase = 'clearance';
      match.ballOn = nextClearanceBall(match);
      match.message = `${match.names[potter]} แทง${THAI_BALL[colour.kind]} ได้ ${scored} · ต่อไปเก็บสีตามลำดับ`;
    } else {
      match.ballOn = 'red';
      match.message = `${match.names[potter]} แทง${THAI_BALL[colour.kind]} ได้ ${scored} · เบรก ${match.breakScore}`;
    }
    return { foul: false, scored, continueTurn: true };
  }

  const colour = pottedBalls[0];
  scored = BALL_VALUE[colour.kind];
  addScore(match, potter, scored);
  match.ballOn = nextClearanceBall(match);
  if (!match.ballOn) {
    return endFrame(match, `${match.names[potter]} เก็บสีครบ`);
  }
  match.message = `${match.names[potter]} แทง${THAI_BALL[colour.kind]} ได้ ${scored} · ต่อไปแทง${THAI_BALL[match.ballOn]}`;
  return { foul: false, scored, continueTurn: true };
}

function settleFoul(match, pottedBalls, reasons, first) {
  const onlyBlackLeft = match.phase === 'clearance' && match.ballOn === 'black';
  const offender = match.current;
  const opponent = 1 - offender;
  const involved = [
    BALL_VALUE[match.ballOn === 'colour' ? 'red' : match.ballOn] || 4,
    ...pottedBalls.map((b) => BALL_VALUE[b.kind] || 4),
    first ? BALL_VALUE[first.kind] : 4,
  ];
  const penalty = Math.max(4, ...involved);
  match.scores[opponent] += penalty;
  match.breakScore = 0;
  match.lastFoul = { penalty, reasons };

  for (const ball of pottedBalls) {
    if (ball.kind === 'red') {
      match.redsLeft = Math.max(0, match.redsLeft - 1);
    } else if (COLOUR_ORDER.includes(ball.kind)) {
      respotColour(match, ball);
    }
  }

  if (match.phase === 'clearance' || match.redsLeft <= 0) {
    startClearance(match);
  } else {
    match.ballOn = 'red';
  }

  const cue = cueBall(match.balls);
  if (cue.potted) {
    match.cueInHand = true;
    cue.potted = true;
  }

  match.current = opponent;
  // เหลือดำลูกเดียว ฟาวล์แล้วจบเฟรมทันที
  if (onlyBlackLeft) {
    return endFrame(match, 'ฟาวล์ลูกดำสุดท้าย');
  }

  match.message = match.cueInHand
    ? `ฟาวล์ ${penalty} แต้ม · ${reasons.join(' · ')} · ตา${match.names[opponent]} · คลิกวางลูกขาวในครึ่งวงกลม`
    : `ฟาวล์ ${penalty} แต้ม · ${reasons.join(' · ')} · ตา${match.names[opponent]}`;
  return { foul: true, scored: 0, continueTurn: false, penalty };
}

function respotColour(match, ball) {
  const spot = findFreeSpot(match.balls, SPOTS[ball.kind]);
  ball.potted = false;
  ball.x = spot.x;
  ball.y = spot.y;
  ball.vx = 0;
  ball.vy = 0;
}

function nextClearanceBall(match) {
  return COLOUR_ORDER.find((kind) => {
    const ball = match.balls.find((b) => b.kind === kind);
    return ball && !ball.potted;
  }) || null;
}

function endFrame(match, reason) {
  match.frameOver = true;
  match.phase = 'over';
  if (match.scores[0] === match.scores[1]) {
    const black = match.balls.find((b) => b.kind === 'black');
    respotColour(match, black);
    match.frameOver = false;
    match.phase = 'clearance';
    match.ballOn = 'black';
    match.cueInHand = true;
    match.message = 'คะแนนเสมอ วางลูกดำใหม่ แล้วแทงลูกดำตัดสิน';
    return { foul: false, scored: 0, continueTurn: false, respottedBlack: true };
  }
  match.winner = match.scores[0] > match.scores[1] ? 0 : 1;
  match.message = `${reason} · ${match.names[match.winner]} ชนะ ${match.scores[match.winner]}-${match.scores[1 - match.winner]}`;
  return { foul: false, scored: 0, continueTurn: false, frameOver: true };
}

export function ballOnLabel(match) {
  if (match.ballOn === 'colour') return 'สี';
  return THAI_BALL[match.ballOn] || match.ballOn;
}

export function remainingPoints(match) {
  const reds = livingBalls(match.balls).filter((b) => b.kind === 'red').length;
  const coloursLeft = COLOUR_ORDER.reduce((sum, kind) => {
    const ball = match.balls.find((b) => b.kind === kind);
    return sum + (ball && !ball.potted ? BALL_VALUE[kind] : 0);
  }, 0);
  if (match.phase === 'clearance') return coloursLeft;
  if (reds === 0) return 7 + coloursLeft;
  return reds * 8 + 27;
}
