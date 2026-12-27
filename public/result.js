// หน้าจบเฟรม และคะแนนที่บันทึกไว้ในเบราว์เซอร์ของเครื่องนี้
const STORE = 'snooker-scores';
const KEEP = 50;
const MODES = { ai: 'กับคอมพิวเตอร์', local: 'สองคน', online: 'ออนไลน์', practice: 'ฝึกซ้อม' };
const LEVELS = { rookie: 'มือใหม่', easy: 'ง่าย', normal: 'กลาง', hard: 'ยาก', pro: 'มืออาชีพ' };
const CONFETTI = ['#c81e32', '#f0c419', '#1f8a3b', '#8b4a22', '#1d4ed8', '#f4a0b8', '#f4f0e4'];

const dialog = document.getElementById('result');
const saveBtn = document.getElementById('resultSave');
const againBtn = document.getElementById('resultAgain');
const note = document.getElementById('resultNote');
let shown = null;

export function setupResult({ onAgain, onLobby }) {
  againBtn.onclick = onAgain;
  document.getElementById('resultLobby').onclick = onLobby;
  document.getElementById('clearScores').onclick = () => {
    if (!window.confirm('ลบคะแนนที่บันทึกไว้ทั้งหมด?')) return;
    localStorage.removeItem(STORE);
    renderSaved();
  };
  saveBtn.onclick = () => {
    if (!shown || saveBtn.disabled) return;
    try {
      localStorage.setItem(STORE, JSON.stringify([shown, ...savedScores()].slice(0, KEEP)));
    } catch {
      note.textContent = 'บันทึกไม่ได้ เบราว์เซอร์ไม่ให้เก็บข้อมูล';
      return;
    }
    saveBtn.disabled = true;
    saveBtn.textContent = 'บันทึกแล้ว';
    note.textContent = 'ดูคะแนนที่บันทึกได้ที่หน้าแรก';
    renderSaved();
  };
  dialog.addEventListener('cancel', (e) => e.preventDefault());
  renderSaved();
}

export function showResult(state, playerIndex) {
  if (dialog.open) return;
  const { mode, names, scores, winner } = state;
  const solo = mode === 'practice';
  const won = solo || mode === 'local' || winner === playerIndex;
  shown = {
    at: new Date().toISOString(),
    mode,
    aiLevel: mode === 'ai' ? state.aiLevel : null,
    names: [...names],
    scores: [...scores],
    bestBreaks: [...state.bestBreaks],
    winner,
  };

  text('resultTitle', won ? 'ยินดีด้วย!' : 'จบเฟรม');
  text('resultWho', solo ? `${names[0]} เก็บหมดโต๊ะแล้ว` : `${names[winner]} ชนะ`);
  text('resultName0', names[0]);
  text('resultName1', names[1]);
  text('resultScore0', scores[0]);
  text('resultScore1', scores[1]);
  text('resultBreak0', `เบรกสูงสุด ${state.bestBreaks[0]}`);
  text('resultBreak1', `เบรกสูงสุด ${state.bestBreaks[1]}`);
  document.getElementById('resultSide0').classList.toggle('winner', winner === 0);
  document.getElementById('resultSide1').classList.toggle('winner', winner === 1);

  const guest = mode === 'online' && playerIndex !== 0;
  againBtn.classList.toggle('hidden', guest);
  note.textContent = guest ? 'รอผู้สร้างห้องเริ่มเฟรมใหม่' : '';
  saveBtn.disabled = false;
  saveBtn.textContent = 'บันทึกคะแนน';
  fillConfetti(won);
  dialog.showModal();
}

export function hideResult() {
  if (dialog.open) dialog.close();
}

function fillConfetti(on) {
  const box = document.getElementById('confetti');
  box.replaceChildren();
  if (!on) return;
  for (let i = 0; i < 70; i += 1) {
    const bit = document.createElement('i');
    bit.style.left = `${Math.random() * 100}%`;
    bit.style.background = CONFETTI[i % CONFETTI.length];
    bit.style.animationDelay = `${Math.random() * 1.6}s`;
    bit.style.animationDuration = `${2.4 + Math.random() * 2}s`;
    bit.style.setProperty('--drift', `${Math.random() * 160 - 80}px`);
    box.append(bit);
  }
}

function savedScores() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function renderSaved() {
  const list = savedScores();
  document.getElementById('saved').classList.toggle('hidden', !list.length);
  document.getElementById('savedRows').replaceChildren(
    ...list.map((item) => {
      const row = document.createElement('tr');
      const level = LEVELS[item.aiLevel] ? ` (${LEVELS[item.aiLevel]})` : '';
      const cells = [
        new Date(item.at).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }),
        `${MODES[item.mode] || ''}${level}`,
        `${item.names[0]} ${item.scores[0]} - ${item.scores[1]} ${item.names[1]}`,
        item.names[item.winner],
        Math.max(...item.bestBreaks),
      ];
      for (const value of cells) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }),
  );
}

function text(id, value) {
  document.getElementById(id).textContent = value;
}
