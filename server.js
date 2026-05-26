const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'votes.json');
// 2026-05-28 18:00 KST
const DEADLINE = new Date('2026-05-28T18:00:00+09:00');

const VALID_DATES = [
  '2026-06-15',
  '2026-06-16',
  '2026-06-17',
  '2026-06-18',
  '2026-06-19',
];

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function readData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return { votes: {} };
  }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// 구형 포맷({ name: dates[] }) → 신형 포맷({ name: { pin, dates } }) 자동 변환
function migrateAndInit() {
  if (!fs.existsSync(DATA_FILE)) {
    writeData({ votes: {} });
    return;
  }
  const data = readData();
  let changed = false;
  for (const [name, entry] of Object.entries(data.votes)) {
    if (Array.isArray(entry)) {
      data.votes[name] = { pin: null, dates: entry };
      changed = true;
    }
  }
  if (changed) writeData(data);
}
migrateAndInit();

// 핀을 제거한 공개용 집계 데이터
function publicVotes(votes) {
  const result = {};
  for (const [name, entry] of Object.entries(votes)) {
    result[name] = entry.dates || [];
  }
  return result;
}

// 전체 현황 조회 (핀 제외)
app.get('/api/votes', (req, res) => {
  const data = readData();
  res.json({
    votes: publicVotes(data.votes),
    isClosed: new Date() >= DEADLINE,
    deadline: DEADLINE.toISOString(),
  });
});

// 이름+핀 조합으로 기존 투표 조회
app.post('/api/votes/check', (req, res) => {
  const closed = new Date() >= DEADLINE;
  const { name, pin } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: '이름을 입력해주세요.' });
  }
  if (!pin || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: '비밀번호는 숫자 4자리여야 합니다.' });
  }

  const trimmedName = name.trim();
  const data = readData();
  const entry = data.votes[trimmedName];

  if (!entry) {
    // 마감 후 신규 등록 불가
    if (closed) return res.status(403).json({ error: '투표가 마감되었습니다.' });
    return res.json({ status: 'new' });
  }

  // pin: null 은 구형 데이터 → 누구나 클레임 가능
  if (entry.pin === null || entry.pin === pin) {
    return res.json({ status: 'found', dates: entry.dates || [] });
  }

  return res.json({ status: 'pin_mismatch' });
});

// 투표 제출 / 수정
app.post('/api/votes', (req, res) => {
  if (new Date() >= DEADLINE) {
    return res.status(403).json({ error: '투표가 마감되었습니다.' });
  }

  const { name, pin, dates } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: '이름을 입력해주세요.' });
  }
  if (!pin || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: '비밀번호는 숫자 4자리여야 합니다.' });
  }

  const trimmedName = name.trim();
  const data = readData();
  const existing = data.votes[trimmedName];

  // 같은 이름인데 핀이 다르면 거부
  if (existing && existing.pin !== null && existing.pin !== pin) {
    return res.status(403).json({ error: '비밀번호가 일치하지 않습니다.' });
  }

  const filtered = (dates || []).filter(d => VALID_DATES.includes(d));
  data.votes[trimmedName] = { pin, dates: filtered };
  writeData(data);
  res.json({ success: true, votes: publicVotes(data.votes) });
});

// 투표 취소
app.delete('/api/votes/:name', (req, res) => {
  if (new Date() >= DEADLINE) {
    return res.status(403).json({ error: '투표가 마감되었습니다.' });
  }

  const name = decodeURIComponent(req.params.name);
  const { pin } = req.body;

  if (!pin || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: '비밀번호는 숫자 4자리여야 합니다.' });
  }

  const data = readData();
  const existing = data.votes[name];

  if (!existing) {
    return res.status(404).json({ error: '투표 내역을 찾을 수 없습니다.' });
  }
  if (existing.pin !== null && existing.pin !== pin) {
    return res.status(403).json({ error: '비밀번호가 일치하지 않습니다.' });
  }

  delete data.votes[name];
  writeData(data);
  res.json({ success: true, votes: publicVotes(data.votes) });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  🍽️  회식 일정 투표 서버가 시작되었습니다!');
  console.log('');
  console.log(`  👉 로컬 접속:  http://localhost:${PORT}`);
  console.log(`  👉 네트워크:   http://<내 IP>:${PORT}  (같은 네트워크 공유)`);
  console.log('');
  console.log('  투표 마감: 2026년 5월 28일(목) 오후 6시');
  console.log('');
});
